/*
 * ORTAK SAF SEO VERİ ÜRETİCİ (Faz 4B-2)
 *
 * Build-time prerender ile React sayfalarının aynı SEO verisini üretmesi için
 * ortak katman. Kurallar:
 *  - location / window / document / React bağımlılığı YOKtur; mutlak URL için
 *    site adresi her zaman açık parametre olarak alınır.
 *  - Zamana bağlı bilgi (firma "şu an açık/kapalı") description'a yazılmaz:
 *    build anında bayatlar; canlı sayfa mount'ta doğru değeri yazar.
 *  - Çağırıcı veriyi sağlar (prerender'da seedDB); seed verisi gerçek
 *    Supabase verisiyle aynı olmak ZORUNDA DEĞİLDİR.
 *
 * Bağlantılar: React sayfaları (Faz 4B-2) ve vite.config.ts closeBundle
 * head-only prerender'i (Faz 4B-3).
 */

import type { Company } from "./types";
import { DEFAULT_BRAND_ID, brandFromSiteUrl, getBrand, type Brand } from "../brand/brand";
import type { OgImage } from "./seo";
import { slugify } from "./slug";
import {
  buildBreadcrumbJsonLd,
  buildHomeJsonLd,
  buildListBreadcrumbJsonLd,
  buildLocalBusinessJsonLd,
  seoPath,
} from "./seo";
import type { ListBreadcrumbPage } from "./seo";

/** Bir sayfanın üretilecek SEO verisi — useSEO/SeoOptions ile aynı alanlar. */
export type PageSeo = {
  title: string;
  description?: string;
  /** og:title — verilmezse `title` kullanılır (firma: "Ad – İlçe"). */
  ogTitle?: string;
  /** og:description — verilmezse `description` kullanılır. */
  ogDescription?: string;
  /** Paylaşım görseli (mutlak HTTPS); yoksa og:image yazılmaz. */
  ogImage?: OgImage;
  canonicalPath?: string;
  noindex?: boolean;
  jsonLd: Array<Record<string, unknown>>;
  /**
   * Sitemap lastmod (YYYY-MM-DD) — yalnız gerçek içerik değişikliğinden
   * türetilir (firma `updatedAt`'i). Yoksa lastmod YAZILMAZ (uydurma tarih
   * yanıltıcı olurdu); yalnız renderSitemapXml kullanır.
   */
  lastmod?: string;
  /**
   * İlk HTML'e gömülecek statik gövde (H1 + metin + site-içi bağlantılar).
   * Yalnız build-time prerender kullanır; `#root`'un DIŞINA`#seo-static` olarak yazılır (React mount'u değişmez). Yoksa gövde enjekte edilmez.
   */
  bodyHtml?: string;
};

/** HTML kaçışı — statik gövde bloğu metinleri için (JSON-LD'den ayrı). */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** siteUrl kökünü normalize eder (sondaki eğik çizgiler çift slash'ı önler). */
function origin(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, "");
}

/**
 * Kategori indeks kuralı (Faz 1): yalnız YAYINDA olan firmalar sayılır.
 * Sitemap üyeliği (seoFetch → seo.noindex) ve sayfa robots meta'sı
 * (FirmsPage → <SEO noindex>) bu TEK kuraldan türetilir; iki katman
 * asla ayrı karar veremez.
 */
export function categoryHasPublishedFirms(
  companies: ReadonlyArray<Pick<Company, "published" | "categoryId">>,
  categoryId: string,
): boolean {
  return companies.some((c) => c.published && c.categoryId === categoryId);
}

/**
 * Faz 2B: Liste sayfası title/description metinleri — build-time (prerender)
 * ve runtime (FirmsPage) AYNI fonksiyonu çağırır; çıktı birebir aynı olmak
 * zorunda. firmCount yalnız YAYINLI firmalardan sayılır (çağıran taraf sağlar).
 */
export function listSeoText(
  page: ListBreadcrumbPage,
  firmCount: number,
  brandName: string = getBrand(DEFAULT_BRAND_ID).name,
): { title: string; description: string } {
  return { title: listTitle(page, brandName), description: listDescription(page, firmCount) };
}

