import { companyFromRow } from "./dataSource";
import { normalizeSearch } from "./slug";
import { searchScore } from "./search";
import { isSupabaseConfigured, supabase } from "./supabase";
import type { Company } from "./types";

/**
 * KAMU KATALOĞU — sunucu taraflı sayfalama, arama ve önbellek.
 *
 * Neden var: eski kamu açılışı `companies` tablosunun TAMAMINI (select *)
 * belleğe alıyordu; 2.000 satırda ~1,7 MB, 50.000 satırda onlarca MB ve
 * saniyeler süren bir açılış demekti. Bu katman kamu sayfalarının ihtiyacı
 * olan dilimi sorgular:
 *
 *  - Liste/arama: 30 satırlık projeksiyonlu (SELECT *) olmayan sayfalar,
 *    filtreleme + arama + sayfalama sunucu tarafında; toplam sayı da aynı
 *    istekle gelir.
 *  - Arama: migration 0031 varsa `public_catalog_search` RPC'si kullanılır
 *    (Türkçe harf katlamalı, pg_trgm indeksli). RPC yoksa eski PostgREST
 *    ILIKE varyant yoluna düşülür — davranış korunur, hız düşer.
 *  - Detay: tek satır, slug ile.
 *  - Vitrin (ana sayfa): yalnız featured/limitli satırlar.
 *  - İstatistik/ilçe sayaçları: `public_catalog_stats` / `public_district_counts`
 *    RPC'leri varsa 1 istek; yoksa sınırlı sayıda sütun taraması (geçici yol).
 *
 * Önbellek: kısa TTL'li bellek içi map + uçuştaki istek tekilleştirmesi.
 * Yönetim panelindeki her yazımdan sonra `invalidateCatalogCache()` çağrılır
 * (repo.persist), böylece bayat firma verisi gösterilmez.
 */

/** Liste sayfası boyu — kullanıcı isteği: 20/30'luk gruplar. */
export const CATALOG_PAGE_SIZE = 30;
/** Tek istekte istenebilecek azami sayfa boyu. */
export const CATALOG_MAX_PAGE_SIZE = 60;
/** Liste başında duran öne çıkan firma sayısı. */
export const FEATURED_LEAD_LIMIT = 100;
/** Öne çıkanlardan sonra gösterilen "en çok görüntülenen" firma sayısı. */
export const POPULAR_LEAD_LIMIT = 100;

/**
 * Liste için gereken kolonlar. `description`, `socials`, `services`, `address`
 * yalnız detay sayfasında kullanılır; listede taşınmaz (payload küçük kalır).
 */
const LIST_COLUMNS = [
  "id",
  "name",
  "slug",
  "category_id",
  "city_id",
  "district",
  "phone",
  "images",
  "hours",
  "featured",
  "published",
  "latitude",
  "longitude",
  "updated_at",
].join(",");

const DETAIL_COLUMNS = [
  LIST_COLUMNS,
  "address",
  "email",
  "website",
  "socials",
  "description",
  "description_source",
  "description_generated_at",
  "services",
  "created_at",
].join(",");

const CACHE_TTL_PAGE_MS = 60_000;
const CACHE_TTL_STATS_MS = 5 * 60_000;
const CACHE_MAX_ENTRIES = 80;
/** İstatistik yedeğinde en fazla kaç satırlık sütun taranır (geçici yol). */
const STATS_FALLBACK_MAX_ROWS = 20_000;
/** İlçe sayacı yedeğinde en fazla kaç satır taranır. */
const DISTRICT_FALLBACK_MAX_ROWS = 10_000;
const PAGE_FETCH_SIZE = 1_000;
const QUERY_TIMEOUT_MS = 8_000;

/* =========================================================
   SAF SORGU KURUCULARI (test edilebilir)
   ========================================================= */

/**
 * Türkçe harf çiftleri: arama ASCII ile yazıldığında da saklı metni
 * yakalayabilmek için tek harf varyantları üretilir ("kuafor" → "kuaför").
 */
