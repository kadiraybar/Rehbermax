-- REHBERMAX — ÖNİZLEME DEĞİŞİKLİKLERİ GERİ ALMA PLANI
-- BU DOSYA ÇALIŞTIRILMADI. Yalnız önizleme amaçlıdır.
-- Uygulama öncesi her satırı ve şirket kimliğini doğrulayın.
-- Oluşturma: 19 Aralık 2026 00:15
-- Kaynak: canlı Supabase (salt okunur REST)

begin;

-- Ziraat Bankası Termal Şubesi (ziraat-bankasi-termal-subesi) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Çınarcık' where id = '16d58c0d-a688-4b4e-b5dd-8d2f956d0066';

-- Ziraat Bankası Termal Şubesi (ziraat-bankasi-termal-subesi) — description (ilçe_düzeltmesi_sonrası_önizleme)
update public.companies set description = '' where id = '16d58c0d-a688-4b4e-b5dd-8d2f956d0066';

-- Esce Grup - Giyotin Cam & Otomatik Kapı & Pergole (esce-grup-giyotin-cam-otomatik-kapi-pergole) — description (önizleme)
update public.companies set description = '' where id = 'eef8d6a4-b25e-4848-be6c-f750fb1ef43a';

-- Akbank-erdemli Şubesi (akbank-erdemli-subesi) — description (önizleme)
update public.companies set description = '' where id = 'b703cb04-460b-488c-a8e7-8c27ee72829f';

-- Manisa 3. Noterliği (manisa-3-noterligi) — description (önizleme)
update public.companies set description = '' where id = '30f73afc-b300-4221-aa19-20eefc067ac0';

-- 1. Noter (1-noter-5) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Mazgirt' where id = '19a1a118-5d9c-44d7-9208-9a2858401c85';

-- Akbank Hatay/İzmir Şubesi (akbank-hatayizmir-subesi) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Karabağlar' where id = 'd3563b98-2f0e-473b-a218-96db488634bb';

-- Akbank Hatay/İzmir Şubesi (akbank-hatayizmir-subesi) — description (ilçe_düzeltmesi_sonrası_önizleme)
update public.companies set description = '' where id = 'd3563b98-2f0e-473b-a218-96db488634bb';

-- Damak Fırını Bakery (damak-firini-bakery) — description (önizleme)
update public.companies set description = '' where id = '780f1a60-cc33-4631-8dfa-6f3f5ffd0d45';

-- DenizBank Trakya Bölge Müdürlüğü (denizbank-trakya-bolge-mudurlugu) — description (önizleme)
update public.companies set description = '' where id = '96c7587b-3e19-4b1b-bb97-7750006284ad';

-- Halkbank Yeni Çorlu Şubesi (halkbank-yeni-corlu-subesi) — description (önizleme)
update public.companies set description = '' where id = '8cdbc0a0-ec83-4d31-a54d-d9cb6432a9a3';

-- Hayrabolu Noterliği (hayrabolu-noterligi) — description (önizleme)
update public.companies set description = '' where id = '6e642e6f-5022-4f96-a887-230208dd70bb';

-- Kaş 2. Noterliği (kas-2-noterligi) — description (önizleme)
update public.companies set description = '' where id = '9105e6b6-0bbc-4fe6-b322-498ee2bb2a84';

-- Manavgat 3. Noterliği (manavgat-3-noterligi) — description (önizleme)
update public.companies set description = '' where id = 'b53682fc-677b-48f3-8d78-b9505b3db99d';

-- Adana 15. Noterliği Cennet ERYILMAZ (adana-15-noterligi-cennet-eryilmaz) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Çukurova' where id = 'bbff7ea5-9f2c-4833-a4a8-d73007564567';

-- Adana 15. Noterliği Cennet ERYILMAZ (adana-15-noterligi-cennet-eryilmaz) — description (ilçe_düzeltmesi_sonrası_önizleme)
update public.companies set description = '' where id = 'bbff7ea5-9f2c-4833-a4a8-d73007564567';

-- Adana Sofrası Burdur (adana-sofrasi-burdur) — description (önizleme)
update public.companies set description = '' where id = '1b9d7501-41eb-4e0c-938a-54c5a45f0343';

-- Akbank Gemlik Şubesi (akbank-gemlik-subesi) — description (önizleme)
update public.companies set description = '' where id = '02d0fa1e-ae7a-44ad-957e-aa8b22198f7c';

-- Akbank Mavişehir Şubesi (akbank-mavisehir-subesi) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Çiğli' where id = '61dd971c-1795-4755-b898-df85f5079e57';

-- Akbank Mavişehir Şubesi (akbank-mavisehir-subesi) — description (ilçe_düzeltmesi_sonrası_önizleme)
update public.companies set description = '' where id = '61dd971c-1795-4755-b898-df85f5079e57';

-- Çaycuma Sınav (caycuma-sinav) — description (önizleme)
update public.companies set description = '' where id = '696bf14a-9345-498d-8167-b066ae95d83d';

-- DenizBank Biga Şubesi (denizbank-biga-subesi) — description (önizleme)
update public.companies set description = '' where id = '26777c07-6d3f-41dc-8076-2b5924a178bc';

