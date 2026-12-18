# Rehbermax Veri Kalitesi ve Organik Arama Denetimi

Rapor zamanı: 19 Aralık 2026 00:15
Veri kaynağı: canlı Supabase (salt okunur REST)

> Bu rapor salt okunur bir denetimdir. Üretim veritabanına hiçbir kayıt yazılmadı, güncellenmedi veya silinmedi. Tüm öneriler önizleme ve manuel doğrulama içindir.

## 1. Genel Bakış

| Ölçüm | Değer |
| --- | --- |
| Toplam firma | 24.621 |
| Yayında firma | 24.616 |
| Kategori | 131 |
| Şehir | 81 |
| Profil görüntülenme sayacı olan firma | 23.565 |
| Konum/ilçe/koordinat sorunu olan benzersiz firma | 2.860 |
| Tekrar adayı kayıt çifti | 2 |
| Farklı şube grubu (aynı isim, farklı adres) | 58 |
| Kategori uyumsuzluğu şüphesi | 1.297 |
| Manuel doğrulama listesi satırı | 4.541 |

## 2. Eksik Alanlar

| Alan | Boş kayıt | Oran |
| --- | --- | --- |
| Telefon | 0 | 0.0% |
| Adres | 39 | 0.2% |
| Kategori | 0 | 0.0% |
| Açıklama | 24.520 | 99.6% |
| Koordinat | 147 | 0.6% |

Telefon ve kategoride boş kayıt yok. En büyük eksik açıklama alanıdır; bu nedenle açıklama önerileri yalnız güvenilir mevcut verilerle ve öncelikli kayıtlarda üretildi. Tam liste: `eksik-alanlar.csv`.

## 3. Konum, İlçe, Adres ve Koordinat Tutarlılığı

| Sorun türü | Kayıt |
| --- | --- |
| adres_ilcesi_uyusmuyor | 1.591 |
| adres_ilcesi_resmi_listede_yok | 885 |
| koordinat_il_disi | 213 |
| koordinat_ilce_disi | 181 |
| koordinat_eksik | 147 |
| adres_ili_uyusmuyor | 120 |
| adres_eksik | 39 |

Benzersiz etkilenen firma: **2.860**. En belirgin örnek Halkbank Ankara Ovacık Şubesi: kayıtlı ilçe **Akyurt**, adres sonu **Keçiören/Ankara** ve koordinat Keçiören/Ovacık ile uyumlu. Aynı adres sonu ile kayıtlı ilçe arasındaki uyuşmazlık tüm veride yaygındır; bir kısmı başka ilçe/il adının veya mahalle adının ilçe alanına yazılmasından (ör. Dikmen, Ayrancı) kaynaklanıyor. Tam liste: `konum-sorunlari.csv`. Aynı koordinatı paylaşan farklı adresler bilgi amaçlı `koordinat-tekrarlari.csv` içinde; bu tek başına hata sayılmadı.

## 4. Tekrarlı Kayıtlar ve Şube Ayrımı

| Bulgu | Sayı |
| --- | --- |
| Aynı isim + benzer adres / telefon adayı çifti | 2 |
| Aynı isim + farklı adres/telefon (farklı şube olabilir) | 58 |
| Aynı adres + benzer isim (isim varyantı olabilir) adayı | 46 |

Aynı isim + benzer adres kuralı uygulandı. Aynı isimli farklı şubeler (ör. Halkbank'ın farklı ilçelerdeki şubeleri, PTT'nin ilçe müdürlükleri) adres ve telefon farklı olduğu için **birleştirilmedi**; bunlar `farkli-sube-gruplari.csv` dosyasında ayrıca listelendi. Aynı binayı paylaşan farklı kurumlar (ör. aynı iş hanındaki farklı bankalar) tekrar sayılmadı. Tekrar adayları yalnız manuel doğrulama listesindedir.

## 5. Benzer Kategoriler ve URL Koruması

