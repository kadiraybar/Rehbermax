-- FİRMA REHBERİ — Firma arşivleme ve korumalı kalıcı silme (0020)
--
-- AMAÇ:
--   1) `published` (yayın dışı) ile `archived_at` (arşiv) durumlarını ayırmak.
--      Arşiv geri alınabilir; arşivli firma yayına alınamaz.
--   2) Kalıcı silmeyi yalnız ilişkili finansal/etkileşim geçmişi OLMAYAN
--      firmada açmak. Satış, ödeme, üyelik, komisyon, ekip hakedişi,
--      etkileşim sayacı/bildirimi varsa silme DB seviyesinde engellenir.
--   3) Denetim kaydını `log_audit` ile tek kaynakta tutmak (ikinci audit yok).
--   4) Aday dönüşüm bağlantısını korumak: mevcut FK
--      `leads.converted_to_company_id → companies(id) ON DELETE SET NULL`
--      aynen çalışır; aday kaydı silinmez.
--
-- DEĞİŞMEYENLER: companies tablosunun mevcut kolonları, RLS politikaları
--   (admin full companies zaten admin-only DELETE/UPDATE verir), 0016 yayın
--   guard'ı ve tüm satış/ödeme/komisyon RPC'leri.
--
-- ÖNKOŞUL: 0001 (companies/sales/memberships/commissions/audit_log/log_audit),
--   0014 (team_commissions), 0018 (company_engagement_*), 0016 (yayın guard'ı).
--
-- UYGULAMA SONRASI DOĞRULAMA (salt okunur):
--   psql> select column_name from information_schema.columns
--          where table_name='companies' and column_name='archived_at';
--   psql> select tgname from pg_trigger where tgrelid='public.companies'::regclass;
--   psql> select has_function_privilege('anon',
--          'public.set_company_archived(uuid, boolean)', 'EXECUTE'); -- false
--   psql> select has_function_privilege('authenticated',
--          'public.delete_company_permanently(uuid)', 'EXECUTE'); -- true
--
-- GERİ ALMA (rollback):
--   drop function if exists public.delete_company_permanently(uuid);
--   drop function if exists public.set_company_archived(uuid, boolean);
--   drop trigger if exists companies_guard_archive on public.companies;
--   drop trigger if exists companies_guard_delete on public.companies;
--   drop function if exists public.guard_company_archive();
--   drop function if exists public.guard_company_delete();
--   drop index if exists public.companies_archived_idx;
--   alter table public.companies drop column if exists archived_at;

begin;

-- ---------- 1) Arşiv işareti ----------
alter table public.companies
  add column if not exists archived_at timestamptz;

comment on column public.companies.archived_at is
  'Arşivlenme zamanı; doluysa firma yayın dışıdır ve varsayılan listelerde görünmez.';

create index if not exists companies_archived_idx
  on public.companies (archived_at)
  where archived_at is not null;

-- ---------- 2) Arşiv/yayın tutarlılığı trigger'ı ----------
-- Arşiv değişikliği yalnız admin; arşivli firma yayında olamaz.
-- 0016'daki yayın guard'ı ayrıca çalışır (published true→false geçişi audit'i).
create or replace function public.guard_company_archive()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    if new.archived_at is not null and current_app_role() is distinct from 'admin'::app_role then
      raise exception 'Arşivli firma yalnız yönetici tarafından oluşturulabilir.'
        using errcode = '42501';
    end if;
    if new.published and new.archived_at is not null then
      raise exception 'Arşivli firma yayında oluşturulamaz.'
        using errcode = '23514';
    end if;
    return new;
  end if;

  if new.archived_at is distinct from old.archived_at
     and current_app_role() is distinct from 'admin'::app_role then
    raise exception 'Firma arşiv durumunu yalnızca yönetici değiştirebilir.'
      using errcode = '42501';
  end if;

  if new.published and new.archived_at is not null then
    raise exception 'Arşivlenmiş firma yayına alınamaz; önce arşivden çıkarın.'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke execute on function public.guard_company_archive() from public, anon, authenticated;

drop trigger if exists companies_guard_archive on public.companies;
create trigger companies_guard_archive
  before insert or update on public.companies
  for each row execute function public.guard_company_archive();

-- ---------- 3) Kalıcı silme guard'ı ----------
-- Finansal veya etkileşim geçmişi olan firma DELETE edilemez. Bu trigger
-- doğrudan PostgREST DELETE'i için de çalışır; RPC'ye bağlı değildir.
create or replace function public.guard_company_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sales int;
  v_payments int;
  v_memberships int;
  v_commissions int;
  v_team_commissions int;
  v_engagement int;
  v_notifications int;
