-- =========================================================
-- FİRMA REHBERİ — 0033 firma ziyaret sayaçları: Google bot filtresi,
--   firma bazlı 30 dk profil tekilleştirmesi, rate limit ve
--   dönem ayrımı (GÜNCELLENMİŞ TASLAK)
--
-- DURUM: YALNIZCA TASLAK. ÇALIŞTIRILMADI. Bu dosyayı onay olmadan
--   Supabase'de çalıştırmayın.
--
-- HEDEF ÖZETİ
--   * Ölçülen değer: benzersiz kişi değil; Google botları ve istenmeyen
--     otomatik taramalar ayıklanmış, FİRMA BAZLI gerçek profil
--     görüntüleme sayısı. Aynı ziyaretçi A, B, C firmalarını gezerse
--     her firma +1; aynı firmaya 30 dk içinde tekrarı sayılmaz.
--   * Tıklamalar (telefon/whatsapp/yol/instagram/web) tekilleştirme
--     olmadan, her bilinçli etkileşimde sayılmaya devam eder.
--   * Yalnız `published` firmalar sayılır (v1 ile aynı denetim).
--   * GEÇMİŞE DOKUNULMAZ: `count` değerleri, eski bildirimler ve eşik
--     geçmişi aynen kalır. Yeni dönem `filtered_count` + bildirim
--     `era = 'filtered'` ile ayrılır.
--
-- YAZMA YOLU
--   ESKİ:  tarayıcı (anon anahtar) → track_company_engagement RPC
--   YENİ:  tarayıcı → POST /api/track-engagement
--            (netlify/functions/track-engagement.mts)
--            ├─ İSTEMCİ IP: yalnız x-nf-client-connection-ip (aşağıda)
--            ├─ UA katmanları (aşağıda) + FCrDNS doğrulaması
--            ├─ ENGAGEMENT_HMAC_SECRET ile HMAC anahtarları
--            └─ service_role ile track_company_engagement_v2 RPC
--                 ├─ p_excluded_reason varsa → bot istatistiği, sayım yok
--                 ├─ rate limit (HMAC(ip), 1 dk kova, 240/dk)
--                 ├─ profil → 30 dk dedup (HMAC(ip|ua|company_id))
--                 └─ count + filtered_count atomik artış; EŞİKLER
--                    filtered_count ÜZERİNDEN; bildirim era='filtered'
--
-- BOT TESPİTİ — KATMANLI KARAR MEKANİZMASI (onaylı karar 5 ve 6)
--   Temel ilke: ELLEME yönünde UA'ya güvenmek güvenlidir (sahte bot UA'sı
--   yalnız sahibinin ziyaretini yok sayar; düşürme/eksiltme yapılamaz);
--   GERÇEK KULLANICIYI engelleme yönünde UA tek başına YETMEZ.
--
--   L1-G (bilinen Google tarayıcı token'ları → FCrDNS + HER KOŞULDA
--     hariç): googlebot, adsbot, mediapartners, feedfetcher,
--     google-extended, storebot, inspectiontool,
--     lighthouse/chrome-lighthouse, pagespeed, googleother,
--     google-favicon, site-verification, apis- google, read-aloud …
--     (sabit: GOOGLE_CRAWLER_TOKENS; Google'ın "Overview of Google
--     crawlers" dokümanına göre güncellenir, TAM liste varsayılmaz).
--     Aday → FCrDNS; sonuç: verified | unverified | dns_timeout — üçü de
--     SAYILMAZ ve bot istatistiğine nedeniyle yazılır. "Googlebot taklidi"
--     bu katmanda yakalanır (UA'da token var → doğrulanamasa da hariç).
--   L1-AI (bilinen AI tarayıcıları → UA ile hariç, neden=known_crawler):
--     gptbot, oai-searchbot, chatgpt-user, claudebot, claude-web,
--     anthropic-ai, perplexitybot, bytespider, amazonbot, ccbot,
--     meta-externalagent, youbot, diffbot, cohere-ai, google-extended
--     (zaten L1-G'de) … (sabit: AI_CRAWLER_TOKENS; vendor
--     dokümanlarından güncellenir). Gerçek kullanıcının UA'sında bu
--     token'lar GEÇMEZ → yanlış engelleme imkansız. FCrDNS v1'de
--     uygulanmaz (elleme yönü güvenli; ileride sertleştirme).
--   L1-S (arama motoru TARAMA istekleri → UA ile hariç,
--     neden=known_crawler): bingbot, adidxbot, yandexbot, duckduckbot,
--     applebot, baiduspider, petalbot … (sabit: SEARCH_CRAWLER_TOKENS).
--     AYIRIM (karar 6): tarayıcının kendi tarama isteği bu UA'lardan
--     tanınır ve hariç tutulur; o arama motorunun arama sonucundan GELEN
--     GERÇEK ZİYARETÇİ normal tarayıcı UA'sı taşır → SAYILIR.
--     Referrer KULLANILMAZ (spoof edilebilir ve gerekmez — UA yeterli).
--   L2 — UA "google" içeriyor ama L1-G token'ı DEĞİL (ör. uygulama içi
--     tarayıcı GSA, GoogleTV tarayıcısı…): FCrDNS uygulanır;
--     DOĞRULANIRSA hariç (verified), doğrulanamazsa / DNS zaman aşımı
--     olursa SAYILIR. Böylece yalnız "google" kelimesi geçen UA nedeniyle
--     gerçek kullanıcı engellenmez (karar 5).
--   L3 — aday yok → DNS sorgusu yok → normal sayım (rate + dedup).
--   FCrDNS: PTR → suffix ∈ {googlebot.com, google.com,
--     googleusercontent.com} → A/AAAA tekrar çöz → aynı IP'ye dön;
--     timeout 800 ms, IP başına 24 saat önbellek. Yalnız L1-G ve L2'de
--     çalışır (AI/arama motoru tarayıcıları L1'de DNS beklemez).
--   JS çalıştırmayan botlar zaten RPC'ye ulaşamaz.
--
-- HMAC GİZLİ ANAHTARI
--   Ortam değişkeni: ENGAGEMENT_HMAC_SECRET (yalnız Netlify sunucu
--   ortamı; VITE_ ön eki YOK, bundle'a girmez). Min 32 karakter.
--   Eksik/ kısa ise function 503 döner VE HİÇ SAYMAZ (fail-closed;
--   korumasız sayım yok). Anahtar mesajı (ip → IPv4 tam, IPv6 /64
--   normalize edilir — bkz. RATE LIMIT):
--     dedup:  HMAC(secret, ip + "|" + ua + "|" + company_id)
--     rate:   HMAC(secret, ip)
--   Ham IP/UA saklanmaz; yalnız 64 hex HMAC tutulur; satırlar 30 dk
--   (+1 gün temizlik payı) sonra silinir.
--   ROTASYON: anahtar değişince eski HMAC'ler bulunamaz → aktif
--   ziyaretçilerin 30 dk penceresi sıfırlanır (en fazla firma başına
--   +1 çift sayım, 30 dk ile sınırlı); eski satırlar süresi dolunca
--   temizlenir. Rate kovaları da sıfırlanır (önemsiz). Seyrek çevirin;
--   veri taşıma gerekmez.
--
-- İSTEMCİ IP DOĞRULAMASI (onaylı kural — function tarafı)
--   YALNIZ Netlify'ın `x-nf-client-connection-ip` başlığı kullanılır.
--     * Başlık yoksa → 503, HİÇ SAYMAZ (fail-closed).
--     * Başlık var ama geçerli IPv4/IPv6 içermiyorsa → 503, HİÇ SAYMAZ.
--     * `x-forwarded-for` YEDEK KAYNAK OLARAK KULLANILMAZ: istemci
--       sahtelendirebilir (MDN kuralı: soldaki girdiler istemcinin),
--       Netlify'ın resmi istemci IP başlığı da yalnız bu başlıktır.
--   IPv4 olduğu gibi, IPv6 /64 normalize edilir (bkz. RATE LIMIT).
--   YEREL GELİŞTİRME: `netlify dev` bu başlığı çoğu zaman YOK TANIMLAR →
--   yerelde istekler 503 döner ve sayılmaz. Bu bilinçli bir takastır
--   (güvenlik > yerel kolaylık); yerel sayım testi üretime yakın bir
--   ortamda yapılır. Kural hiçbir yerde gevşetilmez.
--
-- RATE LIMIT
--   IP başına 240 istek/dakika (HMAC(ip) üzerinden; ham IP saklanmaz).
--   Değerlendirme: mevcut toplam site trafiği aylık ~50k olay ≈ 1-3
--   istek/dk; 240, gerçek kullanıcıyı (ofis/CGNAT dahil) pratikte
--   geçemezken basit bot selini sınırlar. Paylaşımlı IP'de CGNAT
--   kullanıcıları tek bütçeyi paylaşır → aşım durumunda istek SAYILMAZ
--   (hata değil, sessiz bırakım). Sabit `v_rate_limit` ile tek satır
--   ayarlanır.
--   YANLIŞ ENGELLEME TESTİ (karar 3): canlıya geçiş öncesi dev'de
--   (a) 240 gerçekçi istek/dk tek IP'den → hepsi sayılır,
--   (b) 241. istek → sayılmaz (blokaj çalışır),
--   (c) tek IP'den farklı UA'larla (ortak Wi-Fi cihazları) 30 istek →
--       hepsi sayılır (bütçe ortaktır, engelleme yok).
--   Üretimde abartılı engelleme riski: 240/dk ≈ site geneli trafiğin
--   ~80 katı; gerçekleşirse raporlanacak ilk işaret, panelde filtreli
--   sayının gerçek trafiğin altında sabitlenmesidir (limit tek satır
--   yükseltilebilir).
--   GÖZLEMLENEBİLİRLİK (karar 3): aşan her istek `engagement_rate_stats`
--   tablosuna saatlik kovada +1 olarak yazılır — yalnız sayı; ham
--   IP/UA/personel verisi yok. Panel "son 24 saat" toplamını gösterir,
--   saatlik eğri salt okunur SQL ile izlenir. Normal değer ~0'dır;
--   sürekli büyüme gerçek kullanıcının engellendiğini gösterir.
--   IPv6 SINIRI: IPv6 adresleri /64 blok normalize edilir (aynı bloktan
--   istek tek bütçe/tek dedup anahtarı paylaşır) — aksi halde tek bir
--   /64 sahibi adres döndürerek limiti ve dedup'u aşabilir. Bu, aynı
--   hane/CGNAT benzeri EKSİK sayım yönünde ek bir takastır (kabul).
--
-- ORTAK IP / CGNAT EKSİK SAYIM RİSKİ (bilinçli kabul)
--   dedup anahtarı ip|ua|company_id içerdiği için aynı public IP + aynı
--   UA ailesi + aynı firma + 30 dk içindeki İKİ FARKLI GERÇEK KİŞİ tek
--   ziyaret sayılır. Ortak Wi-Fi, ofis NAT ve mobil CGNAT bunu
--   tetikleyebilir. Yön: EKSİK sayım (şişirme değil). Hassas veri
--   toplamadan alternatifler raporda karşılaştırıldı.
--
-- ÖNKOŞUL: 0018 (sayaçlar + v1 RPC + bildirimler), 0019 (okuma
--   yetkileri), 0021 (firma silme politikası).
--
-- UYGULAMA SIRASI (onaydan sonra; bu aşama HENÜZ YAPILMADI):
--   1) Bu dosyayı SQL Editor'de tek seferde koş → anon eski RPC'yi
--      kaybeder, sayım 1-2 dakikalığına durur (UI etkilenmez).
--   2) HEMEN ardından Netlify deploy: track-engagement function +
--      repo.ts + panel. Ortam değişkeni ENGAGEMENT_HMAC_SECRET eklenir.
--   3) Doğrulama (aşağıdaki salt okunur sorgular + senaryo testleri).
--
-- DOĞRULAMA (salt okunur)
--   -- Eski sayaç toplamı: MIGRATION ÖNCESİ ve SONRASI aynı olmalı
--   select count(*) as satir, coalesce(sum(count),0) as toplam
--     from public.company_engagement_counters;
--   -- Bildirim geçmişi: satır sayısı ve içerik değişmemeli
--   select count(*) as bildirim, coalesce(sum(count),0) as toplam
--     from public.company_engagement_notifications;
--   select has_function_privilege('anon',
--     'public.track_company_engagement(uuid, text)', 'EXECUTE');   -- false
--   select has_function_privilege('service_role',
--     'public.track_company_engagement(uuid, text)', 'EXECUTE');   -- false
--   select has_function_privilege('anon',
--     'public.track_company_engagement_v2(uuid, text, text, text, text)',
--     'EXECUTE');                                                  -- false
--   select has_function_privilege('service_role',
--     'public.track_company_engagement_v2(uuid, text, text, text, text)',
--     'EXECUTE');                                                  -- true
--   select has_table_privilege('anon',
--     'public.engagement_profile_dedup', 'INSERT');                 -- false
--   select column_name from information_schema.columns
--     where table_name = 'company_engagement_counters'
--       and column_name = 'filtered_count';                        -- var
--   select distinct era from public.company_engagement_notifications;
--     -- yalnız 'legacy' (henüz yeni bildirim yok)
--   -- DÖNEM BÜTÜNLÜĞÜ: hiç satırda filtered > count olmamalı (0)
--   select count(*) from public.company_engagement_counters
--    where filtered_count > count;                                -- 0
--   -- RATE GÖZLEMİ: normalde ~0 (geçiş öncesi zaten boş tablo)
--   select coalesce(sum(hits),0) from public.engagement_rate_stats
--    where bucket > now() - interval '24 hours';                  -- ~0
--
-- GERİ ALMA (yazma yolunu eskiye almak — şema değişikliği gerekmez):
--   begin;
--   grant execute on function public.track_company_engagement(uuid, text)
--     to anon;
--   commit;
--   -- v1 yalnız anon'a açılır (eski istemci yolu); count'a artmaya
--   -- devam eder, filtered_count/DÖNEM TÜREVİ bu dönemde askıya alınır
--   -- (count − filtered_count artık "ham toplam" verir; geri almayı
--   -- erteleyin). v2, yeni tablolar ve tüm veri olduğu gibi kalır.
--
-- NOT: DEMO mod (Supabase'siz) yerel `applyEngagementToDB` akışı
--   değişmez; bot/dedup kavramı yalnız canlı yolda.
-- =========================================================

begin;

-- ---------- A) YENİ DÖNEM SAYACI (geçmişe dokunulmaz) ----------
-- ALTER yalnız default ekler; HİÇBİR satırda UPDATE çalıştırılmaz,
-- `count` değerleri değişmez. Artış yalnız v2 RPC'de yapılır.
-- DÖNEM TÜREVİ (panel): v2 her olayda count + filtered_count'ü birlikte
-- artırdığı için ESKİ DÖNEM TOPLAMI = count − filtered_count olarak
-- hesaplanır (migration anındaki geçmiş rakam; değişmez, tek satır
-- UPDATE gerekmez). Panelde iki dönem asla toplanıp birleştirilmez.
alter table public.company_engagement_counters
  add column if not exists filtered_count bigint not null default 0
  check (filtered_count >= 0);

