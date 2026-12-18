-- =========================================================
-- FİRMA REHBERİ — 0034 etkileşim özeti ve firma bazlı sayfalı okuma
--
-- AMAÇ:
--   * /yonetim/etkilesimler sayfası ve Dashboard "Dijital Görünürlük"
--     bölümü artık tüm `company_engagement_counters` tablosunu istemciye
--     indirmiyor. İstatistikler sunucuda toplanır; firma bazlı liste
--     sunucu taraflı arama, sıralama ve sayfalamayla parça parça okunur.
--   * Temsilci panelindeki "Dijital Görünürlük" sayfası yalnız genel
--     toplamları görebilir (firma adı/kimliği dönmez).
--
-- NEDEN MIGRATION / YENİ TABLO YOK:
--   `company_engagement_counters` RLS politikası yalnız `admin` rolüne
--   okuma verir (0018/0019). Temsilci rolünün genel toplamları okuyabilmesi
--   için tablo politikası gevşetilmez; bunun yerine rol denetimi yapan
--   SECURITY DEFINER bir özet fonksiyonu tanımlanır. Yeni tablo, kolon
--   veya kayıt oluşturulmaz; mevcut sayaç değerleri ve sayım mantığı
--   DEĞİŞMEZ.
--
-- GÜVENLİK:
--   * Fonksiyonlar `security definer` ve `set search_path = public`.
--   * anon/public için EXECUTE kapalıdır; yalnız `authenticated` çağırır.
--   * `engagement_public_summary`: admin veya temsilci → yalnız tür başına
--     birikimli toplam (count), 0033 filtered toplamı, firma sayısı ve son
--     güncelleme zamanı. Firma kimliği/adı veya olay kaydı dönmez.
--   * `engagement_companies_page`: yalnız admin → sayfalanmış firma
--     sayaçları. Arama/sıralama/sayfalama sunucuda yapılır.
--
-- ÖNKOŞUL: 0018, 0019 ve 0033 (filtered_count kolonu) uygulanmış olmalı.
--   0033 henüz yoksa `to_jsonb(c)->>'filtered_count'` null döner; panel
--   tek dönem (count) göstermeye geri düşer, migration hata vermez.
--
-- DOĞRULAMA (salt okunur):
--   select has_function_privilege('anon',
--     'public.engagement_public_summary()', 'EXECUTE');           -- false
--   select has_function_privilege('authenticated',
--     'public.engagement_public_summary()', 'EXECUTE');           -- true
--   select has_function_privilege('temsilci değil, authenticated',
--     'public.engagement_companies_page(text,text,text,text,integer,integer)',
--     'EXECUTE');                                                 -- true
--   -- Admin oturumuyla:
--   select * from public.engagement_public_summary();             -- tür başına
--   -- Toplamlar mevcut tabloyla aynı olmalı:
--   select kind, sum(count) from public.company_engagement_counters
--    group by kind order by kind;
--
-- GERİ ALMA:
--   drop function if exists public.engagement_companies_page(text,text,text,text,integer,integer);
--   drop function if exists public.engagement_public_summary();
-- =========================================================

begin;

