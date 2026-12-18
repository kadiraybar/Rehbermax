/// <reference types="vitest/config" />
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { seoPath, serializeJsonLd } from "./src/lib/seo";
import { CANONICAL_SITE_URL, brandFromSiteUrl } from "./src/brand/brand";
import { fetchSeoData, buildSitemapPages, renderSitemapXml, indexablePages } from "./src/lib/seoFetch";
import type { PageSeo } from "./src/lib/seoBuild";

/** HTML metin/özellik kaçışı — JSON-LD serializeJsonLd ile ayrıdır (çift kaçış olmasın). */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Şablonun <head> bölümüne sayfa SEO etiketlerini enjekte eder; body'ye dokunmaz
 * (prerender — #root boş kalır, React mount'u aynen sürer).
 *
 * useSEO ile birebir aynı etiket seti üretilir ki React mount sırasında imzalı
 * düğümleri silip aynı değerleri yeniden yazsın (çift etiket oluşmasın):
 *  - `<title>` ve `meta name="description"` YERİNDE güncellenir ve `data-seo`
 *    TAŞIMAZ: useSEO bunları silmez (document.title / setAttribute ile günceller).
 *    data-seo taşısalar mount'ta silinir, description bir daha geri gelmezdi.
 *  - Canonical, OG, Twitter, JSON-LD `data-seo="1"` taşır (useSEO de böyle üretir).
 *  - noindex sayfada canonical/og:url basılmaz (useSEO kuralı ile aynı).
 *  - Zamana bağlı açık/kapalı cümlesi seoBuild tarafından zaten üretilmez.
 */
function injectSeoHead(template: string, seo: PageSeo, siteUrl: string): string {
  let html = template;
  // Marka adı da SEO verisiyle aynı kaynaktan: host'u Rehbermax olan bir
  // build'de og:site_name de Rehbermax yazılır.
  const brand = brandFromSiteUrl(siteUrl);

  html = html.replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(seo.title)}</title>`);

  const description = seo.description;
  if (description) {
    html = html.replace(
      /<meta\s+name="description"\s+content="[^"]*"\s*\/>/,
      `<meta name="description" content="${escapeHtml(description)}" />`,
    );
  }

  // seoPath idempotent: seoBuild zaten normalize etti; buradaki tek nokta,
  // gelecekteki yeni üreticilerin de standarda uymasını garantiler (Faz 4E-2).
  const canonical =
    seo.canonicalPath && !seo.noindex ? `${siteUrl}${seoPath(seo.canonicalPath)}` : null;
  const tags: string[] = [];
  if (canonical) {
    tags.push(`<link rel="canonical" href="${escapeHtml(canonical)}" data-seo="1" />`);
  }
  // Sosyal paylaşım: firma sayfalarında og:title "Ad – İlçe", og:description
  // kısa açıklama olur (seoBuild üretir). WhatsApp crawler'ı JS çalıştırmadığı
  // için bu etiketler prerender edilen statik <head>'e yazılmak ZORUNDADIR.
  const socialTitle = seo.ogTitle ?? seo.title;
  const socialDescription = seo.ogDescription ?? description;
  tags.push(`<meta property="og:title" content="${escapeHtml(socialTitle)}" data-seo="1" />`);
  if (socialDescription) {
    tags.push(
      `<meta property="og:description" content="${escapeHtml(socialDescription)}" data-seo="1" />`,
    );
  }
  tags.push(`<meta property="og:type" content="website" data-seo="1" />`);
  if (canonical) {
    tags.push(`<meta property="og:url" content="${escapeHtml(canonical)}" data-seo="1" />`);
  }
  tags.push(`<meta property="og:site_name" content="${escapeHtml(brand.name)}" data-seo="1" />`);
  tags.push(`<meta property="og:locale" content="tr_TR" data-seo="1" />`);
  if (seo.ogImage) {
    const image = seo.ogImage;
    tags.push(`<meta property="og:image" content="${escapeHtml(image.url)}" data-seo="1" />`);
    if (image.type) {
      tags.push(`<meta property="og:image:type" content="${escapeHtml(image.type)}" data-seo="1" />`);
    }
    tags.push(`<meta property="og:image:width" content="${image.width}" data-seo="1" />`);
    tags.push(`<meta property="og:image:height" content="${image.height}" data-seo="1" />`);
    tags.push(`<meta property="og:image:alt" content="${escapeHtml(image.alt)}" data-seo="1" />`);
  }
  tags.push(
    `<meta name="twitter:card" content="${seo.ogImage ? "summary_large_image" : "summary"}" data-seo="1" />`,
  );
  tags.push(`<meta name="twitter:title" content="${escapeHtml(socialTitle)}" data-seo="1" />`);
  if (socialDescription) {
    tags.push(
      `<meta name="twitter:description" content="${escapeHtml(socialDescription)}" data-seo="1" />`,
    );
  }
  if (seo.noindex) {
    tags.push(`<meta name="robots" content="noindex,follow" data-seo="1" />`);
  }
  for (const node of seo.jsonLd) {
    tags.push(`<script type="application/ld+json" data-seo="1">${serializeJsonLd(node)}</script>`);
  }

  return html.replace("</head>", `${tags.join("\n    ")}\n  </head>`);
}

/**
 * Sayfa gövdesine statik SEO bloğunu (`seoBuild.bodyHtml`) yazar — JS
 * çalıştırmayan okuyucu ilk HTML'de H1, metin ve firma bağlantılarını görür.
 *
 * Konum: `#root`'un hemen ARDINDA (React mount'u değişmez, `#root` boş kalır).
 * Görünürlük: `html[data-js]` işareti <head>`te, body boyanmadan ÖNCE yazılır —
 * JS çalışan kullanıcı bloğu hiç görmez (yanıp sönme/CLS olmaz); JS çalışmazsa
 * blok sayfanın kendisi olur (düz metin + site-içi bağlantılar).
 */
function injectSeoBody(template: string, seo: PageSeo): string {
  if (!seo.bodyHtml) return template;
  const headTags = [
    "<style>" +
      "html[data-js] #seo-static{display:none}" +
      "#seo-static{max-width:720px;margin:0 auto;padding:24px 16px;font:16px/1.55 system-ui,sans-serif;color:#1f2328}" +
      "#seo-static h1{font-size:1.4rem;margin:0 0 8px}" +
      "#seo-static p{margin:0 0 8px}" +
      "#seo-static ul{padding-left:20px;margin:0}" +
      "#seo-static li{margin:4px 0}" +
      "#seo-static a{color:#0b57d0}" +
      "#seo-static nav.seo-pages{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:12px;font-size:14px}" +
      "</style>",
    '<script>document.documentElement.setAttribute("data-js","1")</script>',
  ].join("");
  return template
    .replace("</head>", `${headTags}\n  </head>`)
    .replace('<div id="root"></div>', `<div id="root"></div>${seo.bodyHtml}`);
}

/**
 * Üretilen her HTML'i yazar ÖNCESİNDE doğrular — yanlış içerik üretirse build
 * durur (çift title/description/canonical/JSON-LD, bozulmuş #root, imzasız etiket).
 */
function assertSeoHtml(html: string, route: string, seo: PageSeo): void {
  const count = (re: RegExp) => (html.match(re) ?? []).length;
  const fail = (msg: string): never => {
    throw new Error(`[prerender] ${route}: ${msg}`);
  };

  if (count(/<title/g) !== 1) fail("tek <title> bekleniyordu");
  if (count(/name="description"/g) !== 1) fail("tek meta description bekleniyordu");
  const wantCanonical = seo.canonicalPath && !seo.noindex ? 1 : 0;
  if (count(/rel="canonical"/g) !== wantCanonical) fail("canonical sayısı tutmuyor");
  // Faz 1 invariant: robots meta'sı yalnız noindex sayfada ve tam 1 kez var;
  // içerik "noindex,follow" (site erişilebilirliği korunur).
  const wantRobots = seo.noindex ? 1 : 0;
  const robots = html.match(/<meta name="robots" content="([^"]*)"/g) ?? [];
  if (robots.length !== wantRobots) fail("robots meta sayısı tutmuyor (Faz 1)");
  if (wantRobots === 1 && !robots[0].includes('content="noindex,follow"')) {
    fail('robots içeriği "noindex,follow" olmalı (Faz 1)');
  }
  // Faz 4E-2 invariant: kök hariç canonical URL '/' ile biter — bir üretici
  // seoPath'i atlarsa build burada durur, standartsız URL yayına girmez.
  if (wantCanonical === 1) {
    const href = html.match(/<link rel="canonical" href="([^"]*)"/)?.[1];
    if (!href || !href.endsWith("/")) fail("canonical kök hariç '/' ile bitmeli (Faz 4E-2)");
  }
  // Faz C invariant: og:image varsa TEK ve mutlak HTTPS olmalı; boyut/alt metin
  // zorunlu, twitter kartı büyük görsel olmalı. Yoksa hiç yazılmamalı.
  const ogImages = html.match(/property="og:image" content="([^"]*)"/g) ?? [];
  if (seo.ogImage) {
    if (ogImages.length !== 1) fail("tek og:image bekleniyordu");
    if (!ogImages[0].includes('content="https://')) fail("og:image mutlak HTTPS olmalı");
    if (count(/property="og:image:width"/g) !== 1) fail("og:image:width eksik/çift");
    if (count(/property="og:image:height"/g) !== 1) fail("og:image:height eksik/çift");
    if (count(/property="og:image:alt"/g) !== 1) fail("og:image:alt eksik/çift");
    if (!html.includes('name="twitter:card" content="summary_large_image"')) {
      fail('twitter:card "summary_large_image" olmalı');
    }
  } else if (ogImages.length) {
    fail("ogImage yokken og:image etiketi yazılmamalı");
  }
  if (count(/application\/ld\+json/g) !== seo.jsonLd.length) fail("JSON-LD sayısı tutmuyor");
  if (!html.includes('<div id="root"></div>')) fail("#root boş kalmalı");

  // Statik gövde invariantı: bodyHtml varsa blok + tek H1 + gizleme kuralı
  // yerinde olmalı; yoksa blok hiç yazılmamalı (iki katman asla ayrışmaz).
  if (seo.bodyHtml) {
    if (!html.includes('id="seo-static"')) fail("statik gövde bloğu yok");
    if (count(/<h1[\s>]/g) !== 1) fail("statik gövdede tek H1 bekleniyordu");
    if (!html.includes("html[data-js] #seo-static")) fail("statik blok gizleme kuralı yok");
    if (!html.includes('<script>document.documentElement.setAttribute("data-js","1")</script>')) {
      fail("data-js işareti başlıkta yok");
    }
  } else if (html.includes('id="seo-static"')) {
    fail("bodyHtml yokken seo-static yazılmamalı");
  }

  // Yönetilen tüm etiketler (canonical/OG/Twitter/JSON-LD) data-seo imzalı olmalı.
  const managed =
    html
      .match(/<(?:meta|link|script)[^>]+>/g)
      ?.filter((t) => /rel="canonical"|property="og:|name="twitter:|application\/ld\+json/.test(t)) ?? [];
  if (managed.length === 0 || managed.some((t) => !t.includes('data-seo="1"'))) {
    fail("yönetilen etikette data-seo imzası yok");
  }
}

/**
 * Build-time sitemap + prerender (head + statik gövde) üreticisi.
 * Kurallar:
 *  - Üretim domaini TEK kaynaktan gelir: `CANONICAL_SITE_URL` (src/brand/brand.ts).
 *    Eski bir `SITE_URL` ortam değişkeni canonical/sitemap'i yanlış domaine
 *    çekemez; farklıysa build yalnız uyarır.
 *  - robots.txt genel kuralları `public/robots.txt`'ten gelir; `Sitemap:`
 *    satırı build sırasında bu dosyaya kanonik adresten yazılır (domain
 *    değişince elle düzenleme gerekmez).
 *  - Veri kaynağı build sırasında Supabase anon SELECT (Faz 4E-1); yalnız
 *    `published=true` firmalar okunur. Seed'e fallback YOK — erişim hatası
 *    build'i durdurur (bkz. src/lib/seoFetch.ts).
 *  - Prerender { route, seo } listesinin TAMAMINA dosya üretir — noindex
 *    (boş kategori) sayfalar sitemap dışıdır ama dosyaları üretilir (Faz 1,
 *    site içinden erişilebilirlik korunur); mutlak URL'ler siteUrl açık
 *    parametresinden gelir (location shim'i kullanılmaz — seoBuild siteUrl'i
 *    zaten açık alır).
 *  - Yalnızca build'de çalışır (`apply: "build"`).
 */
function sitemapPlugin(): Plugin {
  let outDir = "dist";
  let envDir = ".";
  let mode = "production";
  return {
    name: "firma-rehberi:sitemap",
    apply: "build",
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
      envDir = config.envDir;
      mode = config.mode;
    },
    async closeBundle() {
      // TEK KAYNAK: kanonik adres kodda sabittir (CANONICAL_SITE_URL).
      // Ortam değişkeni yalnız uyarı için okunur; eski/yeni farkı build'i
      // durdurmaz ama sessizce yanlış domainde yayına da izin vermez.
      const fileEnv = loadEnv(mode, envDir, "SITE_");
      const envSiteUrl = (process.env.SITE_URL ?? fileEnv.SITE_URL ?? "").trim().replace(/\/$/, "");
      const siteUrl = CANONICAL_SITE_URL;
      if (envSiteUrl && envSiteUrl !== siteUrl) {
        console.warn(
          `[seo] SITE_URL (${envSiteUrl}) yok sayıldı — kanonik adres ${siteUrl} (src/brand/brand.ts).`,
        );
      }

      // Supabase erişimi (Faz 4E-1): anon anahtar yalnız SELECT için kullanılır.
      // Aynı öncelik kuralı (shell > .env). Anahtar yoksa seed'e DÜŞÜLMEZ —
      // build bilerek durur (yanlış/eksik içerik sessizce yayınlanmasın).
      const supaEnv = loadEnv(mode, envDir, "VITE_SUPABASE_");
      const supabaseUrl = (process.env.VITE_SUPABASE_URL ?? supaEnv.VITE_SUPABASE_URL ?? "")
        .trim()
        .replace(/\/$/, "");
      const anonKey = (process.env.VITE_SUPABASE_ANON_KEY ?? supaEnv.VITE_SUPABASE_ANON_KEY ?? "").trim();
      if (!supabaseUrl || !anonKey) {
        throw new Error(
          "[seo] VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY tanımlı değil — seed fallback yok (Faz 4E-1), build durduruldu.",
        );
      }

      // Tek SELECT katmanı: published firmalar + kategoriler + şehirler + ilçeler.
      const data = await fetchSeoData({ baseUrl: supabaseUrl, anonKey });

      // TEK KAYNAK: her URL bir { route, seo } kaydıdır. Sitemap XML'i bu
      // listeden indexablePages() (noindex olmayanlar) ile, prerender dosyaları
      // ise TAM listeden üretilir — noindex kategoriler sitemap dışı ama
      // dosyaları vardır (erişilebilir, Faz 1). Sitemap dışı bir dosya
      // üretilemez, sitemap'teki URL'e dosya eksik kalamaz.
      // lastmod yalnız gerçek değişim sinyalinden (firma updatedAt'i) üretilir;
      // verisi olmayan sayfada lastmod hiç yazılmaz (bkz. seoFetch.dayOf).
      const pages = buildSitemapPages(siteUrl, data);
      const xml = renderSitemapXml(siteUrl, pages);

      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, "sitemap.xml"), xml, "utf8");
      // Sitemap = indexable subset (Faz 1); prerender tüm listeyi üretir.
      console.log(`[sitemap] ${indexablePages(pages).length} URL ile dist/sitemap.xml üretildi (${siteUrl})`);

      // robots.txt: genel kurallar public/robots.txt'ten kopyalanır, `Sitemap:`
      // satırı tek kaynaktan (siteUrl) burada yazılır. Eski bir satır varsa
      // temizlenir — domain değişikliğinde elle düzenleme gerekmez.
      const robotsFile = join(outDir, "robots.txt");
      let robots: string;
      try {
        robots = readFileSync(robotsFile, "utf8");
      } catch {
        throw new Error("[robots] public/robots.txt dist'e kopyalanmadı — robots kuralları eksik yayına giremez.");
      }
      robots = robots
        .replace(/^[ \t]*Sitemap:.*$(\r?\n)?/gim, "")
        .replace(/\s+$/, "");
      writeFileSync(robotsFile, `${robots}\n\nSitemap: ${siteUrl}/sitemap.xml\n`, "utf8");
      console.log(`[robots] Sitemap satırı ${siteUrl}/sitemap.xml olarak yazıldı`);

      // Prerender: şablonun <head>'ine SEO etiketleri, gövdesine statik
      // içerik bloğu enjekte edilir; #root'a dokunulmaz. Kök "/" için hedef ana dist/index.html'in
      // kendisidir (başka bir dosya sitemap dışı URL olurdu) — şablon bir kez,
      // döngü baştan okunur.
      /*
       * Şablon HAZIRLIĞI (26 binden fazla sayfaya aynen kopyalanır):
       *  - HTML yorumları silinir. Yorumlar tarayıcıya yarar sağlamaz ve her
       *    sayfada tekrarlandığı için dist'i gereksiz büyütür (yayın yüklemesi
       *    yavaşlar).
       *  - Supabase kökenine preconnect/dns-prefetch eklenir: uygulama açılışta
       *    bu kökene 5 paralel istek atar; bağlantı (DNS+TLS) önceden kurulunca
       *    ilk veri daha erken gelir.
       */
      const dbOrigin = new URL(supabaseUrl).origin;
      const template = readFileSync(join(outDir, "index.html"), "utf8")
        .replace(/<!--[\s\S]*?-->/g, "")
        .replace(
          "<head>",
          `<head>\n    <link rel="preconnect" href="${dbOrigin}" crossorigin />\n    <link rel="dns-prefetch" href="${dbOrigin}" />`,
        );
      let rendered = 0;
      for (const { route, seo } of pages) {
        const html = injectSeoBody(injectSeoHead(template, seo, siteUrl), seo);
        assertSeoHtml(html, route, seo); // yanlış içerik → build durur
        const file =
          route === "/"
            ? join(outDir, "index.html")
            : join(outDir, route.slice(1), "index.html");
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, html, "utf8");
        rendered++;
      }
      console.log(
        `[prerender] ${rendered} sayfa yazıldı (head + statik gövde; #root boş korundu)`,
      );
    },
  };
}