const FOLDED_VARIANTS: Record<string, string[]> = {
  a: ["a", "â"],
  c: ["c", "ç"],
  g: ["g", "ğ"],
  i: ["i", "ı", "î"],
  o: ["o", "ö"],
  s: ["s", "ş"],
  u: ["u", "ü"],
};

/**
 * Bir arama kelimesinin sunucuda denenmesi gereken yazımları.
 * Taban yazım + her harf sınıfı için tek harflik aksanlı varyant.
 * Sonuç sayısı sınırlıdır (en fazla 8) — URL uzunluğu kontrollü kalır.
 */
export function searchVariants(token: string): string[] {
  const folded = normalizeSearch(token).replace(/[^a-z0-9]/g, "");
  if (!folded) return [];
  const out = new Set<string>([folded]);
  for (let i = 0; i < folded.length && out.size < 8; i++) {
    const alternatives = FOLDED_VARIANTS[folded[i]];
    if (!alternatives) continue;
    for (const alt of alternatives) {
      if (alt === folded[i]) continue;
      out.add(`${folded.slice(0, i)}${alt}${folded.slice(i + 1)}`);
      if (out.size >= 8) break;
    }
  }
  return [...out];
}

/** Arama kelimeleri: normalize edilmiş, boş olmayan, en fazla 4 kelime. */
export function searchTokens(query: string): string[] {
  return normalizeSearch(query)
    .split(/\s+/)
    .map((token) => token.replace(/[^a-z0-9ğüşıöçâî]/g, ""))
    .filter((token) => token.length > 0)
    .slice(0, 4);
}

/**
 * Tek kelime için PostgREST OR ifadesi: ad, ilçe, açıklama, adres ve
 * (kelime bir kategori adıyla eşleşiyorsa) kategori kimlikleri.
 * Kelime kategori adıyla eşleşiyorsa kategori kimlikleri çağıran taraftan
 * çözülür — kategoriler küçük bir tablo olduğundan istemcide tutulur.
 */
export function tokenFilter(token: string, categoryIds: string[]): string | null {
  const variants = searchVariants(token);
  if (!variants.length) return null;
  const parts: string[] = [];
  for (const variant of variants) {
    parts.push(
      `name.ilike.*${variant}*`,
      `district.ilike.*${variant}*`,
      `description.ilike.*${variant}*`,
      `address.ilike.*${variant}*`,
    );
  }
  if (categoryIds.length) parts.push(`category_id.in.(${categoryIds.join(",")})`);
  return `or(${parts.join(",")})`;
}

/**
 * Tüm kelimeler birlikte eşleşmeli (eski istemci aramasıyla aynı kural):
 * kelime OR grupları `and(...)` içinde birleştirilir.
 */
export function buildSearchFilter(query: string, categoryIds: string[] = []): string | null {
  const tokens = searchTokens(query);
  if (!tokens.length) return null;
  const filters = tokens
    .map((token) => tokenFilter(token, categoryIds))
    .filter((value): value is string => value !== null);
  if (!filters.length) return null;
  return filters.length === 1 ? filters[0] : `and(${filters.join(",")})`;
}

export type CatalogQuery = {
  q?: string;
  categoryId?: string;
  cityId?: string;
  district?: string;
  featuredOnly?: boolean;
  /** Kategori adı eşleşmesi için (arama "kuaför" → kategori kimliği). */
  categoryIds?: string[];
};

export type CatalogPage = {
  rows: Company[];
  /** Sunucudaki toplam eşleşme sayısı (yalnız filtre, sayfa değil). */
  total: number;
  page: number;
  pageSize: number;
  hasMore: boolean;
};

export type CatalogStats = {
  total: number;
  byCategory: Record<string, number>;
  byCity: Record<string, number>;
  /** Sayaçlar eksik veriden üretildiyse true (RPC yok + tarama sınırı). */
  partial: boolean;
};

/* =========================================================
   ÖNBELLEK
   ========================================================= */

type CacheEntry = { at: number; promise: Promise<unknown> };
const cacheStore = new Map<string, CacheEntry>();

function cacheKey(parts: Array<string | number | undefined>): string {
  return parts.map((part) => (part === undefined ? "" : String(part))).join("|");
}

