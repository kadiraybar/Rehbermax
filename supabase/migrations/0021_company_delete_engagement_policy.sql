-- FİRMA REHBERİ — Kalıcı silme politikası: etkileşim verisi engel değil (0021)
--
-- AMAÇ:
--   0020'deki `guard_company_delete`, etkileşim sayaç/bildirimi olan firmayı
--   da silinemez sayıyordu. Bu iki tablo 0018'de `on delete cascade` ile
--   tanımlıdır: firmaya bağlı türetilmiş veridir, finansal geçmiş değildir ve
--   firmayla birlikte güvenle gider. Guard'dan çıkarılır.
--
-- DEĞİŞMEYENLER:
--   - Admin kapısı: silmeyi yalnız `current_app_role() = 'admin'` yapabilir.
--   - Finansal/geçmiş engeli: satış, ödeme/tahsilat, üyelik, temsilci
--     komisyonu, ekip lideri hakedişi varsa DELETE reddedilir (23503).
--   - Aday dönüşümü: leads.converted_to_company_id FK'sı SET NULL kalır.
--   - `delete_company_permanently` RPC'si ve arşivleme (0020) aynen çalışır.
--
-- ÖNKOŞUL: 0020 (companies.archived_at, guard_company_delete,
--   delete_company_permanently), 0018 (etkileşim tabloları + cascade).
--
-- UYGULAMA SONRASI DOĞRULAMA (salt okunur):
--   psql> select prosrc from pg_proc
--          where proname = 'guard_company_delete';  -- etkileşim tablosu yok
--   psql> select tgname from pg_trigger where tgrelid='public.companies'::regclass;
--
-- GERİ ALMA (rollback): 0020'deki guard_company_delete gövdesini yeniden
--   uygulamak yeterlidir (create or replace function).

begin;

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

  if v_sales + v_payments + v_memberships + v_commissions + v_team_commissions > 0 then
    raise exception
      'Firma kalıcı silinemez: % satış, % ödeme, % üyelik, % komisyon, % ekip hakedişi kaydı var. Finansal geçmiş ve geçmiş kayıtlar korunur.',
      v_sales, v_payments, v_memberships, v_commissions, v_team_commissions
      using errcode = '23503';
  end if;

  return old;
end;
$$;

revoke execute on function public.guard_company_delete() from public, anon, authenticated;

-- Trigger aynı fonksiyonu çağırdığı için yeniden kurmaya gerek yok; yine de
-- 0020 uygulanmamış bir veritabanında bu migration tek başına çalışmaz.
do $$
begin
  if not exists (
    select 1 from pg_trigger
     where tgrelid = 'public.companies'::regclass
       and tgname = 'companies_guard_delete'
  ) then
    raise exception '0020 uygulanmadan 0021 uygulanamaz (companies_guard_delete yok).';
  end if;
end;
$$;

commit;
