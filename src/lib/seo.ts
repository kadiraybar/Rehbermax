import type { Company, CompanyHours } from "./types";
import type { Brand } from "../brand/brand";
import { socialProfileUrl } from "./format";
import { slugify } from "./slug";

/*
 * SEO yapılandırılmış veri yardımcıları.
 * Kural: yalnızca doğrulanmış veri kullanılır — şemada karşılığı olmayan
 * alan (geo, aggregateRating, image gibi) asla üretilmez.
 */

const BUSINESS_TYPES: Record<string, string> = {
  "Yemek & İçecek": "FoodEstablishment",
  Kuyumculuk: "JewelryStore",
  Otomotiv: "AutoRepair",
  "Sağlık & Eczane": "Pharmacy",
  Konaklama: "LodgingBusiness",
  Nakliyat: "MovingCompany",
  "Yapı & İnşaat": "HomeAndConstructionBusiness",
};

/** Kategori adına göre uygun LocalBusiness alt tipi; eşleşme yoksa düz LocalBusiness. */export function businessSchemaType(categoryName: string): string {
  return BUSINESS_TYPES[categoryName] ?? "LocalBusiness";
}

/** "09:00 - 14:00" biçimli saat metnini ISO saat aralığına çevirir; anlaşılmazsa null. */
export function parseTimeRange(text?: string | null): { opens: string; closes: string } | null {
  if (!text) return null;
  const m = text.match(/(\d{1,2})[:.](\d{2})\s*[-–]\s*(\d{1,2})[:.](\d{2})/);
  if (!m) return null;
  const [, sh, sm, eh, em] = m;
  // Sınır dışı saat verisini şema dışı bırak (25:99 gibi bozuk veri üretilmesin)
  if (Number(sh) > 24 || Number(eh) > 24 || Number(sm) > 59 || Number(em) > 59) return null;
  const pad = (v: string) => v.padStart(2, "0");
  return { opens: `${pad(sh)}:${sm}`, closes: `${pad(eh)}:${em}` };
}

/** Firma saat verisinden openingHoursSpecification listesi; "kapalı"/bozuk günler dahil edilmez. */
export function openingHoursSpecs(hours: CompanyHours): Array<{
  "@type": "OpeningHoursSpecification";
  dayOfWeek: string[];
  opens: string;
  closes: string;
}> {
  const specs: Array<{
    "@type": "OpeningHoursSpecification";
    dayOfWeek: string[];
    opens: string;
    closes: string;
  }> = [];
  const weekday = parseTimeRange(hours.weekday);
  if (weekday) specs.push({ "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday"], opens: weekday.opens, closes: weekday.closes });
  const saturday = parseTimeRange(hours.saturday);
  if (saturday) specs.push({ "@type": "OpeningHoursSpecification", dayOfWeek: ["Saturday"], opens: saturday.opens, closes: saturday.closes });
  const sunday = parseTimeRange(hours.sunday);
  if (sunday) specs.push({ "@type": "OpeningHoursSpecification", dayOfWeek: ["Sunday"], opens: sunday.opens, closes: sunday.closes });
  return specs;
}

/** Web sitesi bağlantı pozitif doğrulama: yalnızca http/https; bozuk/tehlikeli şemada null. */
export function safeExternalUrl(raw?: string | null): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    const u = new URL(value);
    return /^(https?:)$/.test(u.protocol) ? u.toString() : null;
  } catch {
    return null;
  }
}

/** Firma için LocalBusiness JSON-LD; eksik veri alanları sessizce çıkarılır. */
export function buildLocalBusinessJsonLd(opts: {
  company: Company;
  categoryName?: string;
  cityName?: string;
  pageUrl: string;
}): Record<string, unknown> {
  const { company, pageUrl } = opts;
  const description = company.description?.replace(/\s+/g, " ").trim().slice(0, 160);

  const sameAs = [
    socialProfileUrl(company.socials.instagram, "instagram"),
    socialProfileUrl(company.socials.facebook, "facebook"),
  ].filter((v): v is string => Boolean(v));

  const node: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": businessSchemaType(opts.categoryName ?? ""),
    name: company.name,
    url: pageUrl,
  };

  if (description) node.description = description;
  if (company.phone) node.telephone = company.phone;
  if (company.address) {
    node.address = {
      "@type": "PostalAddress",
      streetAddress: company.address,
      addressLocality: company.district,
      addressRegion: opts.cityName,
      addressCountry: "TR",
    };
  }

  const specs = openingHoursSpecs(company.hours);
  if (specs.length) node.openingHoursSpecification = specs;
  if (sameAs.length) node.sameAs = sameAs;

  return node;
}

