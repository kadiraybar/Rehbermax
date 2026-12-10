-- =========================================================
-- FİRMA REHBERİ — 0024 paket fiyatları: üç bağımsız fiyat alanı
--
-- KÖK NEDEN: app_settings'te yalnız `membership_price` vardı; Öne Çıkan
--   Paket fiyatı istemcide `membership_price * 2` olarak hesaplanıyor ve
--   Ayarlar'dan değiştirilemiyordu. Üçüncü paket (Web Sitesi Paketi) için
--   ise hiç fiyat alanı yoktu.
--
-- BU DOSYA NE YAPAR (idempotent, tekrar koşulabilir):
--   * app_settings'e `featured_price` ve `web_price` sütunları ekler
--     (önce nullable, backfill sonrası NOT NULL + DEFAULT).
--   * Backfill YALNIZCA henüz null olan satırlara uygulanır: Öne Çıkan
--     eskiden `membership_price * 2` idi (mevcut davranış korunur),
--     Web Sitesi Paketi `membership_price * 3` ile başlar. Panelden
--     değiştirilmiş fiyatlar tekrar koşulda EZİLMEZ.
--   * Mevcut Normal paket fiyatı (`membership_price`) DEĞİŞMEZ.
--   * Hiçbir satış/ödeme/üyelik/komisyon tablosuna DOKUNULMAZ —
--     eski satışların tutarları kayıtlıdır, geriye dönük değişmez.
--
-- UYGULAMA: Supabase Dashboard → SQL Editor → dosyanın tamamını tek seferde
--   koşun. CLI: `supabase db push`.
--
-- UYGULAMA SIRASI (önemli): Yeni istemci bu sütunları YAZAR; sütunlar
--   olmadan Ayarlar kaydı PostgREST 42703 verir. ÖNCE bu migration,
--   ARDINDAN yeni build yayına alınmalı.
--
-- DOĞRULAMA (salt okunur):
--   select membership_price, featured_price, web_price from app_settings where id = 1;
--   -- beklenen: featured = membership*2, web = membership*3 (ilk uygulamada)
--
-- ROLLBACK:
--   alter table public.app_settings drop column if exists featured_price;
--   alter table public.app_settings drop column if exists web_price;
-- =========================================================

begin;

alter table public.app_settings
  add column if not exists featured_price numeric check (featured_price >= 0),
  add column if not exists web_price numeric check (web_price >= 0);

-- Backfill: yalnız null satırlar (ilk uygulama). Tekrar koşulmaz.
update public.app_settings
   set featured_price = membership_price * 2
 where featured_price is null;

update public.app_settings
   set web_price = membership_price * 3
 where web_price is null;

alter table public.app_settings
  alter column featured_price set not null,
  alter column featured_price set default 2000;

alter table public.app_settings
  alter column web_price set not null,
  alter column web_price set default 3000;

commit;
