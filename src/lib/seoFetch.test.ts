/*
 * Faz 4E-1 testleri — build-time Supabase SEO veri katmanı.
 * Tüm Supabase yanıtları MOCK'TUR; gerçek veritabanına istek gitmez.
 */

import { describe, expect, it } from "vitest";
import { buildSitemapPages, fetchSeoData, indexablePages, renderSitemapXml } from "./seoFetch";
import type { SeoSupabaseData } from "./seoFetch";
import { seoPath } from "./seo";
import type { Company } from "./types";

const BASE = "https://project.supabase.test";
const KEY = "test-anon-key-DEĞERİ";
const SITE = "https://rehbermax.net";

type MockRoute = { rows: unknown[]; total?: number; status?: number; noRange?: boolean };

/**
 * Her isteğin signal taşıdığını doğrular (timeout zorunlu). `Range` başlığına
 * göre sayfa dilimler; `ranges` verilirse istenen aralıkları "tablo:aralık"
 * biçiminde kaydeder (paralel isteklerde tabloya göre filtrelenebilsin).
 */
function makeFetch(
  routes: Record<string, MockRoute>,
  log: string[] = [],
  ranges: string[] = [],
): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    log.push(url);
    if (init?.signal == null) throw new Error("istekte signal yok — timeout eklenmemiş");
    const path = url.split("/rest/v1/")[1] ?? "";
    const key = Object.keys(routes).find((k) => path.startsWith(k));
    if (!key) return new Response("{}", { status: 404 });
    const r = routes[key];
    if (r.status && r.status >= 400) return new Response("boom", { status: r.status });
    const total = r.total ?? r.rows.length;
    // Not: new Headers(...) kullanılmaz — test anahtarındaki Türkçe karakterler
    // Authorization başlığı doğrulamasına takılır. Range düz nesneden okunur.
    const rawHeaders = (init?.headers ?? {}) as Record<string, string>;
    const requested = rawHeaders["Range"] ?? rawHeaders["range"];
    const [startRaw, endRaw] = (requested ?? "").split("-");
    const start = Number(startRaw) || 0;
    if (requested) ranges.push(`${key.split("?")[0]}:${requested}`);
    const pageRows = requested ? r.rows.slice(start, Number(endRaw) + 1) : r.rows;
    const range =
      pageRows.length === 0 ? `*/${total}` : `${start}-${start + pageRows.length - 1}/${total}`;
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (!r.noRange) headers["content-range"] = range;
    return new Response(JSON.stringify(pageRows), { status: 200, headers });
  }) as typeof fetch;
}

const CITY = { id: "city-1", name: "Afyonkarahisar", slug: "afyonkarahisar", districts: [] };
const CATEGORY = { id: "cat-1", name: "Kuyumculuk", slug: "kuyumculuk", icon: "💍" };

function companyRow(over: Partial<Record<string, unknown>>): Record<string, unknown> {
  return {
    id: "c-1",
    name: "Öz Miras Kuyumculuk",
    slug: "oz-miras-kuyumculuk",
    category_id: "cat-1",
    city_id: "city-1",
    district: "Merkez",
    address: "Kale Mah. 1",
    phone: "0272 212 88 03",
    email: null,
    website: null,
    socials: { instagram: "https://instagram.com/x" },
    description: "Açıklama metni",
    images: [],
    hours: { weekday: "09:00-18:00", saturday: "", sunday: "" },
    featured: false,
    published: true,
    latitude: null,
    longitude: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
    ...over,
  };
}

function companyRows(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) =>
    companyRow({ id: `c-${i + 1}`, slug: `firma-${i + 1}`, name: `Firma ${i + 1}` }),
  );
}

function baseRoutes(over: Record<string, MockRoute> = {}): Record<string, MockRoute> {
  const merge = (base: MockRoute, o?: MockRoute): MockRoute => ({
    ...o,
    rows: o?.rows ?? base.rows,
    ...(o?.total !== undefined ? { total: o.total } : {}),
    ...(o?.status !== undefined ? { status: o.status } : {}),
    ...(o?.noRange !== undefined ? { noRange: o.noRange } : {}),
  });
  return {
    "companies?": merge({ rows: [companyRow({})] }, over.companies),
    "categories?": merge({ rows: [CATEGORY] }, over.categories),
    "cities?": merge({ rows: [CITY] }, over.cities),
    "city_districts?": merge({ rows: [{ city_id: "city-1", district: "Emirdağ" }] }, over.city_districts),
  };
}

