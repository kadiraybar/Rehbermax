-- 0031 — TÜRKÇE KATLAMALI, İNDEKSLİ KAMU ARAMASI (HAZIR — CANLIYA ONAYSIZ UYGULANMAZ)
--
-- Amaç: `src/lib/catalog.ts` içindeki kamu araması şu an PostgREST üzerinden
--   `name|district|description|address ILIKE '%varyant%'` + `category_id.in.(...)`
-- kuruyor. Bu yol 5k–50k satırda tam tarama + istemcide üretilen en fazla 8
-- yazım varyantı demek; ayrıca iki harflik farkları (ör. "cicek" ↔ "çiçek")
-- yakalayamıyor. Bu migration aramayı TEK RPC'ye taşır:
--
--   1) `public.tr_fold(text)` — Türkçe harfleri ASCII'ye katlayan IMMUTABLE
--      yardımcı (ç/ğ/ı/İ/ö/ş/ü/â/î/û → c/g/i/i/o/s/u/a/i/u, küçük harf).
--   2) `companies.search_text` — ad + ilçe + ADRES + açıklama + KATEGORİ ADI
--      alanlarının katlanmış birleşimi. Trigger ile bakımı yapılır; böylece
--      adres ve kategori araması KAYBOLMAZ (ilk taslaktaki generated column
--      yalnız ad+ilçe+açıklama içeriyordu ve kategori/adres eşleşmelerini
--      sessizce düşürüyordu).
--   3) pg_trgm GIN indeksi (kısmi: `where published`) — `LIKE '%kelime%'`
--      araması indeksten yürür.
--   4) `public.public_catalog_search(...)` — filtre + arama + sıralama +
--      sayfalama + toplam sayıyı TEK istekte döndürür.
--
-- NEDEN KOLON + TRIGGER (expression index yerine):
--   Arama alanlarından biri BAŞKA TABLODA (categories.name). Bir ifade
--   indeksi tablolar arası join yapamaz; kategori adını indekse katmanın tek
--   yolu satırda taşımaktır. Kategori adı satırda tutulduğu için RPC'deki
--   koşul tek kolonda dört `LIKE` olur: hem indekslenebilir hem de eski
--   istemci semantiğiyle BİREBİR aynı (her kelime herhangi bir alanda).
--
-- MALİYET / RİSK (dürüst notlar):
--   * `add column ... not null default ''` PG 11+ ile yalnız katalog değişikliği
--     yapar; asıl maliyet tek seferlik backfill UPDATE'i ve ~açıklama boyutunda
--     ek depolamadır (canlıda 1955 yayın firma ≈ birkaç MB).
--   * Her firma yazımında (INSERT/UPDATE ad, ilçe, adres, açıklama, kategori)
--     `tr_fold` bir kez çalışır — scraper toplu yazımında satır başına birkaç
--     mikrosaniye.
--   * Kategori ADI değişirse o kategorideki firmaların search_text'i yenilenir
--     (nadir, tek UPDATE). 0016/0020 trigger'ları bu UPDATE'te published
--     değişmediği için erken döner; audit üretilmez.
--   * 1–2 harflik kelimelerde trigram indeksi devreye girmez (3 harften kısa
--     desende trigram yok) → o sorgular tam taramaya düşer. 50k satırda bile
--     kabul edilebilir; nadir ve kısa sorgulardır.
--   * Arama sonucu sırası: RPC `featured desc, name asc` döndürür; istemci
--     sayfa içinde mevcut `searchScore` alaka sıralamasını korur (davranış aynı).
--
-- ÖNKOŞUL: 0001 (companies, categories, pg_trgm, RLS "anon company read
--   (published)"), 0016/0020 (yayın/arşiv trigger'ları). 0030 ile bağımsızdır;
--   ikisi de uygulanabilir, sıra önemli değildir.
--
-- UYGULAMA: Supabase → SQL Editor'de dosyanın TAMAMINI tek seferde çalıştırın.
--   Tek transaction'dır; hata olursa hiçbir şey uygulanmaz. `create index`
--   (CONCURRENTLY değil) kısa süreli kilit alır — düşük trafik saatinde koşun.
--
-- TEKRAR ÇALIŞTIRILABİLİRLİK: idempotenttir (add column if not exists /
--   create or replace function / drop trigger if exists + create /
--   create index if not exists). Backfill yalnız `search_text = ''` satırlara
--   dokunur; ikinci çalıştırma veri yazmaz.
--
-- UYGULAMA SONRASI DOĞRULAMA (salt okunur):
--   -- 1) Katlama:
--   select public.tr_fold('Çiçek ĞİŞÜÖ ıI');        -- beklenen: 'cicek gisuo ii'
--   -- 2) Kolon doldu mu (boş kalmamalı, adı olan her firmada):
--   select count(*) from public.companies where published and search_text = '';
--   -- 3) İndeks:
--   select indexname from pg_indexes
--    where schemaname='public' and tablename='companies'
--      and indexname = 'companies_pub_search_trgm_idx';
--   -- 4) İndeks gerçekten kullanılıyor mu (küçük tabloda seq scan normaldir;
--   --    50k satırda "Bitmap Index Scan on companies_pub_search_trgm_idx" beklenir):
--   explain analyze
--   select id from public.companies
--    where published and search_text like '%kuafor%';
--   -- 5) Fonksiyon invoker/stable ve anon yetkisi:
--   select proname, prosecdef, provolatile from pg_proc
--    where pronamespace='public'::regnamespace and proname='public_catalog_search';
--   select has_function_privilege('anon',
--     'public.public_catalog_search(text,uuid,uuid,text,boolean,integer,integer)',
--     'EXECUTE');                                    -- true
--   -- 6) RPC çıktısı:
--   select public.public_catalog_search('kuafor', null, null, null, false, 5, 0);
--   --   beklenen: {"total": N, "rows": [ ... 5 kart ... ]}
--   -- 7) Kategori eşleşmesi (arama metni kategori adıyla da eşleşir):
--   select public.public_catalog_search('kuafor', null, null, null, false, 3, 0) -> 'total';

