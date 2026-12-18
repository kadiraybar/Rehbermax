/*
 * Build-time Supabase SEO veri katmanı (Faz 4E-1)
 *
 * Sitemap ve head-only prerender bu katmandan beslenir; seed verisi
 * build akışından çıkarıldı (bkz. Faz 4D: seed ≠ canlı Supabase).
 *
 * Kurallar:
 *  - Yalnız anon anahtarla GET/SELECT. `companies` sorgusu
 *    `published=eq.true` ile sınırlıdır (RLS ayrıca published-only korur;
 *    çift filtre bilinçlidir). service_role KULLANILMAZ.
 *  - Tablolar `Range` başlığıyla sayfalanır (PostgREST varsayılan 1000 satır
 *    sınırı); tüm kayıtlar birleştirilir ve sayfalar arası yinelenen satırlar
 *    tekilleştirilir. Son sayfanın eksik dolması normaldir.
 *  - Seed'e fallback YOK: erişim hatası, eksik ya da kırpılmış yanıt (ilk
 *    content-range toplamından AZ kayıt) fırlatır ve build durur — yanlış/
 *    eksik içerik sessizce yayınlanmaz. Sayfalama sırasında toplamın ARTMASI
 *    (eşzamanlı INSERT) hata değildir; toplamın azalması (silme/yayından
 *    kaldırma) build'i durdurmaya devam eder.
 *  - Sorgular kararlı sıralamayla okunur (id / PK): canlı yazım sayfa
 *    sınırlarını kaydırsa da satır atlanmaz; yinelenen satır tekilleştirilir.
 *  - Her isteğin ~15 sn timeout'u vardır; hata mesajlarına anahtar veya
 *    tam URL yazılmaz.
 */

import type { Category, City, Company, CompanyHours } from "./types";
import { slugify } from "./slug";
import { seoPath } from "./seo";
import {
  buildFirmDetailSeo,
  buildHomeSeo,
  buildListPageSeo,
  buildStaticPageSeo,
  categoryHasPublishedFirms,
} from "./seoBuild";
import type { PageSeo } from "./seoBuild";

/** Build sırasında okunan gerçek veri — sitemap ve prerender tek kaynaktan. */
export type SeoSupabaseData = {
  companies: Company[];
  categories: Category[];
  cities: City[];
  districts: Array<{ city_id: string; district: string }>;
};

export type FetchSeoDataOptions = {
  /** Supabase proje URL'si (VITE_SUPABASE_URL). */
  baseUrl: string;
  /** Supabase anon anahtarı (VITE_SUPABASE_ANON_KEY); yalnız SELECT kullanılır. */
  anonKey: string;
  /** İstek başına timeout; varsayılan 15 sn. */
  timeoutMs?: number;
  /** Test enjeksiyonu; varsayılan global fetch. */
  fetchImpl?: typeof fetch;
};

const REQUEST_TIMEOUT_MS = 15_000;
const REST_PREFIX = "/rest/v1/";
/** PostgREST/Supabase varsayılan satır sınırı — güvenilir sayfa boyu. */
const PAGE_SIZE = 1000;

type Row = Record<string, unknown>;

/** Tekilleştirme anahtarı: id varsa id, yoksa satırın kendisi. */
function rowKey(row: Row): string {
  const id = row["id"];
  return typeof id === "string" && id ? `id:${id}` : JSON.stringify(row);
}

/**
 * Bir tabloyu `Range` başlığıyla SELECT eder; `path` içine kararlı sıralama
 * (`order`) çapası koyma sorumluluğu çağırıdadır.
 *
 * Supabase/PostgREST tek istekte varsayılan 1000 satır döndürür; toplam
 * (`content-range`) alınana kadar sayfalar istenir ve birleştirilir. Son sayfa
 * eksik dolabilir (normal). Sayfalar arasında yinelenen satırlar tekilleştirilir;
 * toplamdan AZ kayıt gelirse build durur (sessiz veri kaybı yok). Toplamın
 * artması (eşzamanlı INSERT) hata değildir — bkz. `selectRows` gövdesi.
 */