function makeData(over: Partial<SeoSupabaseData> = {}): SeoSupabaseData {
  const company: Company = {
    id: "c-1",
    name: "Öz Miras Kuyumculuk",
    slug: "oz-miras-kuyumculuk",
    categoryId: "cat-1",
    cityId: "city-1",
    district: "Merkez",
    address: "Kale Mah. 1",
    phone: "0272 212 88 03",
    socials: {},
    description: "Açıklama metni",
    images: [],
    hours: { weekday: "09:00-18:00", saturday: "", sunday: "" },
    featured: false,
    published: true,
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
  };
  return {
    companies: [company],
    categories: [CATEGORY],
    cities: [CITY],
    districts: [{ city_id: "city-1", district: "Emirdağ" }],
    ...over,
  };
}

describe("fetchSeoData (mock)", () => {
  it("anon SELECT yapar, published=eq.true ister ve unpublished firmayı elemez", async () => {
    const log: string[] = [];
    const fetchImpl = makeFetch(
      baseRoutes({
        companies: { rows: [companyRow({}), companyRow({ id: "c-2", slug: "gizli-firma", published: false })] },
      }),
      log,
    );

    const data = await fetchSeoData({ baseUrl: BASE, anonKey: KEY, fetchImpl });

    const companyUrl = log.find((u) => u.includes("companies?")) ?? "";
    expect(companyUrl).toContain("/rest/v1/companies?");
    expect(companyUrl).toContain("published=eq.true");
    // Çift filtre: sorgu + istemci tarafı
    expect(data.companies.map((c) => c.slug)).toEqual(["oz-miras-kuyumculuk"]);
    // Map'leme snake_case → Company
    expect(data.companies[0].categoryId).toBe("cat-1");
    expect(data.companies[0].hours.weekday).toBe("09:00-18:00");
    expect(data.categories).toHaveLength(1);
    expect(data.cities[0].districts).toEqual([]);
    expect(data.districts).toEqual([{ city_id: "city-1", district: "Emirdağ" }]);
  });

  it("HTTP hatasında fırlatır ve anahtarı hata mesajına yazmaz", async () => {
    const fetchImpl = makeFetch(baseRoutes({ companies: { rows: [], status: 503 } }));
    await expect(fetchSeoData({ baseUrl: BASE, anonKey: KEY, fetchImpl })).rejects.toThrow(
      /\[seo-fetch\] companies: HTTP 503/,
    );
    const err = await fetchSeoData({ baseUrl: BASE, anonKey: KEY, fetchImpl }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toContain(KEY);
    expect((err as Error).message).not.toContain(BASE);
  });

  it("ağ/timeout hatasında fırlatır (yalnız hata adı)", async () => {
    const fetchImpl = (async () => {
      const e = new Error("connect ETIMEDOUT https://project.supabase.test/rest/v1/x");
      e.name = "TimeoutError";
      throw e;
    }) as typeof fetch;
    const err = await fetchSeoData({ baseUrl: BASE, anonKey: KEY, fetchImpl }).catch((e: Error) => e);
    expect((err as Error).message).toBe("[seo-fetch] companies isteği başarısız (TimeoutError)");
    expect((err as Error).message).not.toContain(KEY);
  });

  it("kırpılmış yanıt (content-range toplamı uyuşmuyor) fırlatır", async () => {
    const fetchImpl = makeFetch(baseRoutes({ companies: { rows: [companyRow({})], total: 5 } }));
    await expect(fetchSeoData({ baseUrl: BASE, anonKey: KEY, fetchImpl })).rejects.toThrow(
      /\[seo-fetch\] companies: yanıt eksik\/ kırpılmış \(1\/5\)/,
    );
  });

  it("content-range başlığı yoksa fırlatır", async () => {
    const fetchImpl = makeFetch(baseRoutes({ companies: { rows: [companyRow({})], noRange: true } }));
    await expect(fetchSeoData({ baseUrl: BASE, anonKey: KEY, fetchImpl })).rejects.toThrow(
      /\[seo-fetch\] companies: content-range toplamı okunamadı/,
    );
  });

  it("her istekte timeout signal'i taşır (mock zorunlu kılar)", async () => {
    const log: string[] = [];
    // makeFetch signal yoksa fırlatır — sessizce geçerse signal vardı demektir.
    await expect(
      fetchSeoData({ baseUrl: BASE, anonKey: KEY, fetchImpl: makeFetch(baseRoutes(), log) }),
    ).resolves.toBeTruthy();
    expect(log).toHaveLength(4);
  });
});

describe("selectRows sayfalama (1000 satır sınırı)", () => {
  async function fetchWithCount(count: number) {
    const log: string[] = [];
    const ranges: string[] = [];
    const data = await fetchSeoData({
      baseUrl: BASE,
      anonKey: KEY,
      fetchImpl: makeFetch(baseRoutes({ companies: { rows: companyRows(count) } }), log, ranges),
    });
    return { data, log, ranges: ranges.filter((r) => r.startsWith("companies:")) };
  }

  it("999 kayıt tek istekte gelir", async () => {
    const { data, log } = await fetchWithCount(999);
    expect(data.companies).toHaveLength(999);
    expect(log.filter((u) => u.includes("companies?"))).toHaveLength(1);
  });

  it("tam 1000 kayıt tek istekte gelir (sınır dahil)", async () => {
    const { data, log } = await fetchWithCount(1000);
    expect(data.companies).toHaveLength(1000);
    expect(log.filter((u) => u.includes("companies?"))).toHaveLength(1);
  });

  it("1001 kayıt iki sayfada eksiksiz birleşir", async () => {
    const { data, ranges } = await fetchWithCount(1001);
    expect(data.companies).toHaveLength(1001);
    expect(new Set(data.companies.map((c) => c.id)).size).toBe(1001);
    expect(ranges).toEqual(["companies:0-999", "companies:1000-1999"]);
  });

  it("1068 kayıtta son sayfa eksik dolar; tüm kayıtlar yinelenmeden gelir", async () => {
    const { data, ranges } = await fetchWithCount(1068);
    expect(data.companies).toHaveLength(1068);
    expect(new Set(data.companies.map((c) => c.slug)).size).toBe(1068);
    expect(ranges).toEqual(["companies:0-999", "companies:1000-1999"]);
  });

  it("sayfalar arasında yinelenen kayıtları tekilleştirir", async () => {
    const rows = [
      companyRow({ id: "c-1", slug: "a" }),
      companyRow({ id: "c-2", slug: "b" }),
      companyRow({ id: "c-3", slug: "c" }),
    ];
    let calls = 0;
    const fallback = makeFetch(baseRoutes({ companies: { rows: [] } }));
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes("companies?")) return fallback(input, init);
      if (init?.signal == null) throw new Error("istekte signal yok — timeout eklenmemiş");
      // Sunucu sırası kayması: ikinci sayfa "b" satırını tekrar döndürür.
      const pageRows = calls++ === 0 ? rows.slice(0, 2) : rows.slice(1);
      return new Response(JSON.stringify(pageRows), {
        status: 200,
        headers: { "content-type": "application/json", "content-range": `*/${rows.length}` },
      });
    }) as typeof fetch;

    const data = await fetchSeoData({ baseUrl: BASE, anonKey: KEY, fetchImpl });
    expect(data.companies.map((c) => c.slug)).toEqual(["a", "b", "c"]);
  });

  it("kararlı sıralama: her sorgu id/PK order çapası taşır", async () => {
    const log: string[] = [];
    await fetchSeoData({ baseUrl: BASE, anonKey: KEY, fetchImpl: makeFetch(baseRoutes(), log) });
    expect(log.find((u) => u.includes("companies?"))).toContain("order=id.asc");
    expect(log.find((u) => u.includes("categories?"))).toContain("order=id.asc");
    expect(log.find((u) => u.includes("cities?"))).toContain("order=id.asc");
    // city_districts'te `id` yok → PK (city_id, district) çapası.
    expect(log.find((u) => u.includes("city_districts?"))).toContain(
      "order=city_id.asc,district.asc",
    );
  });

  it("okuma sırasında INSERT (toplam artarsa) build'i durdurmaz", async () => {
    // N=1001: ilk sayfadan SONRA index 500'e INSERT → 2. sayfa 1 satır
    // kaymış başlar, content-range toplamı 1001 → 1002 olur.
    const rows = companyRows(1001);
    const page = (data: unknown[], total: number): Response =>
      new Response(JSON.stringify(data), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "content-range": data.length === 0 ? `*/${total}` : `0-${data.length - 1}/${total}`,
        },
      });
    let calls = 0;
    const fallback = makeFetch(baseRoutes({ companies: { rows: [] } }));
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes("companies?")) return fallback(input, init);
      if (init?.signal == null) throw new Error("istekte signal yok — timeout eklenmemiş");
      if (calls++ === 0) return page(rows.slice(0, 1000), rows.length); // 0-999/1001
      rows.splice(500, 0, companyRow({ id: "c-yeni", slug: "yeni-firma" }));
      return page(rows.slice(1000, 2000), rows.length); // 1000-1001/1002
    }) as typeof fetch;

    const data = await fetchSeoData({ baseUrl: BASE, anonKey: KEY, fetchImpl });
    // Büyüme hata değil: 1001 orijinal eksiksiz, yeni satır girmeyebilir
    // (tutarlı snapshot) — build devam eder.
    expect(data.companies).toHaveLength(1001);
    expect(data.companies.map((c) => c.slug)).toContain("firma-1001");
    expect(data.companies.map((c) => c.slug)).not.toContain("yeni-firma");
  });

  it("toplam azalırsa (silme/yayından kaldırma) build durur", async () => {
    const rows = companyRows(1000);
    const page = (data: unknown[], total: number): Response =>
      new Response(JSON.stringify(data), {
        status: 200,
        headers: {
          "content-type": "application/json",
          "content-range": data.length === 0 ? `*/${total}` : `0-${data.length - 1}/${total}`,
        },
      });
    let calls = 0;
    const fallback = makeFetch(baseRoutes({ companies: { rows: [] } }));
    const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!String(input).includes("companies?")) return fallback(input, init);
      if (init?.signal == null) throw new Error("istekte signal yok — timeout eklenmemiş");
      // 1. sayfa /1001, 2. sayfa /1000 → toplam azaldı → sert hata.
      return calls++ === 0 ? page(rows.slice(0, 1000), 1001) : page([], 1000);
    }) as typeof fetch;

    await expect(fetchSeoData({ baseUrl: BASE, anonKey: KEY, fetchImpl })).rejects.toThrow(
      /\[seo-fetch\] companies: sayfalama sırasında toplam değişti \(1001 → 1000\)/,
    );
  });
});