| Kategori | Kayıt | Hedef kategori | Hedef kayıt | Aynı kayıt | Aynı adres | Aynı telefon |
| --- | --- | --- | --- | --- | --- | --- |
| Kamu kurumları (kamu-kurumlari-2) | 0 | Kamu kurumları (kamu-kurumlari) | 13.043 | 0 | 0 | 0 |
| Belediyeler (belediyeler-2) | 0 | Belediyeler (belediyeler) | 937 | 0 | 0 | 0 |
| Bankalar ve Banka Şubeleri (bankalar-ve-banka-subeleri-3) | 874 | Bankalar ve banka şubeleri (bankalar-ve-banka-subeleri) | 7.807 | 0 | 21 | 0 |
| Bankalar ve banka şubeleri (bankalar-ve-banka-subeleri-2) | 0 | Bankalar ve banka şubeleri (bankalar-ve-banka-subeleri) | 7.807 | 0 | 0 | 0 |

**Anlamsal kategori örtüşmesi:**

| Bulgu | Kaynak kategori | Eşleşen kayıt | Hedef kategori | Öneri |
| --- | --- | --- | --- | --- |
| belediye_adli_kayitlar_kamu_kategorisinde | Kamu kurumları (kamu-kurumlari) (toplam 13043) | 1025 | Belediyeler (belediyeler) (toplam 937) | Belediye adlı kayıtlar Belediyeler kategorisine taşınabilir; Kamu kurumlarındaki diğer kayıtlar kalır. Toplu taşıma öncesi örneklem doğrulanmalı. |
| banka_adli_kayitlar_diger_kategorilerde | Kamu kurumları (110); Belediyeler (3) (toplam 113) | 113 | Bankalar ve banka şubeleri (bankalar-ve-banka-subeleri) (toplam 7807) | Banka markası taşıyan kayıtlar önce manuel doğrulanmalı; banka şubesi ise Bankalar kategorisine taşınabilir. |

Banka kategorileri: **Bankalar ve Banka Şubeleri (874), Bankalar ve banka şubeleri (0), Bankalar ve banka şubeleri (7807)**. Kayıtların kimlik, adres ve telefon kesişimi yok (aynı kayıt 0). Bu nedenle kategori birleştirmesi kayıt kaybı olmadan yapılabilir; ancak önce önizleme ve onay gerekir. Hedef slug `bankalar-ve-banka-subeleri` korunur; görünen ad "Bankalar ve Banka Şubeleri" olarak tekilleştirilebilir. Banka kategorisi dışında kalan "Enerya Aydın Kuşadası Müşteri Hizmetleri Ofisi" gibi kayıtlar için kategori ayrıca manuel doğrulanmalı.

**Öneri:**

- Kayıtları hedef kategoriye taşı (`category_id` güncellemesi). Firma slug/URL'leri değişmez; firma sayfası URL'leri korunur.
- Eski kategori URL'lerini silmeden önce 301 yönlendirme ekle: ör. `/kategori/bankalar-ve-banka-subeleri-3/` → `/kategori/bankalar-ve-banka-subeleri/`. Aynı kural boş `-2` kategorisi için de geçerli.
- Sitemap ve kategori listelerinde yalnız hedef slug'ı tut; eski slug'ları yönlendirme tablosunda sakla. Yönlendirmeler canlıda doğrulandıktan sonra boş kategori kaydı kaldırılabilir.
- Kategori adı değişikliği arama metnini tetikler (0031 trigger); birleştirme sonrası `search_text` güncellemesi ve sitemap yenilemesi yapılmalı.

## 6. Açıklama Üretimi

Boş açıklama: **24.520** (%99.6). Açıklama motoru yalnız mevcut ad, kategori, il/ilçe, adresteki mahalle ve doğrulanmış hizmet etiketlerini kullanır; çalışma saati, telefon veya uydurma hizmet/konum bilgisi eklemez. Mahalle veya hizmet bilgisi olmayan kayıtlarda genel cümle üretilmedi; bu kayıtlar manuel doğrulamaya ayrıldı.