export default defineConfig({
  plugins: [react(), sitemapPlugin()],
  build: {
    rollupOptions: {
      output: {
        /*
         * Chunk bölme (performans):
         *  - lucide-react ikonları TEK ortak chunk'ta toplanıyordu (380 KB ham /
         *    105 KB gzip) ve her sayfa bu dosyayı indiriyordu. Artık her ikon
         *    kendi chunk'ında: sayfa yalnız kullandığı ikonları indirir.
         *  - React/Router/Supabase ayrı "vendor" chunk'ında: uygulama kodu
         *    değişince bu dosyalar tarayıcı önbelleğinde kalır.
         */
        manualChunks(id: string) {
          if (!id.includes("node_modules")) return;
          const icon = id.match(/lucide-react[\\/]dist[\\/]esm[\\/]([^\\/]+)\.mjs$/);
          if (icon) return `lucide/${icon[1]}`;
          if (/[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) return "vendor-react";
          if (/[\\/]node_modules[\\/]react-router/.test(id)) return "vendor-router";
          if (/[\\/]node_modules[\\/]@supabase[\\/]/.test(id)) return "vendor-supabase";
          return;
        },
      },
    },
  },
  server: {
    proxy: {
      // Yerel geliştirme: Python koleksiyon servisi (services/collector/main.py)
      // doğrudan hedeflenir — proxy anahtar eklemez; anahtarsız serviste yalnız
      // 127.0.0.1 istekleri kabul edilir (servisin varsayılan geliştirme kuralı).
      "/api/collector": {
        target: "http://127.0.0.1:8787",
        changeOrigin: false,
        rewrite: (p) => p.replace(/^\/api\/collector/, ""),
        // Koleksiyon servisi KAPALIYKEN karanlık "HTTP 502" yerine anlaşılır
        // yanıt: 503 + Türkçe mesaj — tarayıcıyı bilgilendirir (CollectorConfigError
        // bu JSON.message'ı kullanıcıya gösterir; bkz. src/lib/collector.ts).
        configure: (proxy) => {
          proxy.on("error", (_err, _req, res) => {
            const r = res as import("node:http").ServerResponse | undefined;
            if (r && typeof r.writeHead === "function" && !r.headersSent) {
              r.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
              r.end(
                JSON.stringify({
                  message:
                    "Koleksiyon servisine ulaşılamadı (127.0.0.1:8787 kapalı). Yerel geliştirme: 'python3 services/collector/main.py' komutunu çalıştırın.",
                }),
              );
            }
          });
        },
      },
      // Yerel geliştirme: Türkiye geneli toplu tarama servisi (services/bulk-scan/main.py).
      // Mevcut google-scraper servisinden bağımsızdır (kendi kuyruğu, kendi portu).
      "/api/bulk-scan": {
        target: "http://127.0.0.1:8789",
        changeOrigin: false,
        rewrite: (p) => p.replace(/^\/api\/bulk-scan/, ""),
        configure: (proxy) => {
          proxy.on("error", (_err, _req, res) => {
            const r = res as import("node:http").ServerResponse | undefined;
            if (r && typeof r.writeHead === "function" && !r.headersSent) {
              r.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
              r.end(
                JSON.stringify({
                  message:
                    "Toplu tarama servisine ulaşılamadı (127.0.0.1:8789 kapalı). Yerel geliştirme: 'services/google-scraper/.venv/bin/python services/bulk-scan/main.py' komutunu çalıştırın.",
                }),
              );
            }
          });
        },
      },
      // Yerel geliştirme: Google Maps scraper servisi (services/google-scraper/server.py).
      "/api/google-scraper": {
        target: "http://127.0.0.1:8788",
        changeOrigin: false,
        rewrite: (p) => p.replace(/^\/api\/google-scraper/, ""),
        configure: (proxy) => {
          proxy.on("error", (_err, _req, res) => {
            const r = res as import("node:http").ServerResponse | undefined;
            if (r && typeof r.writeHead === "function" && !r.headersSent) {
              r.writeHead(503, { "Content-Type": "application/json; charset=utf-8" });
              r.end(
                JSON.stringify({
                  message:
                    "Scraper servisine ulaşılamadı (127.0.0.1:8788 kapalı). Yerel geliştirme: 'services/google-scraper/.venv/bin/python services/google-scraper/server.py' komutunu çalıştırın.",
                }),
              );
            }
          });
        },
      },
    },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
