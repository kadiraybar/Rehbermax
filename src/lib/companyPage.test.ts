import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  countCompanies,
  fetchCompaniesPage,
  fetchCompanyDistrictValues,
  fetchMatchingCompanies,
  foldCompanyQuery,
  matchCompanyCityIds,
} from "./dataSource";

/**
 * AŞAMA 4 — firma listesi sayfası: filtre/sıralama/sayfalama Supabase'de.
 *
 * `supabase` SAHTE kurulur; zincirlenen her çağrı (select/eq/is/not/or/order/
 * range) kayıt altına alınır, gövde sahte döner. Ağ yok.
 */
const mock = vi.hoisted(() => ({
  calls: [] as Array<{
    table: string;
    selectCount?: string;
    head: boolean;
    filters: string[];
    or: string | null;
    orders: string[];
    range: [number, number] | null;
  }>,
  rows: [] as Record<string, unknown>[],
  count: 0,
}));

vi.mock("./supabase", () => ({
  SUPABASE_URL: "http://localhost",
  SUPABASE_ANON_KEY: "test-key",
  isSupabaseConfigured: true,
  supabase: {
    from(table: string) {
      const state = {
        table,
        selectCount: undefined as string | undefined,
        head: false,
        filters: [] as string[],
        or: null as string | null,
        orders: [] as string[],
        range: null as [number, number] | null,
      };
      mock.calls.push(state);
      const q: Record<string, unknown> = {};
      const chain = () => q;
      q.select = (_cols: string, opts?: { count?: string; head?: boolean }) => {
        state.selectCount = opts?.count;
        state.head = Boolean(opts?.head);
        return q;
      };
      q.eq = (c: string, v: unknown) => {
        state.filters.push(`eq:${c}=${String(v)}`);
        return q;
      };
      q.is = (c: string, v: unknown) => {
        state.filters.push(`is:${c}=${String(v)}`);
        return q;
      };
      q.not = (c: string, op: string, v: unknown) => {
        state.filters.push(`not:${c}:${op}:${String(v)}`);
        return q;
      };
      q.gt = (c: string, v: unknown) => {
        state.filters.push(`gt:${c}=${String(v)}`);
        return q;
      };
      q.in = (c: string, v: readonly string[]) => {
        state.filters.push(`in:${c}=(${v.join(",")})`);
        return q;
      };
      q.or = (expr: string) => {
        state.or = expr;
        return q;
      };
      q.order = (col: string) => {
        state.orders.push(col);
        return q;
      };
      q.range = (from: number, to: number) => {
        state.range = [from, to];
        return q;
      };
      q.limit = chain;
      q.abortSignal = () => {
        if (state.head) return Promise.resolve({ data: null, error: null, count: mock.count });
        const [a, b] = state.range ?? [0, Math.max(0, mock.rows.length - 1)];
        return Promise.resolve({
          data: mock.rows.slice(a, b + 1),
          error: null,
          count: mock.count,
        });
      };
      return q;
    },
  },
}));

beforeEach(() => {
  mock.calls = [];
  mock.rows = [];
  mock.count = 0;
});

function last() {
  const call = mock.calls.at(-1);
  if (!call) throw new Error("sorgu yok");
  return call;
}

describe("foldCompanyQuery — arama girdisi katlaması", () => {
  it("Türkçe küçük harf + İ/ı → i uygular", () => {
    expect(foldCompanyQuery("İstanbul")).toBe("istanbul");
    expect(foldCompanyQuery("Isparta")).toBe("ısparta".replace("ı", "i"));
    expect(foldCompanyQuery("  ÇORUM  ")).toBe("çorum");
  });

  it("PostgREST or() gramerini bozan karakterleri temizler ve kısaltır", () => {
    expect(foldCompanyQuery('a,b(c)d"e*f%g_h')).toBe("a b c d e f g h");
    expect(foldCompanyQuery("x".repeat(200))).toHaveLength(64);
  });
});

describe("matchCompanyCityIds — şehir adı eşleşmesi", () => {
  const cities = [
    { id: "c-1", name: "İstanbul" },
    { id: "c-2", name: "İzmir" },
    { id: "c-3", name: "Ankara" },
  ];

  it("arama metni şehir adıyla eşleşirse o id'leri döner", () => {
    expect(matchCompanyCityIds("istan", cities)).toEqual(["c-1"]);
    expect(matchCompanyCityIds("İST", cities)).toEqual(["c-1"]);
    expect(matchCompanyCityIds("iz", cities)).toEqual(["c-2"]);
    expect(matchCompanyCityIds("ank", cities)).toEqual(["c-3"]);
  });

  it("boş arama veya eşleşme yoksa boş döner", () => {
    expect(matchCompanyCityIds("   ", cities)).toEqual([]);
    expect(matchCompanyCityIds("yok", cities)).toEqual([]);
  });
});