-- DÖNEM BÜTÜNLÜK KISITI: count her zaman filtered_count'un üstünde
-- (eşitlik yalnız migration anında, filtered=0 iken). v2 tek UPDATE'te
-- ikisini birden artırdığı için kısıt kalıcı olarak korunur; bir gün
-- count'suz artış yapan bir yol açılırsa migration anında patlar.
-- (0033 öncesi tüm satırlar filtered=0 → kısıt doğrulaması başarılı olur.)
alter table public.company_engagement_counters
  add constraint company_engagement_counters_count_gte_filtered
  check (count >= filtered_count);

-- ---------- B) BİLDİRİMLER: DÖNEM AYRIMI ----------
-- Yeni eşikler (500 / 1.000 / 2.000…) filtered_count üzerinden
-- değerlendirilir ve era='filtered' ile yazılır. Eski satırlar
-- era='legacy' alır; eski bildirimler yeniden üretilmez, geçmiş
-- eşikler yeniden tetiklenmez (iki dönem ayrı anahtarda).
alter table public.company_engagement_notifications
  add column if not exists era text not null default 'legacy'
  check (era in ('legacy', 'filtered'));

-- Eski teklik: (company_id, kind, count). Yeni dönem aynı count
-- değerine sahip olabilir (filtered 500 ile legacy 500 çakışmamalı);
-- kısıt (…, era) ile genişletilir. Mevcut satırlara dokunulmaz.
alter table public.company_engagement_notifications
  drop constraint if exists company_engagement_notifications_company_id_kind_count_key;