async function selectRows(
  opts: FetchSeoDataOptions,
  path: string,
  label: string,
): Promise<{ rows: Row[]; total: number }> {
  const { baseUrl, anonKey, timeoutMs = REQUEST_TIMEOUT_MS, fetchImpl = fetch } = opts;
  const rows: Row[] = [];
  const seen = new Set<string>();
  // Döngü sınırı: görülen en büyük toplam (INSERT büyür; tavan atlaması
  // böyle kapanır). Bütünlük ölçütü: İLK sayfadaki toplam.
  let total = NaN;
  let initialTotal = NaN;
  let offset = 0;

  while (true) {
    let res: Response;
    try {
      res = await fetchImpl(`${baseUrl}${REST_PREFIX}${path}`, {
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${anonKey}`,
          Accept: "application/json",
          // count=exact → toplam content-range'de gelir.
          Prefer: "count=exact",
          Range: `${offset}-${offset + PAGE_SIZE - 1}`,
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      // Yalnız hata adı: mesaj/URL sızıntısı olmasın (timeout, dns, ...).
      const name = err instanceof Error && err.name ? err.name : "bilinmeyen";
      throw new Error(`[seo-fetch] ${label} isteği başarısız (${name})`);
    }

    if (!res.ok) {
      // Gövde okunmaz: hata metni URL/anahtar içerebilir.
      throw new Error(`[seo-fetch] ${label}: HTTP ${res.status}`);
    }

    const page = (await res.json()) as Row[];
    if (!Array.isArray(page)) {
      throw new Error(`[seo-fetch] ${label}: beklenmeyen yanıt (dizi değil)`);
    }

    const range = res.headers.get("content-range");
    const pageTotal = range ? Number(range.slice(range.indexOf("/") + 1)) : NaN;
    if (!Number.isFinite(pageTotal)) {
      throw new Error(`[seo-fetch] ${label}: content-range toplamı okunamadı`);
    }
    // Sayfalama sırasında toplam değişirse:
    //   azaldı → satır silindi/yayından kaldırıldı → eksik veriyle build olmaz;
    //   arttı → okuma sırasında INSERT (canlı tablo) → hata değil, sınır büyür.
    if (!Number.isFinite(total)) {
      total = pageTotal;
      initialTotal = pageTotal;
    } else if (pageTotal < total) {
      throw new Error(
        `[seo-fetch] ${label}: sayfalama sırasında toplam değişti (${total} → ${pageTotal})`,
      );
    } else if (pageTotal > total) {
      total = pageTotal;
    }

    for (const row of page) {
      const key = rowKey(row);
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(row);
    }

    // Sunucu ilerleme döndürmediyse döngüyü bitir; eksik sayı aşağıda yakalanır.
    if (page.length === 0) break;
    offset += page.length;
    if (offset >= total) break;
  }

  // İlk toplamdan AZ kayıt = kayıp (silme ya da kırpılmış yanıt) → build
  // durur. İlk toplamdan fazlası = eşzamanlı INSERT'tir (kırpma yalnız
  // eksiltir) → başarı; yeni kayıtlar snapshot'a girmeyebilir (tutarlı).
  if (rows.length < initialTotal) {
    throw new Error(`[seo-fetch] ${label}: yanıt eksik/ kırpılmış (${rows.length}/${initialTotal})`);
  }

  return { rows, total };
}

function str(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function mapCompany(row: Row): Company {
  const socials = (row.socials ?? {}) as Company["socials"];
  const rawHours = (row.hours ?? {}) as Partial<CompanyHours>;
  const hours: CompanyHours = {
    weekday: rawHours.weekday ?? "",
    saturday: rawHours.saturday ?? "",
    sunday: rawHours.sunday ?? "",
  };
  return {
    id: str(row.id),
    name: str(row.name),
    slug: str(row.slug),
    categoryId: str(row.category_id),
    cityId: str(row.city_id),
    district: str(row.district),
    address: str(row.address),
    phone: str(row.phone),
    email: typeof row.email === "string" ? row.email : undefined,
    website: typeof row.website === "string" ? row.website : undefined,
    socials,
    description: str(row.description),
    images: Array.isArray(row.images) ? (row.images as string[]) : [],
    hours,
    featured: row.featured === true,
    published: row.published === true,
    latitude: typeof row.latitude === "number" ? row.latitude : undefined,
    longitude: typeof row.longitude === "number" ? row.longitude : undefined,
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  };
}

/**
 * Sitemap/prerender için gereken dört tabloyu paralel SELECT eder.
 * Yalnız yayınlanan firmalar döner (sorgu + çift filtre).
 */
export async function fetchSeoData(opts: FetchSeoDataOptions): Promise<SeoSupabaseData> {
  const [companies, categories, cities, districts] = await Promise.all([
    selectRows(
      opts,
      // Kararlı sıralama (id): canlı yazım sayfa sınırlarını kaydırsa da
      // satır atlanmaz/yinelenmez — build ile runtime aynı çapayı kullanır.
      "companies?select=id,name,slug,category_id,city_id,district,address,phone,email,website,socials,description,images,hours,featured,published,latitude,longitude,created_at,updated_at&published=eq.true&order=id.asc",
      "companies",
    ),
    selectRows(opts, "categories?select=id,name,slug,icon&order=id.asc", "categories"),
    selectRows(opts, "cities?select=id,name,slug&order=id.asc", "cities"),
    // city_districts'te `id` yok → PK (city_id, district) çapası.
    selectRows(
      opts,
      "city_districts?select=city_id,district&order=city_id.asc,district.asc",
      "city_districts",
    ),
  ]);

  return {
    companies: companies.rows.filter((r) => r.published === true).map(mapCompany),
    categories: categories.rows.map((r) => ({
      id: str(r.id),
      name: str(r.name),
      slug: str(r.slug),
      icon: str(r.icon) || "🏢",
    })),
    cities: cities.rows.map((r) => ({
      id: str(r.id),
      name: str(r.name),
      slug: str(r.slug),
      // cities tablosunda ilçe kolonu yok; ilçeler city_districts'tedir.
      districts: [],
    })),
    districts: districts.rows.map((r) => ({
      city_id: str(r.city_id),
      district: str(r.district),
    })),
  };
}

/**
 * Tarih → sitemap lastmod (YYYY-MM-DD, UTC). Geçersiz/tanımsız tarih →
 * undefined (lastmod yazılmaz — uydurma tarih yanıltıcı olur).
 */
function dayOf(iso: string): string | undefined {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? new Date(t).toISOString().slice(0, 10) : undefined;
}

/**
 * Bir firma kümesinin en yeni güncelleme günü — liste sayfası (kategori /
 * şehir / ilçe / firmalar) lastmod'u üyesi firmaların gerçek değişikliğinden
 * gelir; üye yoksa undefined.
 */
function latestDay(firms: ReadonlyArray<Pick<Company, "updatedAt">>): string | undefined {
  let best = -Infinity;
  let bestIso = "";
  for (const firm of firms) {
    const t = Date.parse(firm.updatedAt);
    if (Number.isFinite(t) && t > best) {
      best = t;
      bestIso = firm.updatedAt;
    }
  }
  return bestIso ? dayOf(bestIso) : undefined;
}

/**
 * Gerçek veriden sitemap/prerender rotalarını üretir — TEK KAYNAK:
 * sitemap XML'i ve dist/<route>/index.html bu listeden üretilir (4B-3).
 * İlçe slug'ları Faz 3A kuralı ile tek slugify kaynağından gelir.
 */
export function buildSitemapPages(
  siteUrl: string,
  data: SeoSupabaseData,
): Array<{ route: string; seo: PageSeo }> {
  // Yayın firmaları tek kez süzülür: sayı, lastmod ve statik gövde
  // bağlantıları AYNI kümelerden türetilir (üç ayrı filtre asla ayrışmaz).
  const published = data.companies.filter((c) => c.published);
  const newest = latestDay(published);
  const pages: Array<{ route: string; seo: PageSeo }> = [
    { route: "/", seo: { ...buildHomeSeo(siteUrl), lastmod: newest } },
    {
      route: "/firmalar",
      seo: {
        ...buildListPageSeo(siteUrl, { kind: "firmalar" }, published.length, published),
        lastmod: newest,
      },
    },
  ];

  for (const path of ["/iletisim", "/fiyatlar", "/hakkimizda", "/kvkk", "/kullanim-kosullari"]) {
    const seo = buildStaticPageSeo(path, siteUrl);
    if (!seo) throw new Error(`[seo] statik sayfa SEO üreticisi yok: ${path}`);
    // Statik sayfaların gerçek içerik değişiklik verisi yok → lastmod YOK.
    pages.push({ route: path, seo });
  }

  for (const category of data.categories) {
    // Faz 2B: açıklama sayısı yalnız YAYINLI firmalardan (Faz 1 kuralı ile aynı).
    const members = published.filter((c) => c.categoryId === category.id);
    const seo = buildListPageSeo(
      siteUrl,
      {
        kind: "kategori",
        name: category.name,
        slug: category.slug,
      },
      members.length,
      members,
    );
    // Faz 1: yayın firması olmayan kategori noindex — ama rota listede KALIR
    // (prerender dosyası üretilir, sayfa site içinden erişilebilir). Sitemap
    // üyeliği indexablePages() ile aynı seo.noindex kararından türetilir.
    pages.push({
      route: `/kategori/${category.slug}`,
      seo: categoryHasPublishedFirms(data.companies, category.id)
        ? { ...seo, lastmod: latestDay(members) }
        : { ...seo, noindex: true },
    });
  }

  for (const city of data.cities) {
    const members = published.filter((c) => c.cityId === city.id);
    pages.push({
      route: `/sehir/${city.slug}`,
      seo: {
        ...buildListPageSeo(
          siteUrl,
          { kind: "sehir", name: city.name, slug: city.slug },
          members.length,
          members,
        ),
        lastmod: latestDay(members),
      },
    });
    for (const district of data.districts.filter((d) => d.city_id === city.id)) {
      // İlçe eşleşmesi runtime listCompanies ile aynı kural (küçük harf duyarlı).
      const districtMembers = members.filter(
        (c) => c.district.toLocaleLowerCase("tr") === district.district.toLocaleLowerCase("tr"),
      );
      pages.push({
        route: `/sehir/${city.slug}/${slugify(district.district)}`,
        seo: {
          ...buildListPageSeo(
            siteUrl,
            {
              kind: "ilce",
              cityName: city.name,
              citySlug: city.slug,
              districtName: district.district,
            },
            districtMembers.length,
            districtMembers,
          ),
          lastmod: latestDay(districtMembers),
        },
      });
    }
  }

  for (const company of data.companies) {
    // Çift published filtresi: fetch zaten `published=eq.true` istedi.
    if (!company.published) continue;
    const category = data.categories.find((c) => c.id === company.categoryId);
    const city = data.cities.find((c) => c.id === company.cityId);
    pages.push({
      route: `/firma/${company.slug}`,
      seo: {
        ...buildFirmDetailSeo(siteUrl, {
          company,
          category: category ? { name: category.name, slug: category.slug } : undefined,
          city: city ? { name: city.name, slug: city.slug } : undefined,
        }),
        lastmod: dayOf(company.updatedAt),
      },
    });
  }

  return pages;
}

/** Sitemap'e giren sayfalar: noindex OLMAYAN subset (Faz 1) — TEK karar noktası. */
export function indexablePages(
  pages: ReadonlyArray<{ route: string; seo: PageSeo }>,
): Array<{ route: string; seo: PageSeo }> {
  return pages.filter(({ seo }) => !seo.noindex);
}

/** Aynı { route, seo } listesinden sitemap XML üretir (biçim 4B-3 ile aynı). */
export function renderSitemapXml(
  siteUrl: string,
  pages: ReadonlyArray<{ route: string; seo: PageSeo }>,
): string {
  return (
    [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...indexablePages(pages).map(({ route, seo }) =>
        // route dosya yolu olarak slashless kalır; yalnız URL metni seoPath'e girer.
        // lastmod yalnız gerçek değişim sinyalinden varsa yazılır (uydurma yok).
        [
          "  <url>",
          `    <loc>${siteUrl}${seoPath(route)}</loc>`,
          ...(seo.lastmod ? [`    <lastmod>${seo.lastmod}</lastmod>`] : []),
          "  </url>",
        ].join("\n"),
      ),
      "</urlset>",
    ].join("\n") + "\n"
  );
}