| Grup | Açıklama önerisi | İlçe düzeltmesi önerisi | Manuel doğrulama |
| --- | --- | --- | --- |
| Yüksek gösterimli 8 sayfa | 6 | 1 | 3 |
| Profil görüntülenmesi en yüksek 50 firma | 30 | 7 | 17 |

Üretilen toplam açıklama önerisi: **36**. Öneriler arası en yüksek benzerlik: **56%**, ortalama benzerlik: **28%**. Tekrarlanan/şablon metinler ayıklandı; düşük özgünlükteki kayıtlar için açıklama üretilmedi.

Örnek öneriler (tam liste `onizleme-degisiklikleri.json` ve `yuksek-gosterim-8.md` içinde):

- **Halkbank Ankara Ovacık Şubesi**: Bir banka olan Halkbank Ankara Ovacık Şubesi, Ankara Keçiören'de Ovacık Mahallesi'nde hizmet veriyor.
- **Öztaş Burdur Şiş-Kebap**: Bir restoran olan Öztaş Burdur Şiş-Kebap, Burdur Merkez'in Konak Mahallesi'nde bulunuyor.
- **Emlak Katılım Sincan Şubesi**: Bir banka olan Emlak Katılım Sincan Şubesi, Ankara Sincan'ın Atatürk Mahallesi'nde bulunuyor.
- **Ziraat Bankası Aslım Caddesi Şubesi**: Ziraat Bankası Aslım Caddesi Şubesi, Konya Karatay'ın Fevziçakmak Mahallesi'nde bir banka olarak hizmet veriyor.
- **Halkbank Yeşilpınar Çarşı İstanbul Şubesi**: Bir banka olan Halkbank Yeşilpınar Çarşı İstanbul Şubesi, İstanbul Eyüpsultan'ın Yeşilpınar Mahallesi'nde bulunuyor.
- **Garanti BBVA Seyitnizam Şubesi**: Garanti BBVA Seyitnizam Şubesi, İstanbul Zeytinburnu'nun Seyitnizam Mahallesi'nde bir banka olarak hizmet veriyor.

## 7. Yüksek Gösterimli 8 Sayfa – Kısa Sonuç

| Sayfa | Mevcut sorun | Öneri | Durum |
| --- | --- | --- | --- |
| Halkbank Ankara Ovacık Şubesi | adres_ilcesi_uyusmuyor | İlçe: Akyurt → Keçiören; Açıklama önerisi | manuel_doğrulama_gerekli |
| Öztaş Burdur Şiş-Kebap | koordinat_eksik | Açıklama önerisi | önizleme_hazır |
| Palandöken Döviz | adres_ilcesi_resmi_listede_yok | Değişiklik yok | manuel_doğrulama_gerekli |
| Enerya Aydın Kuşadası Müşteri Hizmetleri Ofisi | Otomatik konum sorunu yok | Kategori şüphesi: Diğer Profesyonel Hizmetler (manuel doğrula) | manuel_doğrulama_gerekli |
| Emlak Katılım Sincan Şubesi | Otomatik konum sorunu yok | Açıklama önerisi | önizleme_hazır |
| Ziraat Bankası Aslım Caddesi Şubesi | Otomatik konum sorunu yok | Açıklama önerisi | önizleme_hazır |
| Halkbank Yeşilpınar Çarşı İstanbul Şubesi | Otomatik konum sorunu yok | Açıklama önerisi | önizleme_hazır |
| Garanti BBVA Seyitnizam Şubesi | Otomatik konum sorunu yok | Açıklama önerisi | önizleme_hazır |

Ayrıntılı tablo: `yuksek-gosterim-8.md`.

## 8. İlk 50 Firma İyileştirme Taslağı