alter table public.company_engagement_notifications
  add constraint company_engagement_notifications_company_id_kind_count_era_key
  unique (company_id, kind, count, era);

-- ---------- C) 30 DAKİKALIK PROFİL TEKİLLEŞTİRME (firma bazlı) ----------
-- Anahtar sunucuda: HMAC-SHA256(secret, ip|ua|company_id) → 64 hex.
-- company_id anahtara GİRER → firma başına BAĞIMSIZ pencere:
-- aynı ziyaretçi A'da engellense bile B ve C'de sayılmaya devam eder.
create table if not exists public.engagement_profile_dedup (
  dedup_key text primary key check (dedup_key ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null
);

create index if not exists engagement_profile_dedup_expires_idx
  on public.engagement_profile_dedup (expires_at);

-- ---------- D) RATE LIMIT KOVALARI (1 dakikalık) ----------
create table if not exists public.engagement_track_rate (
  bucket_start timestamptz not null,
  rate_key text not null check (rate_key ~ '^[0-9a-f]{64}$'),
  hits bigint not null default 0,
  primary key (bucket_start, rate_key)
);

-- ---------- D2) RATE LİMİT GÖZLEMLENEBİLİRLİĞİ (karar 3) ----------
-- Sınırı aşan istekler yalnız SAYI olarak, saatlik kovada toplanır:
-- ham IP, ham UA veya kişisel veri YOKTUR. Amaç: gerçek kullanıcı
-- trafiğinin yanlış engellenmesini tespit etmek (normalde ~0 olmalı;
-- anlamlı büyüme = limit veya CGNAT göstergesi). 90 gün saklanır,
-- eski kovalar RPC içinde temizlenir.
create table if not exists public.engagement_rate_stats (
  bucket timestamptz primary key, -- saat başı kova
  hits bigint not null default 0 check (hits >= 0)
);