begin;

-- ---------------------------------------------------------------- 1) katlama
-- Türkçe harf katlaması: büyük/küçük tüm varyantlar ASCII'ye iner.
-- Kaynak/hedef dizileri 19'ar karakterdir (9 büyük + 10 küçük).
-- Son `translate(lower(...), 'ı', 'i')` adımı tr_TR yerelinde lower('I') = 'ı'
-- üreten durumu da kapatır (I, İ, ı, i → i).
create or replace function public.tr_fold(p_input text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select btrim(
    regexp_replace(
      translate(
        lower(
          translate(
            coalesce(p_input, ''),
            'ÇĞİÖŞÜÂÎÛçğıiöşüâîû',
            'CGIOSUAIUcgiiosuaiu'
          )
        ),
        'ı', 'i'
      ),
      '\s+', ' ', 'g'
    )
  );
$$;

comment on function public.tr_fold(text) is
  'Türkçe harf katlaması: ç/ğ/ı/İ/ö/ş/ü/â/î/û → ASCII, küçük harf, boşluklar tekilleştirilir. Kamu aramasının tek normalizasyon kaynağı.';

-- ------------------------------------------------- 2) aranabilir metin kolonu
-- Hızlı varsayılan: mevcut satırlar yeniden yazılmaz, değer '' olur; backfill
-- aşağıda yapılır.
alter table public.companies
  add column if not exists search_text text not null default '';

comment on column public.companies.search_text is
  'Arama metni (türetilmiş): tr_fold(ad + ilçe + adres + açıklama + kategori adı). Trigger ile bakım edilir; doğrudan yazılmaz.';

-- Firmadaki arama alanları değişince metni yeniden üret.
-- SECURITY DEFINER: kategori adı, yazan rolün RLS'ine takılmadan okunabilsin
-- (temsilci yalnız kendi firmalarını görse de arama metni eksiksiz kalsın).
-- Yalnız NEW.search_text yazılır; başka tabloya yazım yok.
create or replace function public.companies_refresh_search_text()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_category text := '';
begin
  if new.category_id is not null then
    select c.name into v_category
    from public.categories c
    where c.id = new.category_id;
    v_category := coalesce(v_category, '');
  end if;

  new.search_text := public.tr_fold(
    coalesce(new.name, '') || ' ' ||
    coalesce(new.district, '') || ' ' ||
    coalesce(new.address, '') || ' ' ||
    coalesce(new.description, '') || ' ' ||
    v_category
  );

  return new;
end;
$$;

revoke execute on function public.companies_refresh_search_text() from public, anon, authenticated;

drop trigger if exists companies_search_text on public.companies;
create trigger companies_search_text
  before insert or update of name, district, address, description, category_id
  on public.companies
  for each row execute function public.companies_refresh_search_text();