/** Liste sayfası SEO başlığı (Faz 2B) — H1/breadcrumb başlığı `title`'dan FARKLIDIR. */
function listTitle(page: ListBreadcrumbPage, brandName: string): string {
  const brand = ` | ${brandName}`;
  switch (page.kind) {
    case "firmalar":
      // Şehir genişlemesi: başlık tek bir ile sabitlenmez.
      return `Türkiye'deki Tüm Firmalar${brand}`;
    case "kategori":
      return `${page.name} Firmaları${brand}`;
    case "sehir":
      return `${page.name} Firmaları${brand}`;
    case "ilce":
      return `${page.cityName} ${page.districtName} Firmaları${brand}`;
  }
}

/**
 * Liste sayfası H1 metni — FirmsPage'in `<h1>` ürettiği ternary ile BİREBİR
 * aynı kalıp (prerender statik gövdesi ile render edilen H1 çakışmalı).
 * FirmsPage tarafı değişirse bu da değişmeli.
 */
export function listH1(page: ListBreadcrumbPage): string {
  switch (page.kind) {
    case "kategori":
      return `${page.name} — Firmalar`;
    case "ilce":
      return `${page.cityName} / ${page.districtName} Firmaları`;
    case "sehir":
      return `${page.name} Firmaları`;
    case "firmalar":
      return "Tüm Firmalar";
  }
}

/**
 * Faz 2B: Kategori başına özgün açıklama — sayı parametre olarak gelir;
 * oto-tamir (20 firmada 1'siz adres) bilinçli olarak adres iddiası içermez.
 */
const CATEGORY_DESCRIPTIONS: Record<string, (n: number) => string> = {
  "eczaneler": (n) =>
    `${n} eczane: adres, telefon ve çalışma saatleri bilgileriyle size en yakın eczaneyi hemen bulun.`,
  "oto-tamir-ve-servis": (n) =>
    `${n} oto tamir ve servis firması: telefon, çalışma saatleri ve yol tarifi bilgileriyle en yakın servisi seçin.`,
  "fast-food": (n) =>
    `${n} fast food noktası: adres, telefon ve çalışma saatleri bilgileriyle size en yakın şubeyi listeleyin.`,
  "kasaplar": (n) =>
    `${n} kasap: adres, telefon ve çalışma saatleri bilgileriyle size en yakın kasabı listeleyin ve yol tarifi alın.`,
  "emlak-ofisleri": (n) =>
    `${n} emlak ofisi: adres, telefon ve çalışma saatleri bilgileriyle gayrimenkul danışmanlarına hemen ulaşın.`,
  "nakliye-ve-lojistik": (n) =>
    `${n} nakliye ve kurye firması: adres, telefon ve çalışma saatleri bilgileriyle taşıma hizmeti veren firmaları bulun.`,
  "oto-kaporta-ve-boya": (n) =>
    `${n} oto kaporta ve boya firması: adres, telefon ve çalışma saatleri bilgileriyle hemen iletişime geçin.`,
  "manavlar": (n) =>
    `${n} manav: taze meyve ve sebze alışverişi için telefon, adres ve çalışma saatleri bilgileri.`,
  "tur-ve-gezi-organizasyonlari": (n) =>
    `${n} tur ve gezi organizasyonu firması: hac, umre ve gezi turları için telefon, adres ve çalışma saatleri.`,
  "restoranlar": (n) =>
    `${n} restoran: telefon, adres ve çalışma saatleri bilgileriyle konum ve iletişim bilgilerine ulaşın.`,
  "guzellik-merkezleri": (n) =>
    `${n} güzellik merkezi: saç ekimi ve PRP hizmetleri için telefon, adres ve çalışma saatleri bilgileri.`,
};

/**
 * Marka paylaşım görselini mutlak adrese çevirir. `originUrl` build'de kanonik
 * adres, tarayıcıda `location.origin` olur — iki üretim de aynı etiketi yazar.
 */
export function brandOgImage(originUrl: string, brand: Brand): OgImage | undefined {
  const config = brand.ogImage;
  if (!config) return undefined;
  return {
    url: `${origin(originUrl)}${config.path}`,
    width: config.width,
    height: config.height,
    alt: config.alt,
    type: config.type,
  };
}