describe("fetchCompaniesPage — sayfalama ve filtreler", () => {
  it("sayfa aralığını 0 tabanlı hesaplar ve kararlı sıralama uygular", async () => {
    await fetchCompaniesPage({}, 3, 100);
    expect(last().range).toEqual([200, 299]);
    expect(last().orders).toEqual(["featured", "name", "id"]);

    mock.calls = [];
    await fetchCompaniesPage({}, 1, 100);
    expect(last().range).toEqual([0, 99]);
  });

  it("count yalnız withCount isteğinde istenir (sayfa geçişinde tekrar sorulmaz)", async () => {
    await fetchCompaniesPage({}, 1, 100, { withCount: true });
    expect(last().selectCount).toBe("exact");
    mock.calls = [];
    await fetchCompaniesPage({}, 2, 100);
    expect(last().selectCount).toBeUndefined();
  });

  it("durum filtresi arşiv kaydını ayrı ele alır", async () => {
    await fetchCompaniesPage({ status: "archived" }, 1, 100);
    expect(last().filters).toContain("not:archived_at:is:null");

    mock.calls = [];
    await fetchCompaniesPage({ status: "all" }, 1, 100);
    expect(last().filters).toContain("is:archived_at=null");
    expect(last().filters).not.toContain("eq:published=true");

    mock.calls = [];
    await fetchCompaniesPage({ status: "published" }, 1, 100);
    expect(last().filters).toContain("eq:published=true");

    mock.calls = [];
    await fetchCompaniesPage({ status: "unpublished" }, 1, 100);
    expect(last().filters).toContain("eq:published=false");
  });

  it("kategori/şehir/ilçe birebir uygulanır", async () => {
    await fetchCompaniesPage(
      { categoryId: "cat-9", cityId: "city-4", district: "Merkez" },
      1,
      100,
    );
    expect(last().filters).toEqual([
      "is:archived_at=null",
      "eq:category_id=cat-9",
      "eq:city_id=city-4",
      "eq:district=Merkez",
    ]);
  });

  it("arama ilike or() olarak yazılır; Türkçe varyantlar ve şehir id'leri eklenir", async () => {
    await fetchCompaniesPage({ q: "kuafor" }, 1, 100, { cityIds: ["c-1"] });
    const or = last().or ?? "";
    expect(or).toContain("name.ilike.*kuafor*");
    expect(or).toContain("address.ilike.*kuafor*");
    expect(or).toContain("city_id.in.(c-1)");

    mock.calls = [];
    await fetchCompaniesPage({ q: "tırt" }, 1, 100); // tek 'i' → 4 varyant
    const variants = (last().or ?? "").match(/name\.ilike\.\*[^*]+\*/g) ?? [];
    expect(new Set(variants).size).toBe(4); // taban + 3 'i' varyantı
    expect(variants.some((v) => v.includes("*tırt*"))).toBe(true); // ı → i katlaması
    expect(variants.some((v) => v.includes("*tİrt*"))).toBe(true);
  });

  it("gövde satırları Company'ye çevrilir", async () => {
    mock.rows = [
      {
        id: "1",
        name: "Firma",
        slug: "firma",
        category_id: "c",
        city_id: "y",
        district: "Merkez",
        address: "Adres",
        phone: "0500",
        socials: {},
        description: "",
        images: [],
        hours: {},
        featured: false,
        published: true,
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      },
    ];
    const page = await fetchCompaniesPage({}, 1, 100);
    expect(page.rows).toHaveLength(1);
    expect(page.rows[0].name).toBe("Firma");
    expect(page.total).toBeNull();
  });
});

describe("countCompanies / fetchMatchingCompanies", () => {
  it("sayaç gövdesiz (head) + exact istekle gelir", async () => {
    mock.count = 42;
    const n = await countCompanies({ status: "all" });
    expect(n).toBe(42);
    expect(last().head).toBe(true);
    expect(last().selectCount).toBe("exact");
    expect(mock.calls).toHaveLength(1);
  });

  it("eşleşen tüm firmalar sayfalı çekilir (sayfa boyu dolunca devam)", async () => {
    const big = Array.from({ length: 1000 }, (_, i) => ({
      id: String(i),
      name: `F${i}`,
      slug: `f${i}`,
      category_id: "c",
      city_id: "y",
      district: "Merkez",
      address: "",
      phone: "",
      socials: {},
      description: "",
      images: [],
      hours: {},
      featured: false,
      published: false,
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    }));
    mock.rows = big;
    const all = await fetchMatchingCompanies({ status: "unpublished" });
    expect(all).toHaveLength(1000);
    // İlk sayfa 1000 doldu → boş ikinci tur ile durur (1000'in katı = sınır).
    expect(mock.calls).toHaveLength(2);
    expect(mock.calls[1].range).toEqual([1000, 1999]);
  });

  it("ilçe değerleri yalnız ilçe kolonunu, sayfalı okur", async () => {
    mock.rows = [{ district: "Merkez" }, { district: "Yeni" }, { district: "" }];
    const values = await fetchCompanyDistrictValues("city-1");
    expect(values).toEqual(["Merkez", "Yeni"]);
    expect(last().filters).toContain("eq:city_id=city-1");
    expect(last().range).toEqual([0, 999]);
  });
});
