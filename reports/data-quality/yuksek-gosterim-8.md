# Yüksek Gösterimli 8 Sayfa Değerlendirmesi

Rapor zamanı: 19 Aralık 2026 00:15 · Kaynak: canlı Supabase (salt okunur REST)

Her kayıtta mevcut veri, tespit edilen sorunlar, önerilen değişiklik ve doğrulama durumu gösterilir. Hiçbir değişiklik veritabanına uygulanmadı.

## Halkbank Ankara Ovacık Şubesi

| Alan | Mevcut değer |
| --- | --- |
| Firma | Halkbank Ankara Ovacık Şubesi (1efd920c-cce2-47fe-a23f-7ceb0f53c293) |
| Slug | halkbank-ankara-ovacik-subesi |
| Kategori | Bankalar ve banka şubeleri |
| İl / İlçe | Ankara / Akyurt |
| Adres | Vip Tower, Ovacık, Yozgat Blv. No: 72A, 06280 Keçiören/Ankara |
| Telefon | (0312) 950 50 20 |
| Çalışma saatleri | (boş) |
| Koordinat | 40.0048433, 32.8244854 |
| Açıklama | (boş) |
| Profil görüntülenmesi | 4 |

**Tespitler:** adres_ilcesi_uyusmuyor

**Önerilen değişiklikler (önizleme):**

| Alan | Mevcut | Önerilen | Gerekçe | Doğrulama |
| --- | --- | --- | --- | --- |
| district | Akyurt | Keçiören | Adres sonu "Keçiören" diyor; kayıtlı ilçe "Akyurt". | adres_kaynakli_manuel_doğrulama |
| description | (boş) | Bir banka olan Halkbank Ankara Ovacık Şubesi, Ankara Keçiören'de Ovacık Mahallesi'nde hizmet veriyor. | Yalnız mevcut ad, kategori, il/ilçe, mahalle ve doğrulanmış hizmetlerden üretildi; saat/telefon/uydurma bilgi yok. | ilçe_düzeltmesi_sonrası_önizleme |

**Durum:** manuel_doğrulama_gerekli

## Öztaş Burdur

| Alan | Mevcut değer |
| --- | --- |
| Firma | Öztaş Burdur Şiş-Kebap (81220697-0c2c-4cf6-8252-73439a800b38) |
| Slug | oztas-burdur-sis-kebap |
| Kategori | Restoranlar |
| İl / İlçe | Burdur / Merkez |
| Adres | Öztaş Burdur Şiş-Pide-Döner-Kebap salonu, Konak, Halk Pazarı Cd. No:80/1, 15200 Burdur Merkez/Burdur |
| Telefon | 05447345680 |
| Çalışma saatleri | Hafta içi 09:00 - 18:00 · Cumartesi 09:00 - 16:00 · Pazar Kapalı |
| Koordinat | (boş) |
| Açıklama | (boş) |
| Profil görüntülenmesi | 4 |

**Tespitler:** koordinat_eksik

**Önerilen değişiklikler (önizleme):**

| Alan | Mevcut | Önerilen | Gerekçe | Doğrulama |
| --- | --- | --- | --- | --- |
| description | (boş) | Bir restoran olan Öztaş Burdur Şiş-Kebap, Burdur Merkez'in Konak Mahallesi'nde bulunuyor. | Yalnız mevcut ad, kategori, il/ilçe, mahalle ve doğrulanmış hizmetlerden üretildi; saat/telefon/uydurma bilgi yok. | önizleme |

**Durum:** önizleme_hazır

## Palandöken Döviz