function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = cacheStore.get(key);
  if (hit && now - hit.at < ttlMs) return hit.promise as Promise<T>;
  const promise = load().catch((err: unknown) => {
    cacheStore.delete(key);
    throw err;
  });
  cacheStore.set(key, { at: now, promise });
  // Sınırlı bellek: en eski girdiler düşer (Map ekleme sırasını korur).
  while (cacheStore.size > CACHE_MAX_ENTRIES) {
    const oldest = cacheStore.keys().next().value;
    if (oldest === undefined) break;
    cacheStore.delete(oldest);
  }
  return promise;
}

/** Yönetim yazımı / oturum değişimi sonrası tüm kamu önbelleğini boşaltır. */
export function invalidateCatalogCache(): void {
  cacheStore.clear();
  statsRpcUnavailable = false;
  districtRpcUnavailable = false;
  searchRpcUnavailable = false;
  listRpcUnavailable = false;
}

/* =========================================================
   YEREL (DEMO) MOD
   =========================================================

   Supabase yapılandırılmadığında kamu sorguları yerel repo verisinden
   yanıtlanır. Bu bağlantı `repo.ts` tarafından bir kez kurulur; catalog
   modülü repo'yu import ETMEZ (döngüsel bağımlılık ve gereksiz chunk
   çekimi olmasın: panel paketi kamu paketine sızmaz).
*/

type LocalCatalogProvider = {
  listCompanies(filter: {
    q?: string;
    categoryId?: string;
    district?: string;
    featuredOnly?: boolean;
  }): Company[];
  getCompanyBySlug(slug: string): Company | undefined;
  districtCountsByCity(cityId: string): Map<string, number>;
  /** Firma kimliği → profil görüntülenme sayısı (demo modda sıralama için). */
  profileViews(): Record<string, number>;
};

/**
 * Migration 0030 uygulanmadıysa RPC her istekte 404 döner. Bir kez denenip
 * başarısız olursa oturum boyunca yedek yol kullanılır (gereksiz istek yok);
 * önbellek boşaltıldığında yeniden denenir.
 */
let statsRpcUnavailable = false;
let districtRpcUnavailable = false;
let searchRpcUnavailable = false;
let listRpcUnavailable = false;

let localProvider: LocalCatalogProvider | null = null;

/** @internal repo.ts tarafından bir kez çağrılır. */
export function bindLocalCatalogProvider(provider: LocalCatalogProvider): void {
  localProvider = provider;
}

function local(): LocalCatalogProvider {
  if (!localProvider) throw new Error("Yerel katalog sağlayıcısı bağlanmadı.");
  return localProvider;
}

/* =========================================================
   SUNUCU SORGULARI
   ========================================================= */

function toRows(data: unknown): Record<string, unknown>[] {
  return Array.isArray(data) ? (data as Record<string, unknown>[]) : [];
}

function mapCompanies(data: unknown): Company[] {
  return toRows(data).map(companyFromRow);
}

/** Ortak filtre zinciri — her kamu sorgusu aynı kuralları uygular. */
function applyFilters(
  builder: ReturnType<NonNullable<typeof supabase>["from"]>["select"] extends never ? never : any,
  query: CatalogQuery,
): typeof builder {
  let q = builder.eq("published", true);
  if (query.categoryId) q = q.eq("category_id", query.categoryId);
  if (query.cityId) q = q.eq("city_id", query.cityId);
  if (query.district) q = q.eq("district", query.district);
  if (query.featuredOnly) q = q.eq("featured", true);
  const filter = buildSearchFilter(query.q ?? "", query.categoryIds ?? []);
  if (filter) q = q.or(filter);
  return q;
}

/* =========================================================
   ARAMA RPC'Sİ (migration 0031)
   ========================================================= */

/** Aranabilir metin var mı? `searchTokens` ile aynı kural (boş/noktalama → yok). */
export function isSearchQuery(query?: string): boolean {
  return searchTokens(query ?? "").length > 0;
}

type CatalogSearchPayload = { total?: unknown; rows?: unknown };