describe("buildSitemapPages", () => {
  it("firma/kategori/şehir/ilçe rotalarını gerçek veriden üretir", () => {
    const pages = buildSitemapPages(SITE, makeData());
    const routes = pages.map((p) => p.route);

    // 7 sabit rota
    expect(routes).toContain("/");
    expect(routes).toContain("/firmalar");
    expect(routes).toContain("/iletisim");
    expect(routes).toContain("/fiyatlar");
    expect(routes).toContain("/hakkimizda");
    expect(routes).toContain("/kvkk");
    expect(routes).toContain("/kullanim-kosullari");
    // Gerçek veri rotaları
    expect(routes).toContain("/kategori/kuyumculuk");
    expect(routes).toContain("/sehir/afyonkarahisar");
    expect(routes).toContain("/sehir/afyonkarahisar/emirdag");
    expect(routes).toContain("/firma/oz-miras-kuyumculuk");
    // 7 + 1 kategori + 1 şehir + 1 ilçe + 1 firma
    expect(routes).toHaveLength(11);
    // Her rota site-içi ve benzersiz
    expect(new Set(routes).size).toBe(routes.length);
    expect(routes.every((r) => r.startsWith("/"))).toBe(true);
  });

  it("ilçe slug'ları tek slugify kaynağından gelir (NFD 'i̇' yok)", () => {
    const pages = buildSitemapPages(
      SITE,
      makeData({ districts: [{ city_id: "city-1", district: "İhsaniye" }] }),
    );
    const routes = pages.map((p) => p.route);
    expect(routes).toContain("/sehir/afyonkarahisar/ihsaniye");
    expect(routes.some((r) => r.includes("i̇"))).toBe(false);
  });

  it("yayımlanmamış firma rotaya girmez (çift filtre)", () => {
    const data = makeData();
    data.companies.push({ ...data.companies[0], id: "c-2", slug: "gizli-firma", published: false });
    const routes = buildSitemapPages(SITE, data).map((p) => p.route);
    expect(routes).not.toContain("/firma/gizli-firma");
    expect(routes).toContain("/firma/oz-miras-kuyumculuk");
  });

  it("Faz 2B: açıklama sayıları yalnız yayın firmalardan sayılır", () => {
    const data = makeData();
    // 1 yayın + 1 yayınlanmamış → sayı 1 olmalı (published-only, Faz 1 kuralı)
    data.companies = [
      ...data.companies,
      { ...data.companies[0], id: "c-2", slug: "gizli-firma", published: false },
    ];
    const pages = buildSitemapPages(SITE, data);
    const firmalar = pages.find((p) => p.route === "/firmalar")?.seo.description ?? "";
    expect(firmalar).toContain("1 firmayı");
    expect(firmalar).not.toContain("2 firmayı");
    const kategori = pages.find((p) => p.route === "/kategori/kuyumculuk")?.seo.description ?? "";
    expect(kategori).toContain("1 firma"); // düşen şablon: "…'da 1 firma: …"
    expect(kategori).not.toContain("2 firma");
    const sehir = pages.find((p) => p.route === "/sehir/afyonkarahisar")?.seo.description ?? "";
    expect(sehir).toContain("1 firma");
  });

  it("sitemap ve prerender aynı { route, seo } listesinden üretilir", () => {
    const pages = buildSitemapPages(SITE, makeData());
    const xml = renderSitemapXml(SITE, pages);
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    // Sitemap loc sayısı === prerender dosya sayısı (tek kaynak)
    expect(locs).toHaveLength(pages.length);
    // Faz 4E-2: route dosya yolu slashless kalır, <loc> her zaman seoPath'te
    expect(locs).toEqual(pages.map((p) => `${SITE}${seoPath(p.route)}`));
    // kök dahil tüm loc'lar trailing slash standardında
    locs.forEach((loc) => expect(loc.endsWith("/")).toBe(true));
    // XML biçimi korunur
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml.endsWith("\n")).toBe(true);
  });

  it("boş Supabase verisiyle yalnız 7 sabit rota üretilir", () => {
    const routes = buildSitemapPages(
      SITE,
      makeData({ companies: [], categories: [], cities: [], districts: [] }),
    ).map((p) => p.route);
    expect(routes).toHaveLength(7);
    expect(routes).toContain("/");
    expect(routes).toContain("/fiyatlar");
    expect(routes).not.toContain("/firma/oz-miras-kuyumculuk");
  });
});