| Alan | Mevcut değer |
| --- | --- |
| Firma | Palandöken Döviz (b38b07c6-ea4b-494e-a826-6f0b470d931e) |
| Slug | palandoken-doviz |
| Kategori | Bankalar ve banka şubeleri |
| İl / İlçe | Erzurum / Palandöken |
| Adres | Kazım Karabekir Paşa, Kasım Paşa Cad. No:19, 25100 Erzurum Merkez/Erzurum |
| Telefon | (0442) 213 40 40 |
| Çalışma saatleri | (boş) |
| Koordinat | 39.9106857, 41.2761769 |
| Açıklama | (boş) |
| Profil görüntülenmesi | 3 |

**Tespitler:** adres_ilcesi_resmi_listede_yok

**Önerilen değişiklik:** Yok.

**Açıklama notu:** Konum/ilçe verisi güvenilir değil; önce adres ve ilçe doğrulanmalı.

**Durum:** manuel_doğrulama_gerekli

## Enerya Aydın Kuşadası

| Alan | Mevcut değer |
| --- | --- |
| Firma | Enerya Aydın Kuşadası Müşteri Hizmetleri Ofisi (15105627-6902-4bfc-afab-75fb29e30c0a) |
| Slug | enerya-aydin-kusadasi-musteri-hizmetleri-ofisi |
| Kategori | Bankalar ve banka şubeleri |
| İl / İlçe | Aydın / Kuşadası |
| Adres | Hacıfeyzullah, Sabri Mumcu Cd. No:9, 09400 Kuşadası/Aydın |
| Telefon | (0256) 226 80 50 |
| Çalışma saatleri | (boş) |
| Koordinat | 37.8535139, 27.2588037 |
| Açıklama | (boş) |
| Profil görüntülenmesi | 6 |

**Tespitler:** Konum alanlarında otomatik tespit yok.
**Kategori şüphesi:** Mevcut kategori "Bankalar ve banka şubeleri" bu firma türüyle uyuşmuyor olabilir; öneri: Diğer Profesyonel Hizmetler (manuel doğrula). Otomatik değiştirilmedi.

**Önerilen değişiklik:** Yok.

**Açıklama notu:** Kategori uyumsuzluğu şüphesi var (Bankalar ve banka şubeleri → Diğer Profesyonel Hizmetler (manuel doğrula)); önce kategori doğrulanmalı.

**Durum:** manuel_doğrulama_gerekli

## Emlak Katılım Sincan

| Alan | Mevcut değer |
| --- | --- |
| Firma | Emlak Katılım Sincan Şubesi (d1e35b60-f594-4ece-a2fd-1fe34dcbd546) |
| Slug | emlak-katilim-sincan-subesi |
| Kategori | Bankalar ve banka şubeleri |
| İl / İlçe | Ankara / Sincan |
| Adres | Atatürk, Öncü Sk. No:10, 06936 Sincan/Ankara |
| Telefon | (0312) 969 10 40 |
| Çalışma saatleri | (boş) |
| Koordinat | 39.9633827, 32.5822505 |
| Açıklama | (boş) |
| Profil görüntülenmesi | 5 |

**Tespitler:** Konum alanlarında otomatik tespit yok.

**Önerilen değişiklikler (önizleme):**

| Alan | Mevcut | Önerilen | Gerekçe | Doğrulama |
| --- | --- | --- | --- | --- |
| description | (boş) | Bir banka olan Emlak Katılım Sincan Şubesi, Ankara Sincan'ın Atatürk Mahallesi'nde bulunuyor. | Yalnız mevcut ad, kategori, il/ilçe, mahalle ve doğrulanmış hizmetlerden üretildi; saat/telefon/uydurma bilgi yok. | önizleme |

**Durum:** önizleme_hazır

## Ziraat Bankası Aslım Caddesi

| Alan | Mevcut değer |
| --- | --- |
| Firma | Ziraat Bankası Aslım Caddesi Şubesi (af1f54fa-8316-49f5-bb37-02cacd16ccaa) |
| Slug | ziraat-bankasi-aslim-caddesi-subesi |
| Kategori | Bankalar ve banka şubeleri |
| İl / İlçe | Konya / Karatay |
| Adres | Fevziçakmak, Aslım Cd. No: 101E, 42050 Karatay/Konya |
| Telefon | (0332) 345 04 19 |
| Çalışma saatleri | (boş) |
| Koordinat | 37.951296, 32.5751842 |
| Açıklama | (boş) |
| Profil görüntülenmesi | 3 |