/** Metni tek satıra indirip `max` karakterde kelime sınırından kısaltır. */
function clipText(value: string, max: number): string {
  const flat = value.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  const head = lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${head.replace(/[.,;:!?]$/, "")}…`;
}

/** Firma konum metni — "İl / İlçe" (il yoksa yalnız ilçe). */
export function firmLocationText(
  company: Pick<Company, "district">,
  cityName?: string,
): string {
  return cityName ? `${cityName} / ${company.district}` : company.district;
}

/**
 * Firma sayfası <title> — GSC'de görülen hedef biçim:
 * `Halkbank Ovacık Şubesi – Keçiören, Ankara | Rehbermax`.
 *
 * Konum yalnız DOĞRULANMIŞ veriden yazılır: ilçe yoksa konum kısmı hiç
 * yoktur (yalnız `Ad | Marka`); il, yalnız ilçe varken eklenir.
 * Build (prerender) ve runtime (FirmDetailPage) aynı fonksiyonu çağırır.
 */
export function firmTitle(
  company: Pick<Company, "name" | "district">,
  cityName?: string,
  brandName: string = getBrand(DEFAULT_BRAND_ID).name,
): string {
  const district = company.district?.trim();
  const city = cityName?.trim();
  const place = district ? (city ? `${district}, ${city}` : district) : "";
  return `${place ? `${company.name} – ${place}` : company.name} | ${brandName}`;
}

/**
 * Firma sayfası meta açıklaması — build (prerender) ve runtime AYNI metni
 * üretmek zorundadır. Zamana bağlı "şu an açık/kapalı" bilgisi BURAYA girmez.
 *
 * Öncelik sırası bilinçlidir (NAP yerel SEO): ad → kategori + konum →
 * TELEFON → adres → firmanın kendi açıklaması. Uzun içerik 160 karakterden
 * sondan kırpılır; bu yüzden en değerli bilgiler BAŞTA durur (telefon/adres
 * asla kırpılmaz, açıklama kayabilir). Eksik alan hiç yazılmaz (virgül artığı olmaz).
 */
export function firmMetaDescription(
  company: Pick<Company, "name" | "phone" | "district" | "address" | "description">,
  categoryName?: string,
  cityName?: string,
): string {
  const location = firmLocationText(company, cityName);
  // Adres zaten noktayla bitiyorsa ikinci nokta eklenmez ("Cad.. " olmasın).
  const address = company.address?.trim().replace(/[.\s]+$/, "");
  const category = categoryName?.trim();
  const place = [category, location].filter(Boolean).join(", ");
  const ownDescription = company.description?.replace(/\s+/g, " ").trim();
  const summary =
    `${company.name}${place ? ` — ${place}` : ""}.` +
    `${company.phone ? ` Telefon: ${company.phone}.` : ""}` +
    `${address ? ` Adres: ${address}.` : ""}` +
    `${ownDescription ? ` ${ownDescription}` : ""}`;
  return clipText(summary, 160);
}

/** WhatsApp/OG başlığı: "Firma adı – İlçe" (ilçe yoksa il). */
export function firmOgTitle(
  company: Pick<Company, "name" | "district">,
  cityName?: string,
): string {
  const place = company.district?.trim() || cityName?.trim() || "";
  return place ? `${company.name} – ${place}` : company.name;
}

/**
 * OG açıklaması: firmanın kendi kısa açıklaması varsa o, yoksa meta açıklaması.
 * Açıklama boşken önizlemenin boş kalmaması için güvenli geri dönüş yapılır.
 */
export function firmOgDescription(
  company: Pick<Company, "name" | "phone" | "district" | "address" | "description">,
  categoryName?: string,
  cityName?: string,
): string {
  const own = company.description?.trim();
  return own ? clipText(own, 160) : clipText(firmMetaDescription(company, categoryName, cityName), 160);
}

function listDescription(page: ListBreadcrumbPage, firmCount: number): string {
  switch (page.kind) {
    case "firmalar":
      return `Türkiye genelinde ${firmCount} firmayı kategori, şehir ve ilçe filtreleriyle arayın; telefon, çalışma saatleri ve yol tarifi bilgilerine ulaşın.`;
    case "kategori":
      return (
        CATEGORY_DESCRIPTIONS[page.slug] ??
        ((n: number) =>
          `${page.name} kategorisinde ${n} firma: telefon, adres, çalışma saatleri ve yol tarifi bilgileriyle.`)
      )(firmCount);
    case "sehir":
      return `${page.name} genelinde ${firmCount} firma: kategori ve ilçelere göre filtreleyin; telefon ve yol tarifi bilgilerine kolayca ulaşın.`;
    case "ilce":
      return `${page.cityName} ${page.districtName} bölgesinde ${firmCount} firma: telefon, adres ve çalışma saatleri bilgileriyle firmalara ulaşın.`;
  }
}

/** Liste sayfası kanonik yolu — router ile birebir aynı (slugify tek kaynak). */
function listPath(page: ListBreadcrumbPage): string {
  switch (page.kind) {
    case "firmalar":
      return "/firmalar";
    case "kategori":
      return `/kategori/${page.slug}`;
    case "sehir":
      return `/sehir/${page.slug}`;
    case "ilce":
      return `/sehir/${page.citySlug}/${slugify(page.districtName)}`;
  }
}

/*
 * STATİK GÖVDE (ilk HTML içeriği)
 *
 * Prerender yalnız <head> yazdığı için JS çalıştırmayan okuyucu (arama
 * motoru ilk taraması, ajan) sayfada H1/metin/bağlantı göremiyordu. Bu
 * bloklar `#root`'un DIŞINA yazılır: React mount'u değişmez, `#root` boş
 * kalır. `html[data-js]` işareti başlıkta body boyanmadan önce konur — JS
 * çalışan kullanıcı bloğu hiç görmez (yanıp sönme/CLS olmaz); JS yoksa blok
 * görünür sayfa olur. Metinler render edilen sayfa AYNI kaynaktan gelir
 * (H1 çelişkisi olmaz); bağlantılar canonical (seoPath) biçiminde.
 */

/** Liste sayfasında ilk HTML'e giren firma bağlantıları üst sınırı. */
const STATIC_FIRM_LINKS = 60;

/**
 * Statik pagination adım boyu — `useCatalog.CATALOG_PAGE_SIZE` (30) ile
 * eşit tutulmalı: statik `?sayfa=N` bağlantısı, runtime'ın o sayfada
 * göstereceği satır aralığını birebir karşılarsın.
 */
export const LIST_PAGE_SIZE = 30;

/**
 * `?sayfa=` sorgusu → 1 tabanlı sayfa no. Geçersiz/tanımsız değer 1
 * (varsayılan sayfa). FirmsPage ile statik pagination aynı fonksiyonu
 * okur; bağlantı verilen her N, runtime'da aynı sayfayı açar.
 */
export function parseSayfa(raw: string | null): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 100_000 ? n : 1;
}

