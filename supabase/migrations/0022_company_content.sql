-- FİRMA REHBERİ — Firma içerik kaynağı ve doğrulanmış hizmetler
-- Sürüm: 0022
--
-- AMAÇ: Otomatik firma içerik motorunun (src/lib/companyContent.ts) ürettiği
-- açıklamaların kaynağını ve üretim tarihini izlemek; firma bazında
-- DOĞRULANMIŞ hizmet listesini saklamak. Motor yalnız bu listedeki hizmetleri
-- metne koyar — uydurma hizmet/deneyim/başarı bilgisi üretilmez.
--
-- TASARIM:
--   1) `description_source` — 'manual' (varsayılan) veya 'generated'.
--      Elle yazılan açıklama her zaman 'manual'dır; motor hiçbir zaman
--      mevcut bir açıklamayı kendiliğinden ezmez, öneri yönetici onayıyla
--      uygulanır ve o anda 'generated' işaretlenir.
--   2) `description_generated_at` — yalnız üretilmiş metin uygulandığında dolar.
--   3) `services` — doğrulanmış hizmet etiketleri (jsonb dizi, en fazla 6
--      kısa etiket uygulama katmanında sınırlanır). Boş dizi = bilgi yok.
--
-- DEĞİŞMEYENLER: mevcut kolonlar, RLS politikaları, yayınlama/ödeme
--   trigger'ları (0016), arşiv/silme trigger'ları (0020/0021), RPC'ler ve
--   yetki modeli. Yeni tablo, policy veya trigger EKLENMEZ.
--
-- ÖNKOŞUL: 0001 (companies), 0016 (yayın guard'ı), 0020 (archived_at).
--
-- UYGULAMA: Supabase → SQL Editor'de bu dosyanın TAMAMINI tek seferde çalıştırın.
--   Dosya begin/commit ile sarılıdır ve tekrar çalıştırılabilir (idempotent).
--
-- UYGULAMA SONRASI DOĞRULAMA (salt okunur):
--   select column_name, data_type, column_default
--     from information_schema.columns
--    where table_schema = 'public' and table_name = 'companies'
--      and column_name in ('description_source','description_generated_at','services');
--   select conname from pg_constraint
--    where conrelid = 'public.companies'::regclass and conname like 'companies_description%';
--
-- GERİ ALMA (rollback):
--   alter table public.companies
--     drop constraint if exists companies_description_source_check,
--     drop constraint if exists companies_description_generated_check,
--     drop constraint if exists companies_services_array_check,
--     drop column if exists description_source,
--     drop column if exists description_generated_at,
--     drop column if exists services;

begin;

-- ---------- 1) Açıklama kaynağı ve üretim tarihi ----------
alter table public.companies
  add column if not exists description_source text not null default 'manual',
  add column if not exists description_generated_at timestamptz,
  add column if not exists services jsonb not null default '[]'::jsonb;

-- ---------- 2) Kısıtlar (yeniden çalıştırılabilir) ----------
alter table public.companies
  drop constraint if exists companies_description_source_check,
  add constraint companies_description_source_check
    check (description_source in ('manual', 'generated'));

-- 'generated' işareti yalnız DOLU bir açıklamayla birlikte var olabilir;
-- boş metin hiçbir zaman "üretilmiş" sayılmaz.
alter table public.companies
  drop constraint if exists companies_description_generated_check,
  add constraint companies_description_generated_check
    check (description_source = 'manual' or length(btrim(description)) > 0);

-- Hizmetler her zaman bir dizi olmalı (nesne/metin yazımı reddedilir).
alter table public.companies
  drop constraint if exists companies_services_array_check,
  add constraint companies_services_array_check
    check (jsonb_typeof(services) = 'array');

-- ---------- 3) Açıklamalar ve dokümantasyon ----------
comment on column public.companies.description is
  'Firma açıklaması. Elle yazılabilir veya yönetici onayıyla içerik motorundan uygulanır; kaynağı description_source''ta tutulur.';

comment on column public.companies.description_source is
  'Açıklamanın kaynağı: manual = elle yazıldı, generated = içerik motoru önerisi yönetici onayıyla uygulandı.';

comment on column public.companies.description_generated_at is
  'Açıklama içerik motorundan uygulandıysa üretim/onay zamanı; elle yazımda null.';

comment on column public.companies.services is
  'Doğrulanmış hizmet etiketleri (jsonb dizi). İçerik motoru yalnız bu etiketleri metne koyar; uydurma hizmet üretilmez.';

-- ---------- 4) Toplu içerik taraması için kısmi indeks ----------
-- Yönetim ekranı "açıklaması boş firmalar" listesini sık okur; küçük kısmi
-- indeks bu taramayı hızlandırır ve normal yazımlara ek yük getirmez.
create index if not exists companies_empty_description_idx
  on public.companies (id)
  where length(btrim(description)) = 0;

commit;
