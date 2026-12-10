-- =========================================================
-- FİRMA REHBERİ — 0025 satış paketi anahtarı
--
-- KÖK NEDEN: Paket seçimi `leads.package_key` (note işaretinde) tutuluyor ama
--   satış kaydına hiç yazılmıyordu; satış ekranında paket adı gösterilemiyor,
--   admin yeni satış açarken paket seçemiyordu (tutar hep Normal fiyat oluyordu).
--
-- BU DOSYA NE YAPAR (idempotent, tekrar koşulabilir):
--   * sales tablosuna nullable `package_key` sütunu ekler
--     (check: normal/featured/web). Nullable = eski satırlar null kalır.
--   * Mevcut satış tutarlarına, durumlarına, ödemelerine, komisyonlara
--     DOKUNULMAZ — geçmiş satışların tutarları geriye dönük değişmez.
--   * Sadece yeni satışlarda paket anahtarı saklanır; tutar yine paket
--     seçiminden (packageAmount) türetilir, elle girilmez.
--
-- UYGULAMA: Supabase Dashboard → SQL Editor → dosyanın tamamını tek seferde
--   koşun. CLI: `supabase db push`.
--
-- DOĞRULAMA (salt okunur):
--   select id, amount, package_key from sales order by created_at desc limit 5;
--   -- eski satırlarda package_key null, tutarlar aynen korunur.
--
-- ROLLBACK:
--   alter table public.sales drop column if exists package_key;
-- =========================================================

begin;

alter table public.sales
  add column if not exists package_key text
  check (package_key in ('normal', 'featured', 'web'));

commit;
