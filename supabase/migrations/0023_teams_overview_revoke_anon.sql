-- =========================================================
-- FİRMA REHBERİ — 0023 teams_overview: anon okumasının kapatılması
--
-- KÖK NEDEN (canlı Supabase, salt-okunur denetim):
--   0015 dosyası `revoke all on public.teams_overview from anon, public`
--   içerdiği hâlde canlı projede anon rolü görünümü okuyabiliyor
--   (REST: /rest/v1/teams_overview → HTTP 200, 0 satır). Aynı denemede
--   `company_engagement_counters` 42501 döndüğü için PostgREST yetki
--   kontrolünün çalıştığı; sorunun yalnız bu görünümün grant/revoke
--   durumunun 0015 ile hizalanmaması olduğu doğrulanmıştır.
--   Şu an 0 satır = canlıda henüz ekip yok. Ekip kurulunca anon ekip adı,
--   lider adı, lider UUID'i, üye sayısı ve kapasite okuyabilirdi.
--
-- BU DOSYA NE YAPAR (idempotent, tekrar koşulabilir):
--   * anon ve PUBLIC için tüm yetkileri kapatır.
--   * authenticated rolünde yalnız SELECT bırakır: panel akışı
--     (repo.listTeamsOverview) ve 0015/0017 RLS kapsamı DEĞİŞMEZ —
--     admin tüm satırları, temsilci yalnız kendi ekibini okumaya devam eder.
--   * 0015'teki görünüm tanımı, RLS, politikalar ve diğer tablolar
--     DEĞİŞMEZ; 0018/0019'a dokunulmaz.
--   * Kapanışta kendi kendini doğrulayan DO bloğu: anon SELECT açık
--     kaldıysa veya authenticated SELECT kapandıysa transaction geri alınır.
--
-- ÖNKOŞUL: 0015 uygulanmış olmalı (public.teams_overview mevcut).
--
-- ⚠ UYGULAMA SIRASI (CANLI ORTAM — ÖNEMLİ):
--   Bu revoke ESKİ istemciyi kırar: yayındaki eski build anon oturumda da
--   teams_overview sorgular ve hata tüm boot'u düşürür. Önce YENİ build
--   yayına alınmalı (yeni build bu tabloyu anon kapsamda sorgulamaz),
--   ARDINDAN bu dosya koşulmalı. Tersi sıralama kamu sitesini
--   "Veri bağlantısı kurulamadı" ekranına düşürür.
--
-- UYGULAMA: Supabase Dashboard → SQL Editor → dosyanın tamamını tek seferde
--   koşun. CLI: `supabase db push`.
--
-- DOĞRULAMA (salt okunur):
--   select has_table_privilege('anon', 'public.teams_overview', 'SELECT');         -- false
--   select has_table_privilege('authenticated', 'public.teams_overview', 'SELECT'); -- true
--   -- Anon REST (apikey=anon): /rest/v1/teams_overview → 401/403 (200 DEĞİL)
--   -- Panel: yönetim ve temsilci ekipler listesi normal açılır.
--
-- GERİ ALMA:
--   grant select on public.teams_overview to anon;   -- (acil durum; gerekmez)
-- =========================================================

begin;

-- ---------- 0) Önkoşul: görünüm var mı ----------
do $$
begin
  if to_regclass('public.teams_overview') is null then
    raise exception '0015 uygulanmamış: public.teams_overview yok. Önce 0015_team_join_applications.sql koşun.';
  end if;
end $$;

-- ---------- 1) anon + PUBLIC: hiçbir yetki ----------
-- (PUBLIC'ten revoke, herkese açık grant yolu da kapatır; anon kontrolü
--  DO bloğunda PUBLIC grant'larını da kapsar: PUBLIC'i herkes miras alır.)
revoke all on public.teams_overview from anon, public;

-- ---------- 2) authenticated: yalnız okuma ----------
-- Görünümde yazım capability'si yok; 0015 zaten insert/update/delete'i
-- authenticated'ten revoke etmişti — idempotent olarak tekrarlanır.
revoke insert, update, delete on public.teams_overview from authenticated;
grant select on public.teams_overview to authenticated;

-- ---------- 3) Kendi kendini doğrulama: yanlış durumda transaction geri alınır ----------
do $$
declare
  v_anon boolean;
  v_auth boolean;
begin
  -- anon rolü Supabase'de vardır; yoksa (self-hosted) bu kontrol atlanır.
  v_anon := to_regrole('anon') is not null;

  if v_anon then
    -- has_table_privilege anon üzerinden bakar: grant PUBLIC'e yapılmışsa
    -- da anon miras aldığı için true döner → tek kontrol yeterli.
    if has_table_privilege('anon', 'public.teams_overview', 'SELECT') then
      raise exception 'anon için teams_overview SELECT yetkisi hâlâ açık — revoke uygulanmadı.';
    end if;
  end if;

  select has_table_privilege('authenticated', 'public.teams_overview', 'SELECT')
    into v_auth;
  if not v_auth then
    raise exception 'authenticated SELECT verilemedi — panel ekipler listesi okuyamaz.';
  end if;
end $$;

commit;
