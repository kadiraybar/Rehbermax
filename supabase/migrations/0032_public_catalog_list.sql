-- ============================================================================
-- 0032 — KAMU FİRMA LİSTESİ: ÖNE ÇIKANLAR + EN ÇOK GÖRÜNTÜLENENLER + A-Z
--
-- AMAÇ: /firmalar listesi şu sırada gelir:
--   1) ada göre ilk 100 öne çıkan firma,
--   2) öne çıkan blok dışında en çok profil görüntülenen 100 firma,
--   3) kalan tüm firmalar ada göre A-Z.
--
-- NEDEN RPC: profil görüntülenme sayaçları (`company_engagement_counters`)
-- anon'a kapalıdır (0019). Sıralama sunucuda, sayaçları okuyabilen
-- SECURITY DEFINER bir fonksiyonda kurulur; yanıt yalnız yayındaki
-- firmaların liste kartıdır (`catalog_card`). Sayaç değerleri istemciye
-- sızmaz: yanıtta yalnız firma kartı alanları vardır.
--
-- UYGULAMA SIRASI: bu dosyayı Supabase SQL editöründe (veya
-- `supabase db push` ile) çalıştırın. Çalıştırılmazsa uygulama eski yola
-- düşer: öne çıkanlar + A-Z (RPC 404'ü bir kez denenir, oturum boyunca
-- yedek yol kullanılır).
--
-- GERİ ALMA (ayrı çalıştırın; firma verisi SİLİNMEZ):
--   drop function if exists public.public_catalog_list(uuid, uuid, text, integer, integer);
-- ============================================================================

begin;

create or replace function public.public_catalog_list(
  p_category_id uuid default null,
  p_city_id uuid default null,
  p_district text default null,
  p_limit integer default 30,
  p_offset integer default 0
)
returns jsonb
language sql
stable
security definer
set search_path = public
as $$
  with filtered as (
    select c, coalesce(v.count, 0) as profile_views
    from public.companies c
    left join public.company_engagement_counters v
      on v.company_id = c.id and v.kind = 'profil'
    where c.published
      and (p_category_id is null or c.category_id = p_category_id)
      and (p_city_id is null or c.city_id = p_city_id)
      and (p_district is null or p_district = '' or c.district = p_district)
  ),
  ranked as (
    select
      f.c,
      f.profile_views,
      -- Öne çıkanların kendi içinde ad sırası; öne çıkan olmayanlar sona düşer.
      row_number() over (
        order by
          case when (f.c).featured then (f.c).name end asc nulls last,
          (f.c).id asc
      ) as featured_rank,
      -- Görüntülenme sırası (eşitlikte ad, sonra kimlik).
      row_number() over (
        order by f.profile_views desc, (f.c).name asc, (f.c).id asc
      ) as views_rank
    from filtered f
  ),
  bucketed as (
    select
      r.c,
      r.profile_views,
      case
        when (r.c).featured and r.featured_rank <= 100 then 1
        when r.profile_views > 0 and r.views_rank <= 100 then 2
        else 3
      end as bucket
    from ranked r
  ),
  ordered as (
    select
      b.c,
      row_number() over (
        order by
          b.bucket asc,
          case when b.bucket = 2 then b.profile_views end desc nulls last,
          (b.c).name asc,
          (b.c).id asc
      ) as position
    from bucketed b
  ),
  page as (
    select o.c, o.position
    from ordered o
    where o.position > greatest(coalesce(p_offset, 0), 0)
      and o.position <= greatest(coalesce(p_offset, 0), 0)
                         + least(greatest(coalesce(p_limit, 30), 1), 60)
  )
  select jsonb_build_object(
    'total', (select count(*) from filtered),
    'rows', coalesce(
      (
        select jsonb_agg(public.catalog_card(p.c) order by p.position)
        from page p
      ),
      '[]'::jsonb
    )
  );
$$;

comment on function public.public_catalog_list(uuid, uuid, text, integer, integer) is
  'Kamu firma listesi: ada göre ilk 100 öne çıkan → en çok profil görüntülenen 100 → kalanlar A-Z. {"total", "rows"} döner; sayaç değerleri yanıta girmez.';

grant execute on function public.public_catalog_list(uuid, uuid, text, integer, integer)
  to anon, authenticated;

-- PostgREST şema önbelleğini yenile (fonksiyon /rest/v1/rpc'de görünsün).
notify pgrst, 'reload schema';

commit;