-- ---------- E) FİLTRELENEN BOT İSTEKLERİ (panel gösterimi) ----------
-- Function, elenen her isteği (nedeniyle birlikte) buraya yazar:
--   verified | unverified | dns_timeout  → L1-G / L2 Google kararları
--   known_crawler → L1-AI ve L1-S (UA ile bilinen tarayıcılar)
-- Ham IP, ham UA veya kişisel veri ASLA saklanmaz (yalnız sayı + neden).
-- Yalnız yayınlanmış firmalar.
create table if not exists public.company_engagement_bot_filtered (
  company_id uuid not null references public.companies(id) on delete cascade,
  reason text not null check (reason in ('verified', 'unverified', 'dns_timeout', 'known_crawler')),
  count bigint not null default 0 check (count >= 0),
  updated_at timestamptz not null default now(),
  primary key (company_id, reason)
);

-- ---------- F) RLS + YETKİLER ----------
alter table public.engagement_profile_dedup enable row level security;
alter table public.engagement_track_rate enable row level security;
alter table public.company_engagement_bot_filtered enable row level security;
alter table public.engagement_rate_stats enable row level security;

-- dedup/rate: hiç kimse (admin dahil) okuyamaz/yazamaz — yalnız RPC.
revoke all on public.engagement_profile_dedup from anon, authenticated, public;
revoke all on public.engagement_track_rate from anon, authenticated, public;