/**
 * Marka kimliği düğümleri (WebSite / Organization / WebPage) için tek girdi.
 * `siteUrl` kanonik köktür; üç düğümün @id değerleri bu kökten üretilir, böylece
 * yapılar birbirine tutarlı biçimde bağlanır.
 */
export type SiteIdentity = {
  name: string;
  siteUrl: string;
  description?: string;
  /** Gerçek logo dosyasının mutlak adresi; yoksa logo alanı yazılmaz. */
  logoUrl?: string;
};

/** Site kökü — sondaki eğik çizgiler atılır (çift eğik çizgi olmasın). */
export function siteRoot(siteUrl: string): string {
  return siteUrl.replace(/\/+$/, "");
}

/** WebSite düğümünün kalıcı kimliği. */
export function websiteSchemaId(siteUrl: string): string {
  return `${siteRoot(siteUrl)}/#website`;
}

/** Organization düğümünün kalıcı kimliği. */
export function organizationSchemaId(siteUrl: string): string {
  return `${siteRoot(siteUrl)}/#organization`;
}

/** Sayfa düğümünün kalıcı kimliği — her sayfa için farklıdır. */
export function webPageSchemaId(siteUrl: string, path: string): string {
  return `${siteRoot(siteUrl)}${seoPath(path)}#webpage`;
}

/**
 * Ana sayfa WebSite JSON-LD'si — marka adı ve site kökü parametredir.
 * Hem React sayfaları hem build-time prerender aynı üreticiyi kullanır.
 */
export function buildWebsiteJsonLd(
  brandName: string,
  siteUrl: string,
  description?: string,
): Record<string, unknown> {
  const root = siteRoot(siteUrl);
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": websiteSchemaId(root),
    name: brandName,
    url: root,
    inLanguage: "tr",
    ...(description ? { description } : {}),
    publisher: { "@id": organizationSchemaId(root) },
    potentialAction: {
      "@type": "SearchAction",
      target: {
        "@type": "EntryPoint",
        urlTemplate: `${root}/firmalar?q={search_term_string}`,
      },
      "query-input": "required name=search_term_string",
    },
  };
}

/**
 * Organization JSON-LD'si — yalnız doğrulanmış alanlar.
 * `sameAs` KASITLI olarak yoktur: Rehbermax'a ait doğrulanmış sosyal profil
 * bulunmadığı için uydurma hesap yazılmaz. Gerçek profil açılırsa `sameAs`
 * alanı buraya eklenir.
 */
export function buildOrganizationJsonLd(identity: SiteIdentity): Record<string, unknown> {
  const root = siteRoot(identity.siteUrl);
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": organizationSchemaId(root),
    name: identity.name,
    url: root,
    ...(identity.description ? { description: identity.description } : {}),
    ...(identity.logoUrl
      ? { logo: { "@type": "ImageObject", url: identity.logoUrl } }
      : {}),
  };
}

/**
 * WebPage JSON-LD'si — sayfa, WebSite ve Organization düğümlerine @id ile
 * bağlanır. `path` kanonik yoldur (seoPath standardında).
 */
export function buildWebPageJsonLd(
  identity: SiteIdentity,
  page: { path: string; name: string; description?: string },
): Record<string, unknown> {
  const root = siteRoot(identity.siteUrl);
  const url = `${root}${seoPath(page.path)}`;
  return {
    "@context": "https://schema.org",
    "@type": "WebPage",
    "@id": webPageSchemaId(root, page.path),
    url,
    name: page.name,
    ...(page.description ? { description: page.description } : {}),
    inLanguage: "tr",
    isPartOf: { "@id": websiteSchemaId(root) },
    about: { "@id": organizationSchemaId(root) },
  };
}