describe("Faz 1: boş kategori noindex kuralı", () => {
  const EMPTY_CAT = { id: "cat-2", name: "Boş Kategori", slug: "bos-kategori", icon: "🏢" };

  it("yayında firması olmayan kategori noindex olur ama rota listede kalır", () => {
    // makeData(): cat-1'de yayın firması var → indexable; cat-2 boş → noindex.
    const pages = buildSitemapPages(SITE, makeData({ categories: [CATEGORY, EMPTY_CAT] }));
    const empty = pages.find((p) => p.route === "/kategori/bos-kategori");
    expect(empty).toBeDefined();
    expect(empty?.seo.noindex).toBe(true);
    // Dolu kategori etkilenmez
    expect(pages.find((p) => p.route === "/kategori/kuyumculuk")?.seo.noindex).toBeFalsy();
  });

  it("noindex kategori sitemap'ten çıkar; prerender listesi aynı kalır", () => {
    const pages = buildSitemapPages(SITE, makeData({ categories: [CATEGORY, EMPTY_CAT] }));
    const xml = renderSitemapXml(SITE, pages);
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
    // Sitemap = indexable subset: bos-kategori yok, kuyumculuk var
    expect(locs.some((l) => l.includes("/kategori/bos-kategori"))).toBe(false);
    expect(locs.some((l) => l.includes("/kategori/kuyumculuk"))).toBe(true);
    expect(locs).toHaveLength(indexablePages(pages).length);
    // Prerender listesi (pages) dosya üretmeye devam eder — rota silinmedi
    expect(pages.map((p) => p.route)).toContain("/kategori/bos-kategori");
  });

  it("sadece kategori sayfaları noindex olur; firma/şehir/sabit sayfalar etkilenmez", () => {
    const pages = buildSitemapPages(SITE, makeData({ categories: [CATEGORY, EMPTY_CAT] }));
    const noindexRoutes = pages.filter((p) => p.seo.noindex).map((p) => p.route);
    expect(noindexRoutes).toEqual(["/kategori/bos-kategori"]);
    for (const route of [
      "/",
      "/firmalar",
      "/firma/oz-miras-kuyumculuk",
      "/sehir/afyonkarahisar",
      "/sehir/afyonkarahisar/emirdag",
      "/iletisim",
      "/kategori/kuyumculuk",
    ]) {
      expect(pages.find((p) => p.route === route)?.seo.noindex).toBeFalsy();
    }
  });

  it("kategoride yalnız yayınlanmamış firma varsa da noindex (sadece published sayılır)", () => {
    const data = makeData();
    data.companies = data.companies.map((c) => ({ ...c, published: false }));
    const pages = buildSitemapPages(SITE, data);
    expect(pages.find((p) => p.route === "/kategori/kuyumculuk")?.seo.noindex).toBe(true);
    // Firma rotası zaten üretilmiyor (çift published filtresi korunur)
    expect(pages.map((p) => p.route)).not.toContain("/firma/oz-miras-kuyumculuk");
  });

  it("firma eklenince kategori otomatik indexable olur (firma published=true)", () => {
    // Boş → dolu geçiş: aynı kural, ters sonuç — 4F build hook'u bu durumda
    // yeniden build tetikler; burada kuralın tersine döndüğünü kanıtlar.
    const empty = buildSitemapPages(SITE, makeData({ companies: [], categories: [CATEGORY] }));
    expect(empty.find((p) => p.route === "/kategori/kuyumculuk")?.seo.noindex).toBe(true);
    const filled = buildSitemapPages(SITE, makeData({ categories: [CATEGORY] }));
    expect(filled.find((p) => p.route === "/kategori/kuyumculuk")?.seo.noindex).toBeFalsy();
  });
});