/**
 * Türkçe katlamalı, indeksli arama yolu.
 *
 * `public_catalog_search` filtre + arama + sıralama + sayfalamayı TEK istekte
 * yapar ve `{total, rows}` döndürür. Fonksiyon yoksa (0031 uygulanmadıysa)
 * `null` döner; çağıran eski PostgREST ILIKE yoluna düşer ve bayrak oturum
 * boyunca RPC'yi bir daha denemez.
 *
 * `limit = 0` → yalnız toplam (sayaç yolu).
 */
async function fetchCatalogSearchRpc(
  query: CatalogQuery,
  limit: number,
  offset: number,
): Promise<{ rows: Company[]; total: number } | null> {
  if (!supabase || searchRpcUnavailable) return null;
  const { data, error } = await supabase
    .rpc("public_catalog_search", {
      p_q: query.q ?? null,
      p_category_id: query.categoryId ?? null,
      p_city_id: query.cityId ?? null,
      p_district: query.district ?? null,
      p_featured_only: query.featuredOnly ?? false,
      p_limit: limit,
      p_offset: offset,
    })
    .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
  if (error) {
    // PGRST202 (fonksiyon yok) ya da başka hata: yedek yola geç.
    searchRpcUnavailable = true;
    return null;
  }
  const payload = (data ?? {}) as CatalogSearchPayload;
  const total = Number(payload.total);
  if (!Number.isFinite(total)) return null;
  return { rows: mapCompanies(payload.rows), total };
}

/**
 * Sayfa içi alaka sıralaması. Sunucu ön filtreyi uygular; eski davranışla aynı
 * puanlama burada korunur (ad > kategori > ilçe > açıklama).
 */
function sortByRelevance(rows: Company[], q?: string): Company[] {
  if (!q?.trim()) return rows;
  return [...rows].sort((a, b) => {
    const scoreA = searchScore(
      { name: a.name, district: a.district, description: a.description },
      q,
    ) ?? 0;
    const scoreB = searchScore(
      { name: b.name, district: b.district, description: b.description },
      q,
    ) ?? 0;
    return (
      scoreB - scoreA ||
      Number(b.featured) - Number(a.featured) ||
      a.name.localeCompare(b.name, "tr")
    );
  });
}

/**
 * Liste sırası (tek kaynak):
 *   1) ada göre ilk `FEATURED_LEAD_LIMIT` öne çıkan firma,
 *   2) öne çıkan blok dışında en çok profil görüntülenen `POPULAR_LEAD_LIMIT` firma,
 *   3) kalan herkes ada göre A-Z.
 * `views` firma kimliği → profil görüntülenmesi; boşsa ikinci blok atlanır.
 */
export function orderListing(
  rows: Company[],
  views: Record<string, number> = {},
  featuredLimit = FEATURED_LEAD_LIMIT,
  popularLimit = POPULAR_LEAD_LIMIT,
): Company[] {
  const byName = (a: Company, b: Company) => a.name.localeCompare(b.name, "tr");
  const featured = rows.filter((row) => row.featured).sort(byName);
  const lead = featured.slice(0, featuredLimit);
  const leadIds = new Set(lead.map((row) => row.id));

  const popular = rows
    .filter((row) => !leadIds.has(row.id) && (views[row.id] ?? 0) > 0)
    .sort(
      (a, b) =>
        (views[b.id] ?? 0) - (views[a.id] ?? 0) ||
        byName(a, b) ||
        a.id.localeCompare(b.id),
    )
    .slice(0, popularLimit);
  const popularIds = new Set(popular.map((row) => row.id));

  const rest = rows
    .filter((row) => !leadIds.has(row.id) && !popularIds.has(row.id))
    .sort(byName);
  return [...lead, ...popular, ...rest];
}

/**
 * Liste RPC'si (migration 0032): öne çıkanlar → en çok görüntülenenler → A-Z.
 * Fonksiyon yoksa (eski şema) `null` döner; çağıran yedek sıralamaya düşer.
 */
