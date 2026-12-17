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
};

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
 * Firma sayfası meta açıklaması — build (prerender) ve runtime AYNI metni
 * üretmek zorundadır. Zamana bağlı "şu an açık/kapalı" bilgisi BURAYA girmez.
 */
export function firmMetaDescription(
  company: Pick<Company, "name" | "phone" | "district" | "description">,
  categoryName?: string,
  cityName?: string,
): string {
  const location = firmLocationText(company, cityName);
  const category = categoryName?.trim();
  const place = [category, location].filter(Boolean).join(", ");
  const ownDescription = company.description?.replace(/\s+/g, " ").trim();
  const summary = `${company.name}${place ? ` — ${place}` : ""}.${
    ownDescription ? ` ${ownDescription}` : ""
  }${company.phone ? ` Telefon: ${company.phone}` : ""}`;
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
  company: Pick<Company, "name" | "phone" | "district" | "description">,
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
): PageSeo {
  const brand = brandFromSiteUrl(siteUrl);
  const { title, description } = listSeoText(page, firmCount, brand.name);
  return {
    title,
    description,
    ogImage: brandOgImage(origin(siteUrl), brand),
    canonicalPath: seoPath(listPath(page)),
    jsonLd: [buildListBreadcrumbJsonLd(page, origin(siteUrl))],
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
    title: `${company.name} | ${brand.name}`,
    description: firmMetaDescription(company, category?.name, city?.name),
    // Paylaşım (WhatsApp) etiketleri: "Ad – İlçe" ve kısa açıklama. Metinler
    // FirmDetailPage ile AYNI yardımcılardan beslenir (build/runtime tutarlı).
    ogTitle: firmOgTitle(company, city?.name),
    ogDescription: firmOgDescription(company, category?.name, city?.name),
    ogImage: brandOgImage(root, brand),
    canonicalPath,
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