/**
 * Ana sayfa marka grafiği: WebSite + Organization + WebPage.
 * Üç düğüm aynı kök adresten türeyen @id'lerle birbirine bağlanır; böylece
 * arama motoru site, kuruluş ve sayfayı tek varlık olarak okur. Yalnız gerçek
 * marka alanları yazılır (ad, adres, açıklama, logo); sameAs eklenmez.
 */
export function buildHomeJsonLd(brand: Brand, siteUrl: string): Array<Record<string, unknown>> {
  const root = siteRoot(siteUrl);
  const mark = brand.theme.logo?.mark;
  const identity: SiteIdentity = {
    name: brand.name,
    siteUrl: root,
    description: brand.orgDescription,
    logoUrl: mark ? `${root}${mark}` : undefined,
  };
  return [
    buildWebsiteJsonLd(brand.name, root, brand.orgDescription),
    buildOrganizationJsonLd(identity),
    buildWebPageJsonLd(identity, {
      path: brand.homePath,
      name: brand.homeTitle,
      description: brand.homeDescription,
    }),
  ];
}

/** HTML-duyarlı karakterleri kaçırarak güvenli JSON-LD metni üretir. */
export function serializeJsonLd(value: unknown): string {
  return JSON.stringify(value)
    .replace(/&/g, "\\u0026")
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * SEO URL standardi (Faz 4E-2): kök `/` hariç tüm sayfa URL'leri tek
 * trailing slash ile biter. Netlify Pretty URLs sayfaları `/` sonuna
 * yönlendirir; sitemap, canonical, og:url ve JSON-LD aynı formu kullanır.
 * İdempotenttir (`seoPath(seoPath(x)) === seoPath(x)`).
 * UYARI: Dosya yolu/route üretiminde kullanılmaz — yalnız URL metinleri.
 */
export function seoPath(path: string): string {
  const stripped = path.replace(/\/+$/, "");
  return stripped === "" ? "/" : `${stripped}/`;
}

/** Sayfa yol kırıntısı için BreadcrumbList JSON-LD (URL'ler seoPath standardında). */
export function buildBreadcrumbJsonLd(
  items: Array<{ name: string; path?: string }>,
  origin: string = locationOriginSafe(),
): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      ...(item.path ? { item: `${origin}${seoPath(item.path)}` } : {}),
    })),
  };
}

/**
 * Liste sayfası (FirmsPage) dört sayfa türü için BreadcrumbList JSON-LD.
 * Son öğe her zaman mevcut sayfanın yolunu gösterir.
 */
/**
 * OpenGraph görseli — WhatsApp/X önizlemeleri statik HTML'deki bu etiketleri
 * okur (JavaScript çalıştırmaz). URL mutlak HTTPS olmalıdır.
 */
export type OgImage = {
  url: string;
  width: number;
  height: number;
  alt: string;
  type?: string;
};

export type ListBreadcrumbPage =
  | { kind: "firmalar" }
  | { kind: "kategori"; name: string; slug: string }
  | { kind: "sehir"; name: string; slug: string }
  | { kind: "ilce"; cityName: string; citySlug: string; districtName: string };

export function buildListBreadcrumbJsonLd(page: ListBreadcrumbPage, origin?: string): Record<string, unknown> {
  const items: Array<{ name: string; path?: string }> = [{ name: "Ana Sayfa", path: "/" }];
  switch (page.kind) {
    case "firmalar":
      items.push({ name: "Firmalar", path: "/firmalar" });
      break;
    case "kategori":
      // "/kategori" indeks rotası yok (yalnız kategori/:catSlug); ara öğe
      // 404'e işaret etmesin diye URL'siz bırakılıyor.
      items.push({ name: "Kategoriler" });
      items.push({ name: page.name, path: `/kategori/${page.slug}` });
      break;
    case "sehir":
      items.push({ name: page.name, path: `/sehir/${page.slug}` });
      break;
    case "ilce":
      items.push({ name: page.cityName, path: `/sehir/${page.citySlug}` });
      items.push({
        name: page.districtName,
        path: `/sehir/${page.citySlug}/${slugify(page.districtName)}`,
      });
      break;
  }
  return buildBreadcrumbJsonLd(items, origin);
}

/** Node ortamında (test/vite config) location yoksa kullanılabilir kök adres. */
export function locationOriginSafe(): string {
  try {
    return typeof location !== "undefined" ? location.origin : "";
  } catch {
    return "";
  }
}