-- Kategori adı değişirse o kategorideki firmaların arama metni bayatlar.
-- `set category_id = category_id` bilinçli bir "dokun" yazımıdır: değer
-- değişmez ama kolon UPDATE listesinde olduğu için yukarıdaki BEFORE trigger
-- çalışır (PostgreSQL kolon listesini SET listesine göre değerlendirir).
create or replace function public.categories_refresh_company_search_text()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.name is distinct from old.name then
    update public.companies
       set category_id = companies.category_id
     where category_id = new.id;
  end if;
  return null;
end;
$$;

revoke execute on function public.categories_refresh_company_search_text() from public, anon, authenticated;

drop trigger if exists categories_refresh_search_text on public.categories;
create trigger categories_refresh_search_text
  after update of name on public.categories
  for each row execute function public.categories_refresh_company_search_text();

-- Tek seferlik doldurma. Yalnız boş satırlar; yeniden çalıştırma yazmaz.
update public.companies
   set category_id = companies.category_id
 where search_text = '';

-- ---------------------------------------------------------------- 3) indeks
-- Kısmi GIN: kamu araması her zaman `published` satırlarında gezer.
create index if not exists companies_pub_search_trgm_idx
  on public.companies using gin (search_text gin_trgm_ops)
  where published;

-- ------------------------------------------------------- 4) kart projeksiyonu
-- Liste sorgusuyla aynı kolon kümesi (catalog.ts LIST_COLUMNS). description /
-- address gibi ağır alanlar aramaya girer, yanıta GİRMEZ.
create or replace function public.catalog_card(c public.companies)
returns jsonb
language sql
immutable
parallel safe
set search_path = public
as $$
  select jsonb_build_object(
    'id', c.id,
    'name', c.name,
    'slug', c.slug,
    'category_id', c.category_id,
    'city_id', c.city_id,
    'district', c.district,
    'phone', c.phone,
    'images', c.images,
    'hours', c.hours,
    'featured', c.featured,
    'published', c.published,
    'latitude', c.latitude,
    'longitude', c.longitude,
    'updated_at', c.updated_at
  );
$$;