**Tespitler:** Konum alanlarında otomatik tespit yok.

**Önerilen değişiklikler (önizleme):**

| Alan | Mevcut | Önerilen | Gerekçe | Doğrulama |
| --- | --- | --- | --- | --- |
| description | (boş) | Ziraat Bankası Aslım Caddesi Şubesi, Konya Karatay'ın Fevziçakmak Mahallesi'nde bir banka olarak hizmet veriyor. | Yalnız mevcut ad, kategori, il/ilçe, mahalle ve doğrulanmış hizmetlerden üretildi; saat/telefon/uydurma bilgi yok. | önizleme |

**Durum:** önizleme_hazır

## Halkbank Yeşilpınar

| Alan | Mevcut değer |
| --- | --- |
| Firma | Halkbank Yeşilpınar Çarşı İstanbul Şubesi (910b82a5-5e0d-4fe7-9f5f-278d80fad189) |
| Slug | halkbank-yesilpinar-carsi-istanbul-subesi |
| Kategori | Bankalar ve banka şubeleri |
| İl / İlçe | İstanbul / Eyüpsultan |
| Adres | Gündem Towers, Yeşilpınar, Sevgi Sk. No:18/1, 34065 Eyüpsultan/İstanbul |
| Telefon | (0212) 919 46 00 |
| Çalışma saatleri | (boş) |
| Koordinat | 41.0794032, 28.9258447 |
| Açıklama | (boş) |
| Profil görüntülenmesi | 4 |

**Tespitler:** Konum alanlarında otomatik tespit yok.

**Önerilen değişiklikler (önizleme):**

| Alan | Mevcut | Önerilen | Gerekçe | Doğrulama |
| --- | --- | --- | --- | --- |
| description | (boş) | Bir banka olan Halkbank Yeşilpınar Çarşı İstanbul Şubesi, İstanbul Eyüpsultan'ın Yeşilpınar Mahallesi'nde bulunuyor. | Yalnız mevcut ad, kategori, il/ilçe, mahalle ve doğrulanmış hizmetlerden üretildi; saat/telefon/uydurma bilgi yok. | önizleme |

**Durum:** önizleme_hazır

## Garanti BBVA Seyitnizam

| Alan | Mevcut değer |
| --- | --- |
| Firma | Garanti BBVA Seyitnizam Şubesi (c7627af9-c531-4aba-bee0-79c9d359c445) |
| Slug | garanti-bbva-seyitnizam-subesi |
| Kategori | Bankalar ve banka şubeleri |
| İl / İlçe | İstanbul / Zeytinburnu |
| Adres | Seyitnizam, Mevlana Cd. No:12-14B, 34015 Zeytinburnu/İstanbul |
| Telefon | (0212) 414 29 50 |
| Çalışma saatleri | (boş) |
| Koordinat | 41.0044426, 28.9043199 |
| Açıklama | (boş) |
| Profil görüntülenmesi | 5 |

**Tespitler:** Konum alanlarında otomatik tespit yok.

**Önerilen değişiklikler (önizleme):**

| Alan | Mevcut | Önerilen | Gerekçe | Doğrulama |
| --- | --- | --- | --- | --- |
| description | (boş) | Garanti BBVA Seyitnizam Şubesi, İstanbul Zeytinburnu'nun Seyitnizam Mahallesi'nde bir banka olarak hizmet veriyor. | Yalnız mevcut ad, kategori, il/ilçe, mahalle ve doğrulanmış hizmetlerden üretildi; saat/telefon/uydurma bilgi yok. | önizleme |

**Durum:** önizleme_hazır