Seçim: yayındaki firmalar arasında profil görüntülenmesi en yüksek 50 firma (eşitlikte öne çıkanlar ve ada göre sıra). 50 firmanın **40** tanesinde açıklama boş. Taslakta her kayıt için mevcut veri, önerilen değişiklik ve doğrulama durumu vardır. Tam liste: `ilk-50-taslak.csv` ve `ilk-50-taslak.json`.

## 9. Önizleme ve Geri Alma

Önizleme değişiklikleri: **44** alan değişikliği (`onizleme-degisiklikleri.json`). Her değişiklikte mevcut değer, önerilen değer, gerekçe, doğrulama durumu ve geri alma değeri vardır. `geri-alma.sql` tüm bu değişiklikleri eski değerlerine döndüren UPDATE satırlarını içerir; **çalıştırılmadı**. Toplu güncelleme öncesi önce bu dosyadaki kayıtlar manuel doğrulanmalı, sonra tek transaction içinde uygulanmalı ve geri alma planı hazır tutulmalıdır.

## 10. Manuel Doğrulama Listesi

Toplam **4.541** satır: konum/ilçe/koordinat sorunları, tekrar adayları, kategori şüphesi ve güvenli açıklama üretilemeyen öncelikli kayıtlar. Dosya: `manuel-dogrulama.csv`. Öncelik sırası önce yüksek profil görüntülenmesi, sonra firma adıdır.

### Öncelikli manuel kontroller

| Kayıt | Neden | Öneri |
| --- | --- | --- |
| Halkbank Ankara Ovacık Şubesi | adres_ilcesi_uyusmuyor | İlçe önerisi: Keçiören |
| Palandöken Döviz | adres_ilcesi_resmi_listede_yok | Önce doğrulama |
| Enerya Aydın Kuşadası Müşteri Hizmetleri Ofisi | kategori şüphesi: Diğer Profesyonel Hizmetler (manuel doğrula) | Önce doğrulama |

## 11. Sınırlamalar

- Koordinat doğrulaması adres bazlı çözümleme (geocoding) ile değil, il/ilçe medyanı ve adres sonu ile yapıldı. Harita üzerinde görsel kontrol önerilir.
- Açıklama önerileri mevcut içerik motoru v6 ile üretildi; hiçbir yeni hizmet, saat, telefon veya kalite iddiası eklenmedi.
- Tekrar tespiti adres benzerliği ve telefon eşleşmesine dayanır; otomatik birleştirme yapılmadı. Aynı binayı paylaşan farklı kurumlar tekrar sayılmadı.
- Kategori uyumsuzluğu sezgileri yalnız manuel inceleme içindir; kesin hüküm değildir.
- Rapor anlık görüntüdür; veri değiştikçe betik yeniden çalıştırılarak güncellenmelidir.

## 12. Çıktı Dosyaları

- `RAPOR.md` — bu özet rapor
- `konum-sorunlari.csv` — tüm konum/ilçe/adres/koordinat bulguları
- `tekrar-adaylari.csv` — tekrar adayı çiftler
- `farkli-sube-gruplari.csv` — birleştirilmeyen farklı şube grupları
- `kategori-karsilastirma.csv` — benzer kategori karşılaştırması ve URL koruma notları
- `kategori-ortusme.csv` — belediye/banka adlı kayıtların kategori örtüşmesi
- `kategori-uyumsuzluklari.csv` — kategori şüphesi adayları
- `eksik-alanlar.csv` — eksik alan listesi
- `koordinat-tekrarlari.csv` — aynı koordinatı paylaşan farklı adresler (bilgi)
- `yuksek-gosterim-8.md` — 8 yüksek gösterimli sayfanın değerlendirmesi
- `ilk-50-taslak.csv` / `ilk-50-taslak.json` — ilk 50 firma taslağı
- `manuel-dogrulama.csv` — manuel doğrulama listesi
- `onizleme-degisiklikleri.json` — geri alınabilir değişiklik önizlemesi
- `geri-alma.sql` — geri alma UPDATE planı (çalıştırılmadı)

