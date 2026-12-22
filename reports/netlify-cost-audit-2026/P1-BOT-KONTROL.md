# P1 — Seçici Bot Trafiği Kontrolü (yerel uygulama raporu)

**Tarih:** 22 Aralık 2026 · **Durum:** yerelde uygulandı, doğrulandı — **canlıya alınmadı (deploy yok, commit yok; onay bekleniyor)**
**Bağlantı:** `NETLIFY-KOK-NEDEN-ANALIZI.md` (kök neden analizi) · Ölçüm referansı: `24-saat-observability.csv`

---

## 1. Hangi botlar engellendi?

Yalnızca **iki doğrulanmış token** — toplu engel yok:

| Engellenen | Operatör | Amaç | Doğrulama kaynağı | Paneldeki gerçek UA |
|---|---|---|---|---|
| `meta-externalagent` | **Meta** | AI model eğitimi + içerik indexleme | Meta resmi dokümanı: *developers.facebook.com/documentation/sharing/webmasters/web-crawlers* — "training foundation AI models or improving products by indexing content"; robots.txt token'ı `meta-externalagent` | `(Windows NT 10; Win64; x64) Chrome/159 (meta-externalagent/1.1)` — 24 saatte **20.153 istek (%68)** |
| `Reflectionbot` | **Reflection AI** | Model eğitim crawler'ı | Reflection resmi dokümanı: *reflection.ai/legal/reflectionbot* — token `Reflectionbot`, IP listesi `reflection.ai/bot/ips.json`, robots.txt'ye uyar | `(Reflectionbot/1.0) Chrome/159` — 24 saatte **5.100 istek (%17)** |

**Bilinçli olarak engellenmeyenler:** Googlebot, Googlebot-Image, Bingbot, normal tarayıcılar, UA'sız/meşru izleme istekleri (ör. `curl/8.7` — ne çektiği doğrulanamadı, engellenmedi), panel/temsilci rotaları, **Meta'nın diğer botları**: `facebookexternalhit` (FB/IG link preview), `meta-webindexer` (Meta AI arama), `meta-externalfetcher` (kullanıcı tetikli fetch), `meta-externalads`.

## 2. Hangi teknik yöntem kullanıldı?

**Netlify Edge Function + robots.txt ikinci katmanı.**