-- rate istatistiği: admin okur (0019 deseni), yazım yalnız RPC.
revoke all on public.engagement_rate_stats from anon, authenticated, public;
grant select on public.engagement_rate_stats to authenticated;
drop policy if exists "admin read engagement rate stats"
  on public.engagement_rate_stats;
create policy "admin read engagement rate stats"
  on public.engagement_rate_stats
  for select
  to authenticated
  using (current_app_role() = 'admin');
grant all on public.engagement_rate_stats to service_role;

-- bot istatistiği: admin okur (0019 deseni), yazım yalnız sunucu.
revoke all on public.company_engagement_bot_filtered from anon, authenticated, public;
grant select on public.company_engagement_bot_filtered to authenticated;
drop policy if exists "admin read engagement bot filtered"
  on public.company_engagement_bot_filtered;
create policy "admin read engagement bot filtered"
  on public.company_engagement_bot_filtered
  for select
  to authenticated
  using (current_app_role() = 'admin');
grant all on public.company_engagement_bot_filtered to service_role;

-- ---------- G) YENİ RPC: track_company_engagement_v2 ----------
-- v1 gövdesi (tür doğrulaması, yalnız published, eşik/bildirim
-- mantığı) korunur + üç yeni katman. Farklar:
--   * p_excluded_reason: function bot filtresinin sonucunu iletir
--     (null = normal istek). Değerliyse sayaç artmaz, yalnız bot
--     istatistiği yazılır.
--   * rate limit + profil dedup.
--   * Artış: count + filtered_count birlikte.
--   * EŞİK DEĞERLENDİRMESİ filtered_count ÜZERİNDEN; bildirim
--     era='filtered' yazılır. Eşik ayarları (app_settings) değişmez.
create or replace function public.track_company_engagement_v2(
  p_company_id uuid,
  p_kind text,
  p_rate_key text,
  p_dedup_key text default null,
  p_excluded_reason text default null
)
returns table (count bigint, tier smallint, threshold bigint, tier1_also boolean)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count bigint;          -- filtered_count (yeni dönemin sayacı)
  v_rate bigint;
  v_dedup_new text;
  v_enabled boolean;
  v_t1 boolean;
  v_t1_interval integer;
  v_t2 boolean;
  v_t2_start integer;
  v_overrides jsonb;
  v_t1_hit boolean := false;
  v_t2_hit boolean := false;
  v_tier smallint := null;
  v_ratio bigint;