-- DenizBank Kuyumcukent Şubesi (denizbank-kuyumcukent-subesi) — description (önizleme)
update public.companies set description = '' where id = '076f3e3a-015a-4c3f-871b-d1d688c73462';

-- Dünya Katılım Bankası Çorlu Şubesi (dunya-katilim-bankasi-corlu-subesi) — description (önizleme)
update public.companies set description = '' where id = 'fbc87bff-de42-47dd-9576-99fdf08f415b';

-- Dünya Katılım Bankası İzmit Şubesi (dunya-katilim-bankasi-izmit-subesi) — description (önizleme)
update public.companies set description = '' where id = '2e064e75-4062-4b90-9d94-d973c5dd2c66';

-- Eleşkirt Noterliği (eleskirt-noterligi) — description (önizleme)
update public.companies set description = '' where id = '68f123ca-b762-4150-a705-549b68754105';

-- Garanti BBVA Alanya Sanayi Şubesi (garanti-bbva-alanya-sanayi-subesi) — description (önizleme)
update public.companies set description = '' where id = '4e396336-1b6f-4383-b5cd-1ffa03420a94';

-- Garanti BBVA Bağlar / Eskişehir Şubesi (garanti-bbva-baglar-eskisehir-subesi) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Han' where id = 'cc82e543-f9c0-4e34-bd65-67b548b3f417';

-- Garanti BBVA Bağlar / Eskişehir Şubesi (garanti-bbva-baglar-eskisehir-subesi) — description (ilçe_düzeltmesi_sonrası_önizleme)
update public.companies set description = '' where id = 'cc82e543-f9c0-4e34-bd65-67b548b3f417';

-- Garanti BBVA Kars Şubesi (garanti-bbva-kars-subesi) — description (önizleme)
update public.companies set description = '' where id = '9972eb7d-1d75-49bf-a987-6464efe7bfb9';

-- Garanti BBVA Karşıyaka Çarşı Şubesi (garanti-bbva-karsiyaka-carsi-subesi) — description (önizleme)
update public.companies set description = '' where id = '92a0268b-ac48-4ee0-bc49-dc41221e5671';

-- Garanti BBVA Ulugazi/İzmit Şubesi (garanti-bbva-ulugaziizmit-subesi) — description (önizleme)
update public.companies set description = '' where id = '07134bbf-c37f-458e-a31d-dfab425e9a99';

-- Halkbank Bandırma Şubesi (halkbank-bandirma-subesi) — description (önizleme)
update public.companies set description = '' where id = '8681f42c-8927-4620-b7cb-cb87b4d16fbc';

-- Halkbank Büsan Sanayi Sitesi Şubesi (halkbank-busan-sanayi-sitesi-subesi) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Halkapınar' where id = '92ed9be8-78f5-4bd6-81fb-93fbf45354bb';

-- Halkbank Büsan Sanayi Sitesi Şubesi (halkbank-busan-sanayi-sitesi-subesi) — description (ilçe_düzeltmesi_sonrası_önizleme)
update public.companies set description = '' where id = '92ed9be8-78f5-4bd6-81fb-93fbf45354bb';

-- Halkbank Gökçeada Şubesi (halkbank-gokceada-subesi) — description (önizleme)
update public.companies set description = '' where id = '1a4ef26f-afc5-434d-931a-900baf58521c';

-- Halkbank Karakoçan Şubesi (halkbank-karakocan-subesi) — description (önizleme)
update public.companies set description = '' where id = '3bd729b0-06ff-4686-9826-2d369c43c84b';

-- Emlak Katılım Sincan Şubesi (emlak-katilim-sincan-subesi) — description (önizleme)
update public.companies set description = '' where id = 'd1e35b60-f594-4ece-a2fd-1fe34dcbd546';

-- Garanti BBVA Seyitnizam Şubesi (garanti-bbva-seyitnizam-subesi) — description (önizleme)
update public.companies set description = '' where id = 'c7627af9-c531-4aba-bee0-79c9d359c445';

-- Halkbank Ankara Ovacık Şubesi (halkbank-ankara-ovacik-subesi) — district (adres_kaynakli_manuel_doğrulama)
update public.companies set district = 'Akyurt' where id = '1efd920c-cce2-47fe-a23f-7ceb0f53c293';

-- Halkbank Ankara Ovacık Şubesi (halkbank-ankara-ovacik-subesi) — description (ilçe_düzeltmesi_sonrası_önizleme)
update public.companies set description = '' where id = '1efd920c-cce2-47fe-a23f-7ceb0f53c293';

-- Halkbank Yeşilpınar Çarşı İstanbul Şubesi (halkbank-yesilpinar-carsi-istanbul-subesi) — description (önizleme)
update public.companies set description = '' where id = '910b82a5-5e0d-4fe7-9f5f-278d80fad189';

-- Öztaş Burdur Şiş-Kebap (oztas-burdur-sis-kebap) — description (önizleme)
update public.companies set description = '' where id = '81220697-0c2c-4cf6-8252-73439a800b38';

-- Ziraat Bankası Aslım Caddesi Şubesi (ziraat-bankasi-aslim-caddesi-subesi) — description (önizleme)
update public.companies set description = '' where id = 'af1f54fa-8316-49f5-bb37-02cacd16ccaa';

-- commit;  -- Geri alma onaylandıktan sonra açın.