- `netlify/edge-functions/block-bots.ts` — `path = "/*"` ile tüm isteklerde çalışır. UA'da hedef token varsa **403 short-circuit** (`context.next()` çağrılmaz → origin, statik dosyalar ve serverless function'lara hiç uğramaz); yoksa akış aynen devam eder (redirect'ler, soft-404, `/api/*`, panel rotaları değişmez).
- `netlify.toml` → `[[edge_functions]] function = "block-bots"`, `path = "/*"`.
- `public/robots.txt` → `User-agent: meta-externalagent` ve `User-agent: Reflectionbot` için `Disallow: /` (build ile yayılır; iki operatör de robots.txt'ye uyar — Reflection AI resmen robots.txt yöntemini öneriyor).
- **Neden redirect değil?** Netlify redirect kurallarında User-Agent koşulu **desteklenmiyor** (yalnız cookie/country/role/basic-auth) → UA bazlı kesme için edge function gerekli.
- **Neden edge function?** Tüm planlarda mevcut (Personal dahil, docs: "available for no additional cost on all plans"); compute'a girmez ("Edge functions don't contribute to the compute usage metric. Edge functions are measured through web requests").
- **Bu bir güvenlik önlemi DEĞİLDİR:** UA istemci tarafından sahtelenebilir — bu kural yalnız trafik/maliyet kontrolüdür. Güvenli doğrulama istenirse operatör IP listeleri (ör. `reflection.ai/bot/ips.json` + rDNS) eklenebilir; kapsam dışı bırakıldı.

## 3. Engelleme Netlify kredi tüketimini gerçekten azaltıyor mu? — **KALEM KALEM**

| Kalem | Azalıyor mu? | Kanıt |
|---|---|---|
| **Bandwidth (20 kredi/GB, dönemin %50'si)** | **EVET** | 403 short-circuit içerik göndermez: yerel testte yanıt **9 bayt** (`Forbidden`). Netlify docs: bandwidth = *"Data sent out to the internet"* → gönderilmeyen bayt faturalanmaz. Aynı kanıt Netlify topluluğunda bağımsız olarak da raporlandı: 403 short-circuit ile *"no cache-status header, never reached cache or origin… >99.9% bandwidth reduction"* (answers.netlify.com, 2026-07). Engellenen iki botun ölçülen 24 saatlik bant payı: **~112 MB / 155,6 MB = %72** |
| **Web requests (2 kredi/10.000, dönemin %40'ı)** | **HAYIR — açıkça söyleyelim** | İstek edge'e ulaştı ve sayıldı. Docs: *"Web requests … includes edge functions"* ve *"Edge functions are measured through web requests"*. **403 döndürmek istek kredisini kesmez; bu etkisiz kalemdir, tasarruf gibi sunulmuyor.** |
| **Compute (10 kredi/GB-sa, dönemin %6'sı)** | **EVET (kısmen)** | Bot engellenince sayfa çekemez → JS çalıştıramaz → `/api/track-engagement` çağıramaz. Yerel kanıt: bot UA + POST `/api/track-engagement` → **403 (edge'de kesildi, function hiç çalışmadı)**; normal UA → 400 (function çalıştı). 24 saatte 6.499 çağrının 6.400'ü bot kaynaklıydı; kesin GB-sa payı panelde ölçülmedi (üst sınır dönem compute'ı 24,3 kredi) |
| **Deploy / AI / edge invocation** | İlgisiz | Edge invocation ayrı kredi kalemi değil (web requests kapsamında); **ama invocation limiti plan bazlıdır** — Personal limiti bilinmiyor, canlıya alımda Usage & Billing'den doğrulanmalı (dönem isteği 779.528 → üst sınır aynı mertebede invocation) |

**Tahmini net tasarruf (24 saatlik örneğin dönem projeksiyonu): ≈141 kredi bant + ~20 kredi compute ≈ 160 kredi/dönem; istek kredisi 0.** Rakam projeksiyondur — gerçek kesim ancak canlıda 24 saat ölçümle doğrulanabilir (aşağıdaki §6).

## 4. Googlebot ve Bingbot erişimi korundu mu?

**Evet — yerel Netlify motorunda (`netlify dev`, edge function yüklü) test edildi:**

| İstek | Sonuç |
|---|---|
| Googlebot ana sayfa + firma sayfası | **200 ✓** |
| Googlebot-Image (`/og/…jpg`) | **200 ✓** |
| Bingbot | **200 ✓** |
| facebookexternalhit / meta-webindexer | **200 ✓** |
| Normal Chrome, UA'sız istek, curl/8.7 | **200 ✓** |
| `/yonetim` paneli (normal UA) | **200 ✓** (soft-404/redirect davranışı değişmedi) |
| `meta-externalagent`, `Reflectionbot` | **403 ✓** (9 bayt) |
| `/api/track-engagement` POST — normal UA | **400** (function çalıştı, engellenmedi) |
| `/api/track-engagement` POST — bot UA | **403** (edge'de kesildi, compute'a uğramadı) |

robots.txt yeni blokları mevcut `User-agent: *` bloğuna dokunmadı; `Sitemap:` satırını build yazmaya devam ediyor.

## 5. Hangi testler geçti?

| Doğrulama | Sonuç |
|---|---|
| `npm test` (vitest) | **841/841 geçti** (829 mevcut + 12 yeni `src/lib/botBlock.test.ts`) |
| `npm run build` (`tsc -b && vite build`) | **başarılı** (tsc edge function'ı import zinciriyle tip kontrolünden geçirdi; prerender 14.913, sitemap 14.798) |
| Yeni test kapsamı | Gerçek panel UA'larıyla engelleme; Googlebot/Bingbot/Googlebot-Image/Meta'nın diğer botları/curl/UA'sız/normal tarayıcı korunma; toplu engel olmadığını doğrulayan negatif test |
| `netlify dev` (yerel Netlify motoru, edge function yüklü) | 14 senaryoluk curl matrisi (§4) — **hepsi beklenen durum kodunda** |
| `dist/robots.txt` | Build çıktısında yeni bloklar + `Sitemap:` satırı doğru |

**Sınır beyanı:** Supabase'e dokunulmadı, kayıt silinmedi, DNS/ayar değiştirilmedi, Googlebot engellenmedi, başka bot topluca engellenmedi, P2/P3'e başlanmadı, **commit/push/deploy yapılmadı**.

## 6. Canlıya almak için adımlar (onay bekleniyor)

1. **Onay** (bu rapor) → `git add` yalnızca P1 dosyaları + `commit` + `push`: `netlify/edge-functions/block-bots.ts` (yeni), `netlify.toml`, `public/robots.txt`, `src/lib/botBlock.test.ts` (yeni), bu rapor + `reports/netlify-cost-audit-2026/*`. **Dikkat:** working tree'de önceki görevlerden başka commit'lenmemiş değişiklikler var (ör. `src/lib/seoBuild.ts`, `src/admin/*`) — onlar bu commit'e karıştırılmamalı.
2. Netlify build otomatik çalışır (edge function + robots.txt publish'e girer) — deploy maliyeti **15 kredi**.
3. **Canlı doğrulama (deploy sonrası, ~5 dk):**
   ```bash
   curl -sI -A "meta-externalagent/1.1" https://rehbermax.net/ | head -1   # 403 beklenir
   curl -sI -A "Reflectionbot/1.0" https://rehbermax.net/ | head -1        # 403 beklenir
   curl -sI -A "Googlebot/2.1" https://rehbermax.net/ | head -1            # 200 beklenir
   curl -sI https://rehbermax.net/robots.txt | head -1                     # 200
   curl -s https://rehbermax.net/robots.txt | grep -A1 "meta-externalagent"
   ```
4. **Usage & Billing kontrolü:** Edge Functions invocation limitinin Personal plan değerini doğrula (Usage & Billing → Current services).

### Önce/sonra 24 saat ölçüm planı

| | ÖNCE (baz) | SONRA (24 saat) |
|---|---|---|
| Kaynak | `24-saat-observability.csv` + `gunluk-kredi-kullanimi.csv` (21–22 Ara) | Aynı panel ölçümleri (23 Ara aynı saati) |
| Hedef metrik 1 | UA filtresi `meta-externalagent` = **20.153 istek** | **0 (veya hızla düşüş)** — Observability → User agent filter |
| Hedef metrik 2 | UA filtresi `Reflectionbot` = **5.100 istek** | **0** |
| Hedef metrik 3 | Cache/status: content-type js 75,25 MB; toplam 155,6 MB | Bot asset'leri gelmediği için **bant belirgin düşüş** (hedef: engellenenlerin payı ~%72) |
| Hedef metrik 4 | Günlük `credit_usage_insights`: 21 Ara 132.388 istek / 1,349 GB | **İstek sayısı düşmeyebilir** (edge hâlâ sayıyor — beklenen davranış); **bant (GB) düşmeli**; compute (GB-sa) düşmeli |
| Hedef metrik 5 | Googlebot: 1.617 istek/24s | **korunmuş olmalı** (belirgin düşüş olursa kural kaldırılır) |
| Kıyaslama uyarısı | Faturalanan günlük satır ertesi gün gelir; aynı saat penceresi (UTC+3) kullanılacak | Tek günlük fark mevsimsellikten etkilenebilir — 48–72 saat izlenmeli |

**Beklenen net sonuç:** bant kredisi ~%72 azalır (dönem projeksiyonu ~141 kredi), istek kredisi **değişmez** (kanıtlı sınır), compute bot payı kadar düşer. İstek kredisinde düşüş olursa bu raporla çelişir — o zaman Netlify'ın sayım davranışını yeniden incelemek gerekir.