/**
 * Kapsam kırpması: biçim geçerli ama liste dışı `?sayfa=N` (toplamı aşan ya da
 * boş listede) → 1. sayfa. parseSayfa biçim denetimi, bu fonksiyon kapsam
 * denetimi yapar; ikisi birlikte hiçbir koşulda boş/geçersiz sayfa göstermez.
 */
export function clampSayfa(sayfa: number, firmCount: number): number {
  const pages = Math.max(1, Math.ceil(firmCount / LIST_PAGE_SIZE));
  return sayfa > pages ? 1 : sayfa;
}

/** Firma sayfası statik gövdesi — H1, doğrulanmış künye, açıklama, il/kategori bağlantıları. */
function firmStaticBody(
  company: Company,
  category?: { name: string; slug: string },
  city?: { name: string; slug: string },
): string {
  const facts = [
    category?.name?.trim(),
    company.address?.trim(),
    firmLocationText(company, city?.name),
    company.phone ? `Telefon: ${company.phone}` : "",
  ].filter((v): v is string => Boolean(v));
  const links: string[] = [];
  if (city) {
    links.push(
      `<a href="${escapeHtml(seoPath(`/sehir/${city.slug}`))}">${escapeHtml(city.name)} firmaları</a>`,
    );
  }
  if (category) {
    links.push(
      `<a href="${escapeHtml(seoPath(`/kategori/${category.slug}`))}">${escapeHtml(category.name)} firmaları</a>`,
    );
  }
  const description = company.description?.replace(/\s+/g, " ").trim();
  const parts = [
    `<h1>${escapeHtml(company.name)}</h1>`,
    facts.length ? `<p>${escapeHtml(facts.join(" · "))}</p>` : "",
    description ? `<p>${escapeHtml(clipText(description, 300))}</p>` : "",
    links.length ? `<p>${links.join(" · ")}</p>` : "",
  ];
  return `<div id="seo-static">${parts.filter(Boolean).join("")}</div>`;
}