describe("lastmod — yalnız gerçek değişiklik sinyalinden", () => {
  it("firma sayfası lastmod'u firmanın updatedAt günüdür", () => {
    const pages = buildSitemapPages(SITE, makeData());
    const firm = pages.find((p) => p.route === "/firma/oz-miras-kuyumculuk");
    expect(firm?.seo.lastmod).toBe("2026-01-02");
  });

  it("liste sayfası lastmod'u üyelerin EN YENİ güncelleme günüdür", () => {
    const data = makeData();
    data.companies = [
      data.companies[0],
      {
        ...data.companies[0],
        id: "c-2",
        slug: "ikinci-firma",
        updatedAt: "2026-03-05T10:00:00Z",
      },
    ];
    const pages = buildSitemapPages(SITE, data);
    const byRoute = new Map(pages.map((p) => [p.route, p.seo]));
    expect(byRoute.get("/")?.lastmod).toBe("2026-03-05");
    expect(byRoute.get("/firmalar")?.lastmod).toBe("2026-03-05");
    expect(byRoute.get("/kategori/kuyumculuk")?.lastmod).toBe("2026-03-05");
    expect(byRoute.get("/sehir/afyonkarahisar")?.lastmod).toBe("2026-03-05");
    // İlçe: üyeler "Merkez" olduğu için Emirdağ listesinde firma yok → lastmod yok
    expect(byRoute.get("/sehir/afyonkarahisar/emirdag")?.lastmod).toBeUndefined();
    // Firma sayfaları kendi tarihlerini taşır
    expect(byRoute.get("/firma/oz-miras-kuyumculuk")?.lastmod).toBe("2026-01-02");
    expect(byRoute.get("/firma/ikinci-firma")?.lastmod).toBe("2026-03-05");
  });

  it("gerçek içerik verisi olmayan sayfalarda lastmod YOK (uydurma tarih yok)", () => {
    const pages = buildSitemapPages(SITE, makeData());
    const byRoute = new Map(pages.map((p) => [p.route, p.seo]));
    for (const route of ["/iletisim", "/fiyatlar", "/hakkimizda", "/kvkk", "/kullanim-kosullari"]) {
      expect(byRoute.get(route)?.lastmod, route).toBeUndefined();
    }
    // Geçersiz tarih → lastmod üretilmez
    const bad = makeData();
    bad.companies = [{ ...bad.companies[0], updatedAt: "" }];
    const firm = buildSitemapPages(SITE, bad).find((p) => p.route === "/firma/oz-miras-kuyumculuk");
    expect(firm?.seo.lastmod).toBeUndefined();
  });

  it("renderSitemapXml: lastmod yalnız varsa ve loc'den sonra yazılır", () => {
    const pages = buildSitemapPages(SITE, makeData());
    const xml = renderSitemapXml(SITE, pages);
    expect(xml).toContain("<lastmod>2026-01-02</lastmod>");
    // Her <url> bloğu: loc zorunlu, lastmod isteğe bağlı
    const blocks = xml.split("<url>").slice(1);
    expect(blocks.length).toBeGreaterThan(0);
    for (const block of blocks) {
      expect(block).toContain("<loc>");
      const locIndex = block.indexOf("<loc>");
      const lastmodIndex = block.indexOf("<lastmod>");
      if (lastmodIndex !== -1) expect(lastmodIndex).toBeGreaterThan(locIndex);
    }
    // Statik sayfa bloğunda lastmod yok
    const kvkk = blocks.find((b) => b.includes("/kvkk/"));
    expect(kvkk).toBeDefined();
    expect(kvkk).not.toContain("<lastmod>");
  });
});

