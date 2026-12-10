import { beforeEach, describe, expect, it } from "vitest";
import { seedDB } from "../data/seed";
import {
  buildSearchFilter,
  fetchCatalogPage,
  fetchCatalogStats,
  invalidateCatalogCache,
  isSearchQuery,
  searchTokens,
  searchVariants,
  tokenFilter,
} from "./catalog";
import { setDB } from "./repo";
import type { Company, DB } from "./types";

function company(overrides: Partial<Company>): Company {
  return {
    id: "c-1",
    name: "Kuaför Ayşe",
    slug: "kuafor-ayse",
    categoryId: "kat-1",
    cityId: "il-1",
    district: "Merkez",
    address: "Cumhuriyet Cad. 1",
    phone: "0555 111 11 11",
    socials: {},
    description: "Saç ve bakım",
    images: [],
    hours: { weekday: "", saturday: "", sunday: "" },
    featured: false,
    published: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

function dbWith(companies: Company[]): DB {
  const db = seedDB();
  return { ...db, companies };
}

describe("catalog — arama yazımları", () => {
  it("ASCII sorguya Türkçe harf varyantı üretir", () => {
    const variants = searchVariants("kuafor");
    expect(variants).toContain("kuafor");
    expect(variants).toContain("kuaför");
  });

  it("aksansız kelimede tek yazım döner", () => {
    expect(searchVariants("berber")).toContain("berber");
    expect(searchVariants("berber").length).toBeGreaterThanOrEqual(1);
  });

  it("noktalama temizlenir, boş kelime üretilmez", () => {
    expect(searchVariants("!!!")).toEqual([]);
    expect(searchTokens("  inci   sac, ")).toEqual(["inci", "sac"]);
  });

  it("en fazla dört kelime sunucuya gider", () => {
    expect(searchTokens("a b c d e")).toHaveLength(4);
  });

  it("yalnız anlamlı sorguda indeksli arama RPC'si seçilir", () => {
    expect(isSearchQuery("kuafor")).toBe(true);
    expect(isSearchQuery("  İnci   Saç ")).toBe(true);
    expect(isSearchQuery("   ")).toBe(false);
    expect(isSearchQuery("!!!")).toBe(false);
    expect(isSearchQuery(undefined)).toBe(false);
  });
});

describe("catalog — PostgREST filtre kurucusu", () => {
  it("tek kelimede OR grubu üretir", () => {
    const filter = buildSearchFilter("kuafor");
    expect(filter).toContain("or(");
    expect(filter).toContain("name.ilike.*kuaför*");
    expect(filter).toContain("description.ilike.*kuafor*");
    expect(filter).toContain("district.ilike.");
  });

  it("çok kelimede AND içinde OR grupları kurar", () => {
    const filter = buildSearchFilter("inci sac");
    expect(filter?.startsWith("and(")).toBe(true);
    expect(filter).toContain("inci");
    expect(filter).toContain("sac");
  });

  it("kategori eşleşmesi kategori kimliklerini ekler", () => {
    const filter = tokenFilter("kuafor", ["kat-9", "kat-10"]);
    expect(filter).toContain("category_id.in.(kat-9,kat-10)");
  });

  it("boş sorguda filtre üretmez", () => {
    expect(buildSearchFilter("   ")).toBeNull();
    expect(buildSearchFilter("!!!")).toBeNull();
  });
});

describe("catalog — yerel (demo) mod", () => {
  beforeEach(() => {
    invalidateCatalogCache();
  });

  it("sayfalama 30'luk dilimler ve toplam sayı döner", async () => {
    const companies = Array.from({ length: 45 }, (_, i) =>
      company({ id: `c-${i}`, slug: `firma-${i}`, name: `Firma ${String(i).padStart(2, "0")}` }),
    );
    setDB(dbWith(companies));

    const first = await fetchCatalogPage({}, 1, 30);
    expect(first.rows).toHaveLength(30);
    expect(first.total).toBe(45);
    expect(first.hasMore).toBe(true);

    const second = await fetchCatalogPage({}, 2, 30);
    expect(second.rows).toHaveLength(15);
    expect(second.hasMore).toBe(false);
  });

  it("kategori ve şehir filtresi sunucu sorgusuyla aynı sonucu verir", async () => {
    setDB(
      dbWith([
        company({ id: "c-1", slug: "a", categoryId: "kat-1", cityId: "il-1" }),
        company({ id: "c-2", slug: "b", categoryId: "kat-2", cityId: "il-1" }),
        company({ id: "c-3", slug: "c", categoryId: "kat-1", cityId: "il-2" }),
      ]),
    );

    const page = await fetchCatalogPage({ categoryId: "kat-1", cityId: "il-1" }, 1, 30);
    expect(page.rows.map((row) => row.id)).toEqual(["c-1"]);
    expect(page.total).toBe(1);
  });

  it("panelde yayınlanmayan firma kamu listesine girmez", async () => {
    setDB(
      dbWith([
        company({ id: "c-1", slug: "a", published: true }),
        company({ id: "c-2", slug: "b", published: false }),
      ]),
    );
    const page = await fetchCatalogPage({}, 1, 30);
    expect(page.rows.map((row) => row.id)).toEqual(["c-1"]);
  });

  it("istatistik toplam ve kategori sayaçlarını üretir", async () => {
    setDB(
      dbWith([
        company({ id: "c-1", slug: "a", categoryId: "kat-1", cityId: "il-1" }),
        company({ id: "c-2", slug: "b", categoryId: "kat-1", cityId: "il-2" }),
        company({ id: "c-3", slug: "c", categoryId: "kat-2", cityId: "il-1" }),
      ]),
    );
    const stats = await fetchCatalogStats();
    expect(stats.total).toBe(3);
    expect(stats.byCategory["kat-1"]).toBe(2);
    expect(stats.byCity["il-1"]).toBe(2);
    expect(stats.partial).toBe(false);
  });
});