/** Liste sayfası statik gövdesi — H1, açıklama, ilk N firma bağlantısı ve kalan firmalara ?sayfa=N zinciri. */
function listStaticBody(
  page: ListBreadcrumbPage,
  description: string,
  firms: ReadonlyArray<Pick<Company, "slug" | "name">>,
  firmCount: number,
): string {
  const items = firms
    .slice(0, STATIC_FIRM_LINKS)
    .map(
      (firm) =>
        `<li><a href="${escapeHtml(seoPath(`/firma/${firm.slug}`))}">${escapeHtml(firm.name)}</a></li>`,
    );
  // 60'ı aşan listelerde kalan firmalar yalnızca "Daha fazla göster" (buton)
  // ile görünür — buton link değil, Google keşfedemez. Statik gövdeye gerçek
  // <a href> sayfalama zinciri eklenir (2..K); runtime `sayfa` parametresini
  // okuyup o satırları render eder. URL'ler canonical/rota ile aynı sayfaya
  // birleşir (dizin kapsamı büyümez); kullanıcı loadMore UX'i değişmez.
  // 60 ve altında tüm firmalar zaten doğrudan bağlı — sayfalama gereksiz.
  const pages = firmCount > STATIC_FIRM_LINKS ? Math.ceil(firmCount / LIST_PAGE_SIZE) : 0;
  const base = seoPath(listPath(page));
  const pageLinks: string[] = [];
  for (let i = 2; i <= pages; i++) {
    pageLinks.push(`<a href="${escapeHtml(`${base}?sayfa=${i}`)}">${i}</a>`);
  }
  return (
    `<div id="seo-static"><h1>${escapeHtml(listH1(page))}</h1>` +
    `<p>${escapeHtml(description)}</p>` +
    (items.length ? `<ul>${items.join("")}</ul>` : "") +
    (pageLinks.length
      ? `<nav aria-label="Sayfa bağlantıları" class="seo-pages">${pageLinks.join(" ")}</nav>`
      : "") +
    `</div>`
  );
}

/**
 * Liste sayfası (firmalar / kategori / şehir / ilçe) SEO verisi.
 * Başlık/açıklama listSeoText ile (FirmsPage aynı fonksiyonu çağırır —
 * build/runtime birebir aynı); breadcrumb JSON-LD buildListBreadcrumbJsonLd
 * ile üretilir (mutlak item URL'leri siteUrl'den).
 */
export function buildListPageSeo(
  siteUrl: string,
  page: ListBreadcrumbPage,
  firmCount: number,
  firms: ReadonlyArray<Pick<Company, "slug" | "name">> = [],
): PageSeo {
  const brand = brandFromSiteUrl(siteUrl);
  const { title, description } = listSeoText(page, firmCount, brand.name);
  return {
    title,
    description,
    ogImage: brandOgImage(origin(siteUrl), brand),
    canonicalPath: seoPath(listPath(page)),
    jsonLd: [buildListBreadcrumbJsonLd(page, origin(siteUrl))],
    bodyHtml: listStaticBody(page, description, firms, firmCount),
  };
}

/**
 * Firma detay sayfası SEO verisi. Başlık/açıklama/JSON-LD FirmDetailPage ile
 * birebir aynıdır — TEK FARK: description'a zamana bağlı "Şu an açık/kapalı"
 * cümlesi yazılmaz (build'de bayat değer olurdu).
 *
 * Yayımlanmamış firma → noindex, canonical ve JSON-LD yok (sayfa ile aynı).
 */