async function fetchCatalogListRpc(
  query: CatalogQuery,
  limit: number,
  offset: number,
): Promise<{ rows: Company[]; total: number } | null> {
  if (!supabase || listRpcUnavailable) return null;
  const { data, error } = await supabase
    .rpc("public_catalog_list", {
      p_category_id: query.categoryId ?? null,
      p_city_id: query.cityId ?? null,
      p_district: query.district ?? null,
      p_limit: limit,
      p_offset: offset,
    })
    .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
  if (error) {
    // PGRST202 (fonksiyon yok) ya da başka hata: yedek yola geç.
    listRpcUnavailable = true;
    return null;
  }
  const payload = (data ?? {}) as CatalogSearchPayload;
  const total = Number(payload.total);
  if (!Number.isFinite(total)) return null;
  return { rows: mapCompanies(payload.rows), total };
}

/** Sunucu sayfası: projeksiyonlu satırlar + toplam sayı. */
export async function fetchCatalogPage(
  query: CatalogQuery,
  page = 1,
  pageSize = CATALOG_PAGE_SIZE,
): Promise<CatalogPage> {
  if (!isSupabaseConfigured || !supabase) {
    const rows = local().listCompanies({
      q: query.q,
      categoryId: query.categoryId,
      district: query.district,
      featuredOnly: query.featuredOnly,
    });
    const cityRows = query.cityId
      ? rows.filter((row) => row.cityId === query.cityId)
      : rows;
    // Arama alaka sırasını korur; düz listede öne çıkanlar → en çok görüntülenenler → A-Z.
    const ordered =
      isSearchQuery(query.q) || query.featuredOnly
        ? cityRows
        : orderListing(cityRows, local().profileViews());
    const size = Math.min(Math.max(pageSize, 1), CATALOG_MAX_PAGE_SIZE);
    const start = (Math.max(page, 1) - 1) * size;
    return {
      rows: ordered.slice(start, start + size),
      total: ordered.length,
      page: Math.max(page, 1),
      pageSize: size,
      hasMore: start + size < ordered.length,
    };
  }

  const size = Math.min(Math.max(pageSize, 1), CATALOG_MAX_PAGE_SIZE);
  const safePage = Math.max(page, 1);
  const from = (safePage - 1) * size;
  const key = cacheKey([
    "page",
    query.q,
    query.categoryId,
    query.cityId,
    query.district,
    query.featuredOnly ? "f" : "",
    (query.categoryIds ?? []).join("+"),
    safePage,
    size,
  ]);

  return cached(key, CACHE_TTL_PAGE_MS, async () => {
    // Arama varsa indeksli RPC; yoksa/eski şemada PostgREST yolu.
    if (isSearchQuery(query.q)) {
      const search = await fetchCatalogSearchRpc(query, size, from);
      if (search) {
        const rows = sortByRelevance(search.rows, query.q);
        return {
          rows,
          total: search.total,
          page: safePage,
          pageSize: size,
          hasMore: from + rows.length < search.total,
        };
      }
    }

    /*
     * Düz liste sırası sunucuda kurulur (0032): ada göre ilk 100 öne çıkan,
     * sonra en çok görüntülenen 100, sonra A-Z. Sayaçlar anon'a kapalı
     * olduğu için bu sıra RPC'de hesaplanır; RPC yoksa aşağıdaki yedek yol
     * (öne çıkanlar + A-Z) çalışır.
     */
    if (!query.featuredOnly && !isSearchQuery(query.q)) {
      const listing = await fetchCatalogListRpc(query, size, from);
      if (listing) {
        const rows = sortByRelevance(listing.rows, query.q);
        return {
          rows,
          total: listing.total,
          page: safePage,
          pageSize: size,
          hasMore: from + rows.length < listing.total,
        };
      }
    }

    const base = supabase!
      .from("companies")
      .select(LIST_COLUMNS, { count: "exact" })
      .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
    const filtered = applyFilters(base as never, query) as typeof base;
    const { data, error, count } = await filtered
      .order("featured", { ascending: false })
      .order("name", { ascending: true })
      .range(from, from + size - 1);
    if (error) throw new Error(`companies: ${error.message}`);

    const rows = sortByRelevance(mapCompanies(data), query.q);
    const total = typeof count === "number" ? count : rows.length;
    return { rows, total, page: safePage, pageSize: size, hasMore: from + rows.length < total };
  });
}