-- ------------------------------------------------------------- 5) arama RPC'si
-- Dönüş: {"total": <filtreye uyan toplam>, "rows": [<kart>, ...]}
--   p_limit = 0  → yalnız toplam (sayfa istenmez; sayaç yolu bunu kullanır).
--   p_offset     → sayfalama.
-- Kelimeler `tr_fold(p_q)` üzerinden ayrılır, en fazla 4 tanesi dikkate alınır
-- (istemci `searchTokens` ile aynı sınır). Eksik kelime yuvası SON kelimeyle
-- doldurulur: `like` koşulları idempotenttir, böylece sorgu her zaman dört
-- sabit `LIKE` ile yazılır ve planlayıcı GIN indeksini kullanabilir.
create or replace function public.public_catalog_search(
  p_q text default null,
  p_category_id uuid default null,
  p_city_id uuid default null,
  p_district text default null,
  p_featured_only boolean default false,
  p_limit integer default 30,
  p_offset integer default 0
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = public
as $$
declare
  v_tokens text[];
  v_t1 text;
  v_t2 text;
  v_t3 text;
  v_t4 text;
  v_limit integer := least(greatest(coalesce(p_limit, 30), 0), 60);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_total bigint := 0;
  v_rows jsonb := '[]'::jsonb;
begin
  -- Kelimeler: katla, alfanümerik olmayanlardan ayır, ilk 4 tanesi.
  select coalesce(array_agg(part.tok order by part.ord), '{}'::text[])
    into v_tokens
  from (
    select tok, ord
    from unnest(
           regexp_split_to_array(public.tr_fold(coalesce(p_q, '')), '[^a-z0-9]+')
         ) with ordinality as u(tok, ord)
    where tok <> ''
    order by ord
    limit 4
  ) as part;

  if v_tokens is null or cardinality(v_tokens) = 0 then
    -- ---------------- arama yok: yalnız filtre + sıralama + sayfalama
    select count(*)
      into v_total
    from public.companies c
    where c.published
      and (p_category_id is null or c.category_id = p_category_id)
      and (p_city_id is null or c.city_id = p_city_id)
      and (p_district is null or p_district = '' or c.district = p_district)
      and (not coalesce(p_featured_only, false) or c.featured);

    if v_limit > 0 then
      select coalesce(
               jsonb_agg(
                 public.catalog_card(s.c)
                 order by (s.c).featured desc, (s.c).name asc
               ),
               '[]'::jsonb
             )
        into v_rows
      from (
        select c
        from public.companies c
        where c.published
          and (p_category_id is null or c.category_id = p_category_id)
          and (p_city_id is null or c.city_id = p_city_id)
          and (p_district is null or p_district = '' or c.district = p_district)
          and (not coalesce(p_featured_only, false) or c.featured)
        order by c.featured desc, c.name asc
        limit v_limit offset v_offset
      ) as s;
    end if;
  else
    -- ---------------- metin araması: her kelime katlanmış metinde geçmeli
    v_t1 := v_tokens[1];
    v_t2 := coalesce(v_tokens[2], v_tokens[1]);
    v_t3 := coalesce(v_tokens[3], v_tokens[2], v_tokens[1]);
    v_t4 := coalesce(v_tokens[4], v_tokens[3], v_tokens[2], v_tokens[1]);

    select count(*)
      into v_total
    from public.companies c
    where c.published
      and (p_category_id is null or c.category_id = p_category_id)
      and (p_city_id is null or c.city_id = p_city_id)
      and (p_district is null or p_district = '' or c.district = p_district)
      and (not coalesce(p_featured_only, false) or c.featured)
      and c.search_text like '%' || v_t1 || '%'
      and c.search_text like '%' || v_t2 || '%'
      and c.search_text like '%' || v_t3 || '%'
      and c.search_text like '%' || v_t4 || '%';

    if v_limit > 0 then
      select coalesce(
               jsonb_agg(
                 public.catalog_card(s.c)
                 order by (s.c).featured desc, (s.c).name asc
               ),
               '[]'::jsonb
             )
        into v_rows
      from (
        select c
        from public.companies c
        where c.published
          and (p_category_id is null or c.category_id = p_category_id)
          and (p_city_id is null or c.city_id = p_city_id)
          and (p_district is null or p_district = '' or c.district = p_district)
          and (not coalesce(p_featured_only, false) or c.featured)
          and c.search_text like '%' || v_t1 || '%'
          and c.search_text like '%' || v_t2 || '%'
          and c.search_text like '%' || v_t3 || '%'
          and c.search_text like '%' || v_t4 || '%'
        order by c.featured desc, c.name asc
        limit v_limit offset v_offset
      ) as s;
    end if;
  end if;

  return jsonb_build_object('total', coalesce(v_total, 0), 'rows', coalesce(v_rows, '[]'::jsonb));
end;
$$;

comment on function public.public_catalog_search(text, uuid, uuid, text, boolean, integer, integer) is
  'Kamu firma araması: Türkçe katlamalı metin (ad, ilçe, adres, açıklama, kategori adı) + kategori/şehir/ilçe/öne çıkan filtreleri; {"total", "rows"} döner. p_limit=0 yalnız toplam. security invoker: anon RLS ile published-only kalır.';

-- Fonksiyonlar varsayılan olarak PUBLIC'e açıktır; niyeti açık yazıyoruz.
grant execute on function public.tr_fold(text) to anon, authenticated;
grant execute on function public.catalog_card(public.companies) to anon, authenticated;
grant execute on function public.public_catalog_search(text, uuid, uuid, text, boolean, integer, integer)
  to anon, authenticated;

-- Planlayıcı yeni kolon/indeks istatistiklerini hemen görsün.
analyze public.companies;

-- PostgREST şema önbelleğini yenile (yeni fonksiyonlar /rest/v1/rpc'de görünsün).
notify pgrst, 'reload schema';

commit;

-- ============================================================================
-- GERİ ALMA (ayrı çalıştırın; firma verisi SİLİNMEZ):
-- ----------------------------------------------------------------------------
-- drop function if exists public.public_catalog_search(text, uuid, uuid, text, boolean, integer, integer);
-- drop function if exists public.catalog_card(public.companies);
-- drop index if exists public.companies_pub_search_trgm_idx;
-- drop trigger if exists categories_refresh_search_text on public.categories;
-- drop function if exists public.categories_refresh_company_search_text();
-- drop trigger if exists companies_search_text on public.companies;
-- drop function if exists public.companies_refresh_search_text();
-- alter table public.companies drop column if exists search_text;
-- drop function if exists public.tr_fold(text);
--
-- Not: Geri alma sonrası uygulama çalışmaya devam eder; catalog.ts RPC 404'ünü
-- bir kez görüp eski PostgREST ILIKE yoluna (yedek) döner.
-- ============================================================================
