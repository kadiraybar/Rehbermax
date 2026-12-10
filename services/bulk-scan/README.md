# Türkiye Geneli Toplu Tarama Servisi

Mevcut Scraper panelinden **bağımsız** ikinci tarama modülü. Türkiye'nin 81 ili,
ilçeleri ve seçilen kategoriler için kalıcı bir görev kuyruğu oluşturur; tarama
arka planda sürer, sekme kapansa da devam eder, servis yeniden başladığında
kaldığı yerden sürer.

- Panel: `/yonetim/toplu-tarama`
- Servis: `127.0.0.1:8789` (mevcut scraper servisi `8788`)
- Kuyruk: `data/bulk_scan.sqlite3` (git'e girmez)
- Tarama motoru: `services/google-scraper` alt süreci (yeniden yazılmadı)

## Çalıştırma

```bash
# .env içinde SUPABASE_URL ve SUPABASE_SERVICE_ROLE_KEY bulunmalı
# (servis proje kökündeki .env dosyasını otomatik okur; ortam değişkeni önceliklidir)
services/google-scraper/.venv/bin/python services/bulk-scan/main.py
```

Servis anahtarı yalnız bu süreçte kullanılır; tarayıcıya gitmez. Anahtar yoksa
servis **kuru** çalışır: tarama yapılır, adaylar raporlanır, Supabase'e yazmaz.

Ortam değişkenleri:

| Değişken | Varsayılan | Açıklama |
| --- | --- | --- |
| `BULK_SCAN_PORT` | `8789` | HTTP portu (yalnız 127.0.0.1) |
| `BULK_SCAN_DATA` | `services/bulk-scan/data` | Kuyruk + görev dosyaları |
| `BULK_SCAN_DB` | `<data>/bulk_scan.sqlite3` | Kuyruk veritabanı |
| `BULK_SCAN_DRY_RUN` | kapalı | `1` ise Supabase yazımı kapanır |
| `SUPABASE_URL` / `VITE_SUPABASE_URL` | — | Proje adresi |
| `SUPABASE_SERVICE_ROLE_KEY` | — | Sunucu tarafı yazma anahtarı |

## Davranış

- Görevler `şehir × ilçe × kategori`. Aynı görev eşzamanlı iki kez alınamaz.
- Eşzamanlılık varsayılan 1, en fazla 2 (panelden seçilir).
- Başarısız görev en fazla 2 kez otomatik denenir; kalıcı hatada `failed`
  olur, diğer görevler devam eder. Panelden "tekrar dene" ile kuyruğa döner.
- Duraklatma çalışan alt süreci sonlandırır; görev `pending`e döner ve scraper
  checkpoint'inden devam eder. Sonuç CSV'si her durumda checkpoint'ten
  yeniden üretilir (`export`), böylece veri kaybolmaz.
- Firmalar Supabase'e **taslak** (`published=false`) eklenir; kaynak işareti
  `socials.source = "google-maps-scraper"`. Yayına alma panelden, mevcut
  `set_company_published` yoluyla (admin oturumu) yapılır.
- Mükerrer kontrolü üç katmanlı: kalıcı `seen` anahtarları, Supabase firma
  indeksi (Place ID / telefon / ad+ilçe) ve slug çakışması.
- Koordinat yalnız kaynakta varsa yazılır; yoksa `NULL` kalır.
- E-posta zenginleştirmesi kapalıdır: her firmanın web sitesini ayrıca çekmek
  görevleri dakikalarca kilitliyordu; rehber kaydı için e-posta zorunlu değil.

## Test

```bash
services/google-scraper/.venv/bin/python -m unittest discover -s services/bulk-scan/tests -v
```

Testler ağ kullanmaz: sahte tarayıcı alt süreci gerçek kuyruk + yürütücü +
mükerrer kontrolü + koordinat yolunu uçtan uca çalıştırır.