/** Yalnız toplam sayı — SEO metni/sayaçlar için tek küçük istek. */
export async function fetchCatalogCount(query: CatalogQuery): Promise<number> {
  if (!isSupabaseConfigured || !supabase) {
    const rows = local().listCompanies({
      q: query.q,
      categoryId: query.categoryId,
      district: query.district,
      featuredOnly: query.featuredOnly,
    });
    return query.cityId ? rows.filter((row) => row.cityId === query.cityId).length : rows.length;
  }
  const key = cacheKey([
    "count",
    query.q,
    query.categoryId,
    query.cityId,
    query.district,
    query.featuredOnly ? "f" : "",
    (query.categoryIds ?? []).join("+"),
  ]);
  return cached(key, CACHE_TTL_PAGE_MS, async () => {
    // Arama varsa toplam da indeksli RPC'den (sayfa istenmez: limit = 0).
    if (isSearchQuery(query.q)) {
      const search = await fetchCatalogSearchRpc(query, 0, 0);
      if (search) return search.total;
    }

    const base = supabase!
      .from("companies")
      .select("id", { count: "exact", head: true })
      .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
    const filtered = applyFilters(base as never, query) as typeof base;
    const { error, count } = await filtered;
    if (error) throw new Error(`companies: ${error.message}`);
    return typeof count === "number" ? count : 0;
  });
}

/** Tek firma (detay sayfası) — slug ile, yalnız yayındaki kayıt. */
export async function fetchCatalogCompany(slug: string): Promise<Company | null> {
  if (!isSupabaseConfigured || !supabase) {
    return local().getCompanyBySlug(slug) ?? null;
  }
  const key = cacheKey(["company", slug]);
  return cached(key, CACHE_TTL_PAGE_MS, async () => {
    const { data, error } = await supabase!
      .from("companies")
      .select(DETAIL_COLUMNS)
      .eq("slug", slug)
      .eq("published", true)
      .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS))
      .maybeSingle();
    if (error) throw new Error(`companies: ${error.message}`);
    if (!data) return null;
    const company = companyFromRow(data as unknown as Record<string, unknown>);
    return company.published ? company : null;
  });
}

/**
 * Vitrin kartları: önce öne çıkanlar, eksik kalırsa en yeni yayın firmaları.
 * Ana sayfa 4-6 kart ister; tüm tablo okunmaz.
 */
export async function fetchShowcaseCompanies(limit = 6): Promise<Company[]> {
  if (!isSupabaseConfigured || !supabase) {
    const featured = local().listCompanies({ featuredOnly: true });
    if (featured.length >= limit) return featured.slice(0, limit);
    const others = local().listCompanies({}).filter((c) => !c.featured);
    return [...featured, ...others].slice(0, limit);
  }
  const size = Math.min(Math.max(limit, 1), 12);
  return cached(cacheKey(["showcase", size]), CACHE_TTL_PAGE_MS, async () => {
    /*
     * TEK istek: öne çıkanlar önce, kalan yer en yenilerle dolar.
     * `featured desc, created_at desc` sırası eski iki-adımlı davranışın
     * (önce featured sorgusu, yetmezse en yeni firmalar) birebir karşılığıdır.
     */
    const { data, error } = await supabase!
      .from("companies")
      .select(LIST_COLUMNS)
      .eq("published", true)
      .order("featured", { ascending: false })
      .order("created_at", { ascending: false })
      .limit(size)
      .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
    if (error) throw new Error(`companies: ${error.message}`);
    return mapCompanies(data);
  });
}

/**
 * Aynı ilçedekileri öne alan kararlı bölümleme. Girdi sırası (öne çıkanlar,
 * ada göre alfabetik) grup içinde korunur — modern JS sıralaması kararlıdır.
 */