describe("statik gövde — ilk HTML içeriği akışı", () => {
  it("firma rotası bodyHtml taşır (H1 + künye + bağlantılar)", () => {
    const pages = buildSitemapPages(SITE, makeData());
    const firm = pages.find((p) => p.route === "/firma/oz-miras-kuyumculuk");
    expect(firm?.seo.bodyHtml).toContain("<h1>Öz Miras Kuyumculuk</h1>");
    expect(firm?.seo.bodyHtml).toContain("Telefon: 0272 212 88 03");
    expect(firm?.seo.bodyHtml).toContain('href="/sehir/afyonkarahisar/"');
    expect(firm?.seo.bodyHtml).toContain('href="/kategori/kuyumculuk/"');
  });

  it("şehir/kategori listeleri firma profillerine bağlantı içerir (görev 8)", () => {
    const pages = buildSitemapPages(SITE, makeData());
    const byRoute = new Map(pages.map((p) => [p.route, p.seo]));
    expect(byRoute.get("/firmalar")?.bodyHtml).toContain('href="/firma/oz-miras-kuyumculuk/"');
    expect(byRoute.get("/kategori/kuyumculuk")?.bodyHtml).toContain(
      'href="/firma/oz-miras-kuyumculuk/"',
    );
    expect(byRoute.get("/sehir/afyonkarahisar")?.bodyHtml).toContain(
      'href="/firma/oz-miras-kuyumculuk/"',
    );
  });

  it("noindex kategori de statik gövde alır ama sitemap dışı kalır (mevcut davranış)", () => {
    const data = makeData();
    data.companies = [];
    const pages = buildSitemapPages(SITE, data);
    const cat = pages.find((p) => p.route === "/kategori/kuyumculuk");
    expect(cat?.seo.noindex).toBe(true);
    expect(cat?.seo.bodyHtml).toContain("<h1>Kuyumculuk — Firmalar</h1>");
    const xml = renderSitemapXml(SITE, pages);
    expect(xml).not.toContain("/kategori/kuyumculuk/");
  });
});