begin
  if current_app_role() is distinct from 'admin'::app_role then
    raise exception 'Firmayı yalnızca yönetici silebilir.'
      using errcode = '42501';
  end if;

  select count(*) into v_sales from public.sales where company_id = old.id;
  select count(*) into v_memberships from public.memberships where company_id = old.id;
  select count(*) into v_payments
    from public.payments p join public.sales s on s.id = p.sale_id
   where s.company_id = old.id;
  select count(*) into v_commissions
    from public.commissions c join public.sales s on s.id = c.sale_id
   where s.company_id = old.id;
  select count(*) into v_team_commissions
    from public.team_commissions tc join public.sales s on s.id = tc.sale_id
   where s.company_id = old.id;
  select count(*) into v_engagement
    from public.company_engagement_counters where company_id = old.id;
  select count(*) into v_notifications
    from public.company_engagement_notifications where company_id = old.id;

  if v_sales + v_payments + v_memberships + v_commissions
     + v_team_commissions + v_engagement + v_notifications > 0 then
    raise exception
      'Firma kalıcı silinemez: % satış, % ödeme, % üyelik, % komisyon, % ekip hakedişi, % etkileşim kaydı var. Finansal ve geçmiş kayıtları korumak için arşivleyin.',
      v_sales, v_payments, v_memberships, v_commissions,
      v_team_commissions, v_engagement + v_notifications
      using errcode = '23503';
  end if;

  return old;
end;
$$;

revoke execute on function public.guard_company_delete() from public, anon, authenticated;

drop trigger if exists companies_guard_delete on public.companies;
create trigger companies_guard_delete
  before delete on public.companies
  for each row execute function public.guard_company_delete();

-- ---------- 4) Arşivle / arşivden çıkar (yalnız admin) ----------
create or replace function public.set_company_archived(
  p_company_id uuid,
  p_archived boolean
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.companies;
begin
  if current_app_role() is distinct from 'admin'::app_role then
    raise exception 'Yalnızca yönetici firmayı arşivleyebilir.'
      using errcode = '42501';
  end if;
  if p_archived is null then
    raise exception 'Arşiv durumu belirtilmedi.';
  end if;

  select * into c from public.companies where id = p_company_id for update;
  if not found then
    raise exception 'Firma bulunamadı.';
  end if;

  if p_archived and c.archived_at is not null then
    return;
  end if;
  if not p_archived and c.archived_at is null then
    return;
  end if;

  if p_archived then
    -- published true→false geçişi 0016 trigger'ında ayrıca auditlenir.
    update public.companies
       set archived_at = now(),
           published = false,
           updated_at = now()
     where id = c.id;

    perform public.log_audit(
      'firma_arsivlendi',
      format('%s arşivlendi (satış, üyelik, komisyon ve etkileşim kayıtları korundu)', c.name),
      jsonb_build_object(
        'company_id', c.id,
        'company_name', c.name,
        'previous_published', c.published,
        'archived', true
      )
    );
  else
    update public.companies
       set archived_at = null,
           updated_at = now()
     where id = c.id;

    perform public.log_audit(
      'firma_arsivden_cikarildi',
      format('%s arşivden çıkarıldı', c.name),
      jsonb_build_object(
        'company_id', c.id,
        'company_name', c.name,
        'archived', false
      )
    );
  end if;
end;
$$;

revoke execute on function public.set_company_archived(uuid, boolean)
  from public, anon, service_role;
grant execute on function public.set_company_archived(uuid, boolean)
  to authenticated;

-- ---------- 5) Kalıcı silme (yalnız admin, guard'lı) ----------
create or replace function public.delete_company_permanently(
  p_company_id uuid
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c public.companies;
begin
  if current_app_role() is distinct from 'admin'::app_role then
    raise exception 'Firmayı yalnızca yönetici silebilir.'
      using errcode = '42501';
  end if;

  select * into c from public.companies where id = p_company_id for update;
  if not found then
    raise exception 'Firma bulunamadı.';
  end if;

  -- İlişki kontrolü ve engelleme companies_guard_delete trigger'ındadır.
  delete from public.companies where id = c.id;

  perform public.log_audit(
    'firma_silindi',
    format('%s kalıcı olarak silindi', c.name),
    jsonb_build_object(
      'company_id', c.id,
      'company_name', c.name,
      'slug', c.slug,
      'was_published', c.published,
      'was_archived', c.archived_at is not null
    )
  );
end;
$$;

revoke execute on function public.delete_company_permanently(uuid)
  from public, anon, service_role;
grant execute on function public.delete_company_permanently(uuid)
  to authenticated;

commit;