function sameDistrictFirst(district?: string) {
  const needle = district?.trim().toLocaleLowerCase("tr") ?? "";
  return (a: Company, b: Company) => {
    const rank = (company: Company) =>
      needle && company.district.trim().toLocaleLowerCase("tr") === needle ? 0 : 1;
    return rank(a) - rank(b);
  };
}

/**
 * Detay sayfasındaki "benzer firmalar".
 *
 * Kapsam firmanın KENDİ ŞEHİRİDİR: kategori eşleşse bile başka ildeki firmalar
 * listelenmez (ziyaretçi profildeki firmayla aynı şehirde kalmış olur). Şehir
 * içinde aynı ilçedekiler öne alınır, kalan yer aynı ilin diğer ilçeleriyle
 * doldurulur. `cityId` verilmezse eski davranış (tüm iller) korunur.
 */
export async function fetchRelatedCompanies(
  categoryId: string,
  excludeId: string,
  cityId?: string,
  district?: string,
  limit = 3,
): Promise<Company[]> {
  if (!isSupabaseConfigured || !supabase) {
    return local()
      .listCompanies({ categoryId })
      .filter((company) => company.id !== excludeId)
      .filter((company) => !cityId || company.cityId === cityId)
      .sort(sameDistrictFirst(district))
      .slice(0, limit);
  }
  const size = Math.min(Math.max(limit, 1), 6);
  return cached(
    cacheKey(["related", categoryId, excludeId, cityId ?? "", district ?? "", size]),
    CACHE_TTL_PAGE_MS,
    async () => {
      /* Şehir + kategori kapsamlı sorgu üreticisi (sıra: öne çıkanlar, ad). */
      const page = () => {
        let query = supabase!
          .from("companies")
          .select(LIST_COLUMNS)
          .eq("published", true)
          .eq("category_id", categoryId)
          .neq("id", excludeId);
        if (cityId) query = query.eq("city_id", cityId);
        return query.order("featured", { ascending: false }).order("name", { ascending: true });
      };

      const rows: Company[] = [];

      // 1) Aynı ilçe — ilçe önceliği tek istekle garanti edilemediği için ayrı.
      if (cityId && district) {
        const { data, error } = await page()
          .eq("district", district)
          .limit(size)
          .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
        if (error) throw new Error(`companies: ${error.message}`);
        rows.push(...mapCompanies(data));
      }

      // 2) Yer kaldıysa aynı ilin diğer ilçeleri (başka ile çıkılmaz).
      if (rows.length < size) {
        let query = page();
        if (cityId && district) query = query.neq("district", district);
        const { data, error } = await query
          .limit(size - rows.length)
          .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
        if (error) throw new Error(`companies: ${error.message}`);
        rows.push(...mapCompanies(data));
      }

      return rows;
    },
  );
}

/* =========================================================
   İSTATİSTİK / İLÇE SAYAÇLARI
   ========================================================= */

type StatsRpcPayload = {
  total?: unknown;
  categories?: unknown;
  cities?: unknown;
};

function toCountMap(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!value || typeof value !== "object") return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const n = Number(raw);
    if (Number.isFinite(n) && key) out[key] = n;
  }
  return out;
}