begin
  -- Girdi doğrulama: yalnız izin verilen türler/nedenler; anahtarlar hex64.
  if p_kind not in ('profil', 'telefon', 'whatsapp', 'yol', 'instagram', 'web') then
    raise exception 'Geçersiz etkileşim türü: %', p_kind;
  end if;
  if p_rate_key !~ '^[0-9a-f]{64}$' then
    raise exception 'Geçersiz hız anahtarı.';
  end if;
  if p_dedup_key is not null and p_dedup_key !~ '^[0-9a-f]{64}$' then
    raise exception 'Geçersiz tekilleştirme anahtarı.';
  end if;
  if p_excluded_reason is not null
     and p_excluded_reason not in ('verified', 'unverified', 'dns_timeout', 'known_crawler') then
    raise exception 'Geçersiz dışlama nedeni: %', p_excluded_reason;
  end if;

  -- YAYIN DENETİMİ (v1 ile aynı): taslak/yok sayılan firma yazılmaz.
  if not exists (
    select 1 from public.companies c where c.id = p_company_id and c.published
  ) then
    return;
  end if;

  -- BOT DALI: sayım yok, yalnız istatistik (+1). Rate/dedup uygulanmaz.
  if p_excluded_reason is not null then
    insert into public.company_engagement_bot_filtered (company_id, reason, count)
    values (p_company_id, p_excluded_reason, 1)
    on conflict (company_id, reason) do update
      set count = public.company_engagement_bot_filtered.count + 1,
          updated_at = now();
    return;
  end if;

  -- RATE LIMIT — IP başına 240/dk (paylaşımlı IP'ler için geniş tavan;
  -- aşan istek sessizce sayılmaz). Kovalar 1 saat sonra temizlenir.
  delete from public.engagement_track_rate
   where bucket_start < now() - interval '1 hour';

  insert into public.engagement_track_rate (bucket_start, rate_key, hits)
  values (date_trunc('minute', now()), p_rate_key, 1)
  on conflict (bucket_start, rate_key) do update
    set hits = public.engagement_track_rate.hits + 1
  returning public.engagement_track_rate.hits into v_rate;

  if v_rate > 240 then
    -- Gözlemlenebilirlik (karar 3): aşım yalnız saatlik sayıyla
    -- kaydedilir — ham IP/UA/personel verisi yok.
    insert into public.engagement_rate_stats (bucket, hits)
    values (date_trunc('hour', now()), 1)
    on conflict (bucket) do update
      set hits = public.engagement_rate_stats.hits + 1;
    delete from public.engagement_rate_stats
     where bucket < now() - interval '90 days';
    return;
  end if;

  -- PROFİL TEKİLLEŞTİRME — yalnız p_kind = 'profil'; tıklamalar ETKİLENMEZ.
  -- INSERT … ON CONFLICT DO UPDATE … WHERE:
  --   satır yoksa ekle (ilk ziyaret → sayılır);
  --   var + süresi dolmuşsa uzat (30 dk doldu → sayılır);
  --   var + 30 dk dolmamışsa dokunma → RETURNING 0 satır → sayılmaz.
  -- company_id HMAC mesajında olduğu için pencere FİRMA BAZLIDIR:
  -- aynı ziyaretçi B firmasında aynı anda sayılmaya devam eder.
  if p_kind = 'profil' and p_dedup_key is not null then
    insert into public.engagement_profile_dedup (dedup_key, expires_at)
    values (p_dedup_key, now() + interval '30 minutes')
    on conflict (dedup_key) do update
      set expires_at = public.engagement_profile_dedup.expires_at
    where public.engagement_profile_dedup.expires_at <= now()
    returning public.engagement_profile_dedup.dedup_key into v_dedup_new;

    if v_dedup_new is null then
      return; -- aynı firma + aynı ziyaretçi, 30 dakika dolmadı
    end if;

    delete from public.engagement_profile_dedup
     where expires_at < now() - interval '1 day';
  end if;

  -- SAYIM — count (tüm dönemlerin toplamı, geçmiş aynen korunur) +
  -- filtered_count (yeni dönem, bundan sonra birikir).
  insert into public.company_engagement_counters
    (company_id, kind, count, filtered_count)
  values (p_company_id, p_kind, 1, 1)
  on conflict (company_id, kind) do update
    set count = public.company_engagement_counters.count + 1,
        filtered_count = public.company_engagement_counters.filtered_count + 1,
        updated_at = now()
  returning public.company_engagement_counters.filtered_count into v_count;

  -- EŞİK / BİLDİRİM — mantık v1 ile aynı, ANCAK artık filtered_count
  -- üzerinden değerlendirilir. Böylece yeni 100/200/… (1. kademe) ve
  -- 500/1.000/2.000… (2. kademe) eşikleri YENİ DÖNEMDE sıfırdan başlar;
  -- eski bildirim satırları era='legacy' olduğu için yeniden tetiklenmez.
  select
    s.engagement_enabled,
    s.engagement_tier1_enabled,
    s.engagement_tier1_interval,
    s.engagement_tier2_enabled,
    s.engagement_tier2_start,
    s.engagement_kind_overrides
    into v_enabled, v_t1, v_t1_interval, v_t2, v_t2_start, v_overrides
    from public.app_settings s
   where s.id = 1;

  if v_overrides is not null and v_overrides ? p_kind then
    v_enabled := coalesce((v_overrides -> p_kind ->> 'enabled')::boolean, v_enabled);
    v_t1 := coalesce((v_overrides -> p_kind ->> 'tier1Enabled')::boolean, v_t1);
    v_t1_interval := coalesce((v_overrides -> p_kind ->> 'tier1Interval')::integer, v_t1_interval);
    v_t2 := coalesce((v_overrides -> p_kind ->> 'tier2Enabled')::boolean, v_t2);
    v_t2_start := coalesce((v_overrides -> p_kind ->> 'tier2Start')::integer, v_t2_start);
  end if;

  if coalesce(v_enabled, true) then
    v_t1_hit := coalesce(v_t1, true)
      and coalesce(v_t1_interval, 0) >= 1
      and v_count % coalesce(v_t1_interval, 1) = 0;

    if coalesce(v_t2, true) and coalesce(v_t2_start, 0) >= 1
       and v_count >= v_t2_start and v_count % v_t2_start = 0 then
      v_ratio := v_count / v_t2_start;
      v_t2_hit := v_ratio > 0 and (v_ratio & (v_ratio - 1)) = 0;
    end if;

    if v_t2_hit then
      v_tier := 2;
    elsif v_t1_hit then
      v_tier := 1;
    end if;
  end if;

  -- MÜKERRER YOK: (firma, tür, count, era) tekil. Aynı eşik değeri hem
  -- legacy hem filtered döneminde birer kez üretilebilir; ikisi farklı
  -- dönemdir, birbirini ezmez.
  if v_tier is not null then
    insert into public.company_engagement_notifications
      (company_id, kind, count, threshold, tier, tier1_also, era)
    values
      (p_company_id, p_kind, v_count, v_count, v_tier,
       (v_tier = 2 and v_t1_hit), 'filtered')
    on conflict (company_id, kind, count, era) do nothing;
  end if;

  return query
    select v_count,
           v_tier,
           case when v_tier is null then null::bigint else v_count end,
           (v_tier = 2 and v_t1_hit);
end $$;

-- ---------- H) YETKİLER: BYPASS'IN KAPANI ----------
-- v2: yalnız sunucu (Netlify Function, service_role) çağırabilir.
revoke all on function public.track_company_engagement_v2(uuid, text, text, text, text)
  from public;
grant execute on function public.track_company_engagement_v2(uuid, text, text, text, text)
  to service_role;

-- v1 (eski, tarayıcıdan anon ile çağrılan): TÜM ROLLERDEN KAPATILIR —
-- böylece count'u filtered_count'suz artıran HİÇBİR yol kalmaz (dönem
-- türevi count − filtered_count bundan garanti altına alınır). Fonksiyon
-- silinmez; geri alma tek satırlık yeniden grant (başlıkta).
revoke all on function public.track_company_engagement(uuid, text)
  from public, anon, authenticated, service_role;

commit;
