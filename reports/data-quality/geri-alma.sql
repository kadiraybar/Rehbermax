-- REHBERMAX — ÖNİZLEME DEĞİŞİKLİKLERİ GERİ ALMA PLANI
-- BU DOSYA ÇALIŞTIRILMADI. Yalnız önizleme amaçlıdır.
-- Uygulama öncesi her satırı ve şirket kimliğini doğrulayın.
-- Oluşturma: 18 Aralık 2026 16:30
-- Kaynak: yerel anlık görüntü (/tmp/rehbermax-audit)

begin;

-- Ziraat Bankası Termal Şubesi (ziraat-bankasi-termal-subesi) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Çınarcık' where id = '16d58c0d-a688-4b4e-b5dd-8d2f956d0066';

-- Esce Grup - Giyotin Cam & Otomatik Kapı & Pergole (esce-grup-giyotin-cam-otomatik-kapi-pergole) — description (önizleme)
update public.companies set description = '' where id = 'eef8d6a4-b25e-4848-be6c-f750fb1ef43a';

-- Akbank-erdemli Şubesi (akbank-erdemli-subesi) — description (önizleme)
update public.companies set description = '' where id = 'b703cb04-460b-488c-a8e7-8c27ee72829f';

-- 1. Noter (1-noter-5) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Mazgirt' where id = '19a1a118-5d9c-44d7-9208-9a2858401c85';

-- Akbank Hatay/İzmir Şubesi (akbank-hatayizmir-subesi) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Karabağlar' where id = 'd3563b98-2f0e-473b-a218-96db488634bb';

-- Adana 15. Noterliği Cennet ERYILMAZ (adana-15-noterligi-cennet-eryilmaz) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Çukurova' where id = 'bbff7ea5-9f2c-4833-a4a8-d73007564567';

-- Akbank Mavişehir Şubesi (akbank-mavisehir-subesi) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Çiğli' where id = '61dd971c-1795-4755-b898-df85f5079e57';

-- Siirt 2 Noterliği (siirt-2-noterligi) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Tillo' where id = '9ec77a69-6ee5-4af3-b8e1-ea567febd184';

-- Halkbank Ankara Ovacık Şubesi (halkbank-ankara-ovacik-subesi) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Akyurt' where id = '1efd920c-cce2-47fe-a23f-7ceb0f53c293';

-- commit;  -- Geri alma onaylandıktan sonra açın.