/** Yayın firmalarının kategori/şehir sayaçları + toplam. */
export async function fetchCatalogStats(): Promise<CatalogStats> {
  if (!isSupabaseConfigured || !supabase) {
    const companies = local().listCompanies({});
    const byCategory: Record<string, number> = {};
    const byCity: Record<string, number> = {};
    for (const company of companies) {
      byCategory[company.categoryId] = (byCategory[company.categoryId] ?? 0) + 1;
      byCity[company.cityId] = (byCity[company.cityId] ?? 0) + 1;
    }
    return { total: companies.length, byCategory, byCity, partial: false };
  }

  return cached("stats", CACHE_TTL_STATS_MS, async () => {
    // Tercih edilen yol: tek istekte toplam + kategori/şehir sayaçları.
    const rpc = statsRpcUnavailable
      ? { data: null, error: { message: "skipped" } }
      : await supabase!.rpc("public_catalog_stats");
    if (rpc.error) statsRpcUnavailable = true;
    if (!rpc.error && rpc.data) {
      const payload = (Array.isArray(rpc.data) ? rpc.data[0] : rpc.data) as StatsRpcPayload;
      const byCategory = toCountMap(payload?.categories);
      const byCity = toCountMap(payload?.cities);
      const total = Number(payload?.total);
      if (Number.isFinite(total)) {
        return { total, byCategory, byCity, partial: false };
      }
    }

    // Yedek yol (migration uygulanmadan önce): yalnız iki küçük sütun taranır,
    // satır sayısı sınırlıdır. Sınıra takılırsa `partial` işaretlenir.
    const byCategory: Record<string, number> = {};
    const byCity: Record<string, number> = {};
    let scanned = 0;
    let partial = false;
    let complete = false;
    for (let from = 0; from < STATS_FALLBACK_MAX_ROWS; from += PAGE_FETCH_SIZE) {
      const { data, error } = await supabase!
        .from("companies")
        .select("category_id,city_id")
        .eq("published", true)
        .order("id", { ascending: true })
        .range(from, from + PAGE_FETCH_SIZE - 1)
        .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
      if (error) throw new Error(`companies: ${error.message}`);
      const rows = toRows(data);
      for (const row of rows) {
        const categoryId = String(row["category_id"] ?? "");
        const cityId = String(row["city_id"] ?? "");
        if (categoryId) byCategory[categoryId] = (byCategory[categoryId] ?? 0) + 1;
        if (cityId) byCity[cityId] = (byCity[cityId] ?? 0) + 1;
      }
      scanned += rows.length;
      if (rows.length < PAGE_FETCH_SIZE) {
        complete = true;
        break;
      }
      if (from + PAGE_FETCH_SIZE >= STATS_FALLBACK_MAX_ROWS) partial = true;
    }
    // Tarama eksiksizse toplam zaten elimizde: ek sayaç isteği atılmaz.
    const total = complete ? scanned : await fetchCatalogCount({});
    return { total, byCategory, byCity, partial: partial || (!complete && scanned >= STATS_FALLBACK_MAX_ROWS) };
  });
}

/** Seçili şehirde ilçe başına yayın firması sayısı. */
export async function fetchDistrictCounts(cityId: string): Promise<Record<string, number>> {
  if (!isSupabaseConfigured || !supabase) {
    const counts: Record<string, number> = {};
    for (const [district, count] of local().districtCountsByCity(cityId)) {
      counts[district] = count;
    }
    return counts;
  }
  return cached(cacheKey(["districts", cityId]), CACHE_TTL_STATS_MS, async () => {
    const rpc = districtRpcUnavailable
      ? { data: null, error: { message: "skipped" } }
      : await supabase!.rpc("public_district_counts", { p_city_id: cityId });
    if (rpc.error) districtRpcUnavailable = true;
    if (!rpc.error && Array.isArray(rpc.data)) {
      const counts: Record<string, number> = {};
      for (const row of rpc.data as Array<Record<string, unknown>>) {
        const district = String(row["district"] ?? "");
        const count = Number(row["count"] ?? row["company_count"] ?? 0);
        if (district) counts[district] = Number.isFinite(count) ? count : 0;
      }
      return counts;
    }

    const counts: Record<string, number> = {};
    for (let from = 0; from < DISTRICT_FALLBACK_MAX_ROWS; from += PAGE_FETCH_SIZE) {
      const { data, error } = await supabase!
        .from("companies")
        .select("district")
        .eq("published", true)
        .eq("city_id", cityId)
        .order("id", { ascending: true })
        .range(from, from + PAGE_FETCH_SIZE - 1)
        .abortSignal(AbortSignal.timeout(QUERY_TIMEOUT_MS));
      if (error) throw new Error(`companies: ${error.message}`);
      const rows = toRows(data);
      for (const row of rows) {
        const district = String(row["district"] ?? "");
        counts[district] = (counts[district] ?? 0) + 1;
      }
      if (rows.length < PAGE_FETCH_SIZE) break;
    }
    return counts;
  });
}