export function buildFirmDetailSeo(
  siteUrl: string,
  opts: {
    company: Company;
    category?: { name: string; slug: string };
    city?: { name: string; slug: string };
  },
): PageSeo {
  const { company, category, city } = opts;
  const brand = brandFromSiteUrl(siteUrl);

  if (!company.published) {
    return { title: `Firma bulunamadı | ${brand.name}`, noindex: true, jsonLd: [] };
  }

  const root = origin(siteUrl);
  // Faz 4E-2: canonical + ondan üretilen pageUrl/breadcrumb hep seoPath'te.
  const canonicalPath = seoPath(`/firma/${company.slug}`);

  return {
    title: firmTitle(company, city?.name, brand.name),
    description: firmMetaDescription(company, category?.name, city?.name),
    // Paylaşım (WhatsApp) etiketleri: "Ad – İlçe" ve kısa açıklama. Metinler
    // FirmDetailPage ile AYNI yardımcılardan beslenir (build/runtime tutarlı).
    ogTitle: firmOgTitle(company, city?.name),
    ogDescription: firmOgDescription(company, category?.name, city?.name),
    ogImage: brandOgImage(root, brand),
    canonicalPath,
    // İlk HTML: H1 + künye + il/kategori bağlantıları (JS'siz okuyucu için).
    bodyHtml: firmStaticBody(company, category, city),
    jsonLd: [
      buildLocalBusinessJsonLd({
        company,
        categoryName: category?.name,
        cityName: city?.name,
        pageUrl: `${root}${canonicalPath}`,
      }),
      buildBreadcrumbJsonLd(
        [
          { name: "Ana sayfa", path: "/" },
          ...(city ? [{ name: city.name, path: `/sehir/${city.slug}` }] : []),
          ...(category ? [{ name: category.name, path: `/kategori/${category.slug}` }] : []),
          { name: company.name, path: canonicalPath },
        ],
        root,
      ),
    ],
  };
}

/**
 * Ana sayfa SEO verisi — WebSite/Organization/WebPage JSON-LD siteUrl
 * kökünden üretilir (location'dan değil). Üç düğüm aynı @id kökünü paylaşır.
 */
export function buildHomeSeo(siteUrl: string): PageSeo {
  const root = origin(siteUrl);
  const brand = brandFromSiteUrl(siteUrl);
  return {
    title: brand.homeTitle,
    description: brand.homeDescription,
    ogImage: brandOgImage(root, brand),
    canonicalPath: "/",
    jsonLd: buildHomeJsonLd(brand, root),
  };
}

/**
 * Hakkımızda meta açıklaması — build (prerender) ve HakkindaPage AYNI metni
 * yazar. Marka adı geçmez; iki markada da doğru kalır.
 */
export const ABOUT_DESCRIPTION =
  "Yerel firma rehberinin bağımsız marka kimliğini, hizmetini ve Türkiye genelindeki kapsamını okuyun.";

/** Statik sayfa metinleri — StaticPages.tsx ile birebir aynı etiketler. */
const STATIC_PAGES: Record<string, { label: string; description?: string }> = {
  "/iletisim": {
    label: "İletişim",
    description: "Firmanızı rehbere ekletmek veya destek için bize ulaşın.",
  },
  "/fiyatlar": {
    label: "Fiyatlar",
    description:
      "Üyelik paketleri ve fiyatları: Normal Paket, Öne Çıkan Paket ve işletmenize özel web sitesi içeren Web Sitesi Paketi.",
  },
  "/hakkimizda": { label: "Hakkımızda", description: ABOUT_DESCRIPTION },
  "/kvkk": { label: "KVKK Aydınlatma Metni" },
  "/kullanim-kosullari": { label: "Kullanım Koşulları" },
};

/**
 * Statik sayfa SEO verisi; bilinmeyen yol için null (ör. /giris, 404 —
 * bunlar noindex utility sayfalarıdır ve prerender'a girmez).
 * siteUrl verilirse başlıktaki marka adı o adrese göre yazılır.
 */
export function buildStaticPageSeo(path: string, siteUrl = ""): PageSeo | null {
  const text = STATIC_PAGES[path];
  if (!text) return null;
  const brand = brandFromSiteUrl(siteUrl);
  return {
    title: `${text.label} | ${brand.name}`,
    description: text.description,
    ogImage: siteUrl ? brandOgImage(origin(siteUrl), brand) : undefined,
    canonicalPath: seoPath(path),
    jsonLd: [],
  };
}