-- ---------- A) ÖZET: tür başına birikimli toplam (admin + temsilci) ----------
create or replace function public.engagement_public_summary()
returns table (
  kind text,
  total bigint,
  filtered bigint,
  companies bigint,
  updated_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_companies bigint;
  v_updated timestamptz;
begin
  if current_app_role() is null
     or current_app_role()::text not in ('admin', 'temsilci') then
    raise exception 'yetkisiz' using errcode = '42501';
  end if;

  select count(distinct c.company_id), max(c.updated_at)
    into v_companies, v_updated
    from public.company_engagement_counters c;

  return query
  select
    c.kind,
    coalesce(sum(c.count), 0)::bigint as total,
    case
      when bool_or((to_jsonb(c) -> 'filtered_count') is not null)
        then coalesce(sum((to_jsonb(c) ->> 'filtered_count')::bigint), 0)::bigint
      else null
    end as filtered,
    v_companies,
    v_updated
  from public.company_engagement_counters c
  where c.kind in ('profil', 'telefon', 'whatsapp', 'yol', 'instagram', 'web')
  group by c.kind;
end $$;

-- ---------- B) FİRMA BAZLI SAYFALI LİSTE (yalnız admin) ----------
create or replace function public.engagement_companies_page(
  p_q text default '',
  p_era text default 'all',
  p_sort text default 'total',
  p_dir text default 'desc',
  p_limit integer default 50,
  p_offset integer default 0
)
returns table (
  company_id uuid,
  name text,
  published boolean,
  profil bigint,
  telefon bigint,
  whatsapp bigint,
  yol bigint,
  instagram bigint,
  web bigint,
  total bigint,
  grand_total bigint
)
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_q text := lower(translate(btrim(coalesce(p_q, '')), 'çÇğĞıIİöÖşŞüÜ', 'ccggiiioossuu'));
  v_era text := case when p_era in ('new', 'old') then p_era else 'all' end;
  v_sort text := case
    when p_sort in ('name', 'profil', 'telefon', 'whatsapp', 'yol', 'instagram', 'web', 'total')
      then p_sort
    else 'total'
  end;
  v_dir text := case when lower(coalesce(p_dir, 'desc')) = 'asc' then 'asc' else 'desc' end;
  v_limit integer := least(greatest(coalesce(p_limit, 50), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_sql text;
begin
  if current_app_role() is distinct from 'admin'::app_role then
    raise exception 'yetkisiz' using errcode = '42501';
  end if;

  v_sql := format($sql$
    with raw as (
      select
        c.company_id,
        c.kind,
        c.count,
        coalesce((to_jsonb(c) ->> 'filtered_count')::bigint, 0) as filtered_count
      from public.company_engagement_counters c
    ),
    counts as (
      select
        r.company_id,
        sum(case when r.kind = 'profil' then
          case $1 when 'new' then r.filtered_count
                   when 'old' then greatest(r.count - r.filtered_count, 0)
                   else r.count end
          else 0 end)::bigint as profil,
        sum(case when r.kind = 'telefon' then
          case $1 when 'new' then r.filtered_count
                   when 'old' then greatest(r.count - r.filtered_count, 0)
                   else r.count end
          else 0 end)::bigint as telefon,
        sum(case when r.kind = 'whatsapp' then
          case $1 when 'new' then r.filtered_count
                   when 'old' then greatest(r.count - r.filtered_count, 0)
                   else r.count end
          else 0 end)::bigint as whatsapp,
        sum(case when r.kind = 'yol' then
          case $1 when 'new' then r.filtered_count
                   when 'old' then greatest(r.count - r.filtered_count, 0)
                   else r.count end
          else 0 end)::bigint as yol,
        sum(case when r.kind = 'instagram' then
          case $1 when 'new' then r.filtered_count
                   when 'old' then greatest(r.count - r.filtered_count, 0)
                   else r.count end
          else 0 end)::bigint as instagram,
        sum(case when r.kind = 'web' then
          case $1 when 'new' then r.filtered_count
                   when 'old' then greatest(r.count - r.filtered_count, 0)
                   else r.count end
          else 0 end)::bigint as web
      from raw r
      group by r.company_id
      having sum(r.count) > 0
    ),
    joined as (
      select
        co.id as company_id,
        co.name,
        co.published,
        x.profil,
        x.telefon,
        x.whatsapp,
        x.yol,
        x.instagram,
        x.web,
        (x.profil + x.telefon + x.whatsapp + x.yol + x.instagram + x.web)::bigint as total
      from public.companies co
      join counts x on x.company_id = co.id
      where (x.profil + x.telefon + x.whatsapp + x.yol + x.instagram + x.web) > 0
        and (
          $2 = ''
          or lower(translate(co.name, 'çÇğĞıIİöÖşŞüÜ', 'ccggiiioossuu')) like '%%' || $2 || '%%'
        )
    )
    select
      company_id,
      name,
      published,
      profil,
      telefon,
      whatsapp,
      yol,
      instagram,
      web,
      total,
      count(*) over()::bigint as grand_total
    from joined
    order by %1$I %2$s, name asc, company_id asc
    limit $3 offset $4
  $sql$, v_sort, v_dir);

  return query execute v_sql using v_era, v_q, v_limit, v_offset;
end $$;

-- ---------- C) YETKİLER: anon/public kapalı, yalnız authenticated ----------
revoke all on function public.engagement_public_summary() from public, anon;
grant execute on function public.engagement_public_summary() to authenticated;

revoke all on function public.engagement_companies_page(text, text, text, text, integer, integer)
  from public, anon;
grant execute on function public.engagement_companies_page(text, text, text, text, integer, integer)
  to authenticated;

commit;
