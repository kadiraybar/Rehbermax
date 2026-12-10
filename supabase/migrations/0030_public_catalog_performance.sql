-- 0030 — KAMU KATALOĞU PERFORMANSI (NİHAİ — CANLIYA ONAYSIZ UYGULANMAZ)
--
-- Amaç: 5.000 / 20.000 / 50.000+ yayın firmasında
--   1) kamu listelerinin sıralama/filtre sorgularını indeksli çalıştırmak,
--   2) ana sayfa + iletişim sayaçlarını TEK istekte (tek RPC) döndürmek,
--   3) /firmalar ilçe sayaçlarını TEK istekte döndürmek.
--
-- TASARIM NOTLARI (ilk taslaktan farkları):
--   * `search_text` generated column ve trigram indeksi KALDIRILDI. Gerekçe:
--       - Uygulama kodu (src/lib/catalog.ts) hiçbir sorguda `search_text`
--         kullanmıyor; arama `name/district/description/address` ILIKE
--         varyantları + `category_id` ile yapılıyor.
--       - Kolon yalnız ad + ilçe + açıklama içeriyordu; ileride ona geçilseydi
--         ADRES ve KATEGORİ araması sessizce kaybolurdu (davranış gerilemesi).
--       - Kullanılmayan generated column, tabloyu baştan yazar (rewrite) ve
--         açıklama boyutunda ek depolama + her yazımda maliyet getirirdi.
--     Sonuç: bu migration HİÇBİR tabloyu yeniden yazmaz, yalnız indeks/fonksiyon
--     ekler. Arama davranışı DEĞİŞMEZ (alan kümesi aynı kalır). Arama için
--     indeksli Türkçe katlama, ayrı bir kod değişikliği (arama RPC'si) ister —
--     bu dosyanın kapsamı dışıdır.
--   * `pg_trgm` 0001_init.sql'de zaten kurulu (`create extension if not exists
--     pg_trgm`); bu dosyada ek kurulum GEREKMEZ.
--   * Fonksiyonlar `security invoker`: RLS aynen uygulanır. anon yalnız
--     `published = true` satırları görür (0001 "anon company read (published)"
--     policy'si). Her iki fonksiyon da `published` filtresini açıkça yazar;
--     böylece ADMIN çağrısında da yalnız kamuya açık sayılar döner.
--   * Veri değiştirilmez/silinmez: yalnız CREATE INDEX, CREATE FUNCTION, GRANT
--     ve ANALYZE. Geri alma bloğu dosyanın sonunda.
--
-- UYGULAMA:
--   Supabase → SQL Editor'de bu dosyanın TAMAMINI tek seferde çalıştırın.
--   Dosya tek transaction'dır; hata olursa hiçbir şey uygulanmaz.
--   Not: `CREATE INDEX` (CONCURRENTLY değil) kısa süreli SHARE kilidi alır;
--   yazma işlemleri indeks kurulumu boyunca bekler. 5k–50k satırda bu süre
--   genelde 1 saniyenin altındadır; yine de düşük trafik saatinde çalıştırın.
--
-- TEKRAR ÇALIŞTIRILABİLİRLİK: Dosyanın tamamı idempotenttir
--   (create index if not exists / create or replace function / tekrar GRANT).
--   İkinci çalıştırma hata vermez, veriye dokunmaz.
--
-- UYGULAMA SONRASI DOĞRULAMA (salt okunur):
--   -- 1) Fonksiyonlar var ve invoker:
--   select proname, prosecdef, provolatile
--     from pg_proc
--    where pronamespace = 'public'::regnamespace
--      and proname in ('public_catalog_stats','public_district_counts');
--   -- beklenen: prosecdef = false (security invoker), provolatile = 's' (stable)
--   -- 2) anon çalıştırabiliyor:
--   select has_function_privilege('anon','public.public_catalog_stats()','EXECUTE');            -- true
--   select has_function_privilege('anon','public.public_district_counts(uuid)','EXECUTE');     -- true
--   -- 3) İndeksler:
--   select indexname from pg_indexes
--    where schemaname = 'public' and tablename = 'companies'
--      and indexname like 'companies_pub_%';
--   -- 4) RPC çıktısı (SQL editöründe anon rolüyle değil, doğrudan):
--   select public.public_catalog_stats();                        -- total + categories + cities
--   select * from public.public_district_counts((select id from public.cities limit 1));
--   -- 5) REST tarafı (istemci anahtarıyla):
--   --    POST /rest/v1/rpc/public_catalog_stats  -> 200, {"total": N, "categories": {...}, "cities": {...}}
--   --    POST /rest/v1/rpc/public_district_counts {"p_city_id": "<uuid>"} -> 200, [{"district":"...","count":N}]

begin;

-- ---------------------------------------------------------------- indeksler
-- Kamu sorguları HER ZAMAN `published = true` ile gezilir → kısmi indeksler
-- yalnız yayın satırlarını taşır (küçük, hızlı; yazma maliyeti düşük).

-- Ana sayfa vitrini: `order by featured desc, created_at desc limit N`
--   (catalog.ts → fetchShowcaseCompanies)
create index if not exists companies_pub_featured_created_idx
  on public.companies (featured desc, created_at desc)
  where published;

-- Liste sayfası varsayılan sırası: `order by featured desc, name asc`
--   (catalog.ts → fetchCatalogPage, filtre yokken tam sıralı tarama)
create index if not exists companies_pub_featured_name_idx
  on public.companies (featured desc, name)
  where published;

-- Kategori sayfaları + "benzer firmalar": `where category_id = ? order by featured desc, name`
create index if not exists companies_pub_category_idx
  on public.companies (category_id, featured desc, name)
  where published;

-- Şehir/ilçe filtresi ve ilçe sayaçları: `where city_id = ? [and district = ?]`
create index if not exists companies_pub_city_idx
  on public.companies (city_id, district)
  where published;

-- ---------------------------------------------------------------- sayaçlar
-- Ana sayfa/iletişim: toplam + kategori + şehir sayaçları TEK istekte.
-- anon için RLS gereği yalnız yayın firmalar görünür; `published` filtresi
-- admin çağrısında da kamu semantiğini korur.
create or replace function public.public_catalog_stats()
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select jsonb_build_object(
    'total', (select count(*) from public.companies where published),
    'categories', coalesce((
      select jsonb_object_agg(t.category_id, t.c)
      from (
        select category_id, count(*)::int as c
        from public.companies
        where published and category_id is not null
        group by category_id
      ) t
    ), '{}'::jsonb),
    'cities', coalesce((
      select jsonb_object_agg(t.city_id, t.c)
      from (
        select city_id, count(*)::int as c
        from public.companies
        where published and city_id is not null
        group by city_id
      ) t
    ), '{}'::jsonb)
  );
$$;

comment on function public.public_catalog_stats() is
  'Kamu sayaçları: yayın firma toplamı + kategori/şehir başına adet (jsonb). Yalnız published satırları sayar; anon çağrısında RLS ayrıca filtreler.';

-- /firmalar ilçe sayacı: seçili şehirde ilçe başına yayın firma sayısı.
-- Çıktı kolon adı `count` — istemci (src/lib/catalog.ts) bu adı okur.
create or replace function public.public_district_counts(p_city_id uuid)
returns table (district text, count bigint)
language sql
stable
security invoker
set search_path = public
as $$
  select t.district, t.count
  from (
    select c.district, count(*)::bigint as count
    from public.companies c
    where c.published
      and c.city_id = p_city_id
    group by c.district
  ) t
  order by t.count desc, t.district asc;
$$;

comment on function public.public_district_counts(uuid) is
  'Bir şehirdeki ilçe başına yayın firma sayısı (ilçe adı, adet). anon erişimi RLS ile published-only kalır.';

-- Fonksiyonlar VARSAYILAN olarak PUBLIC'e açıktır (PostgreSQL davranışı);
-- niyeti açık yazmak için anon/authenticated yetkisi tekrar verilir.
-- (Bunlar kamuya açık okuma sayaçlarıdır; yetki daraltması gerekmez.)
grant execute on function public.public_catalog_stats() to anon, authenticated;
grant execute on function public.public_district_counts(uuid) to anon, authenticated;

-- Yeni indekslerin planlayıcı tarafından hemen kullanılması için istatistik.
analyze public.companies;

commit;

-- ============================================================================
-- GERİ ALMA (gerekirse bu bloğu ayrı çalıştırın; veri silinmez):
-- ----------------------------------------------------------------------------
-- drop function if exists public.public_district_counts(uuid);
-- drop function if exists public.public_catalog_stats();
-- drop index if exists public.companies_pub_city_idx;
-- drop index if exists public.companies_pub_category_idx;
-- drop index if exists public.companies_pub_featured_name_idx;
-- drop index if exists public.companies_pub_featured_created_idx;
--
-- Not: Geri alma sonrası uygulama çalışmaya devam eder; catalog.ts RPC 404'ünü
-- bir kez görüp sınırlı sütun taramasına (yedek yol) döner.
-- ============================================================================
