import { beforeEach, describe, expect, it, vi } from "vitest";
import { ANON_PUBLIC_TABLES, loadSnapshot } from "./dataSource";

/**
 * Snapshot sayfalaması — Supabase PostgREST 1000 satır sınırı.
 *
 * `supabase` sahte kurulur; her tablo için satırlar `Range` dilimleriyle
 * döndürülür (isteğe bağlı hazır sayfalar / hata enjeksiyonu). Ağ yok.
 */
const mock = vi.hoisted(() => ({
  rows: {} as Record<string, Record<string, unknown>[]>,
  pages: {} as Record<string, Record<string, unknown>[][]>,
  fail: { table: "", request: -1 },
  calls: [] as Array<{ table: string; from: number; to: number }>,
}));

vi.mock("./supabase", () => ({
  SUPABASE_URL: "http://localhost",
  SUPABASE_ANON_KEY: "test-key",
  isSupabaseConfigured: true,
  supabase: {
    from(table: string) {
      let from = 0;
      let to = 999;
      type MockQuery = {
        select: () => MockQuery;
        range: (nextFrom: number, nextTo: number) => MockQuery;
        abortSignal: () => Promise<{
          data: Record<string, unknown>[] | null;
          error: { message: string } | null;
          count?: number;
        }>;
      };
      const query: MockQuery = {
        select() {
          return query;
        },
        range(nextFrom: number, nextTo: number) {
          from = nextFrom;
          to = nextTo;
          return query;
        },
        abortSignal() {
          const requestIndex = mock.calls.filter((c) => c.table === table).length;
          mock.calls.push({ table, from, to });
          if (mock.fail.table === table && mock.fail.request === requestIndex) {
            return Promise.resolve({ data: null, error: { message: "boom" } });
          }
          const paged = mock.pages[table];
          const data = paged
            ? (paged[requestIndex] ?? [])
            : (mock.rows[table] ?? []).slice(from, to + 1);
          // Hazır sayfa senaryolarında toplam bilinmez; dilimli modda gerçek
          // PostgREST gibi `count: exact` döner.
          const count = paged ? undefined : (mock.rows[table] ?? []).length;
          return Promise.resolve({ data, error: null, count });
        },
      };
      return query;
    },
  },
}));

function companyRow(index: number): Record<string, unknown> {
  return {
    id: `c-${index}`,
    name: `Firma ${index}`,
    slug: `firma-${index}`,
    published: true,
    hours: {},
    socials: {},
    images: [],
  };
}

function companyRows(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) => companyRow(i));
}

function companyCalls(): Array<{ from: number; to: number }> {
  return mock.calls.filter((c) => c.table === "companies").map(({ from, to }) => ({ from, to }));
}

async function anonCompanies(count: number) {
  mock.rows.companies = companyRows(count);
  const { db } = await loadSnapshot({ scope: "anon" });
  return { companies: db.companies, calls: companyCalls() };
}

describe("loadSnapshot sayfalama (1000 satır sınırı)", () => {
  beforeEach(() => {
    mock.rows = {};
    mock.pages = {};
    mock.fail = { table: "", request: -1 };
    mock.calls = [];
  });

  it("999 kayıt tek sayfada gelir", async () => {
    const { companies, calls } = await anonCompanies(999);
    expect(companies).toHaveLength(999);
    expect(calls).toEqual([{ from: 0, to: 999 }]);
  });

  it("tam 1000 kayıt tek sayfada gelir", async () => {
    const { companies, calls } = await anonCompanies(1000);
    expect(companies).toHaveLength(1000);
    expect(calls).toEqual([{ from: 0, to: 999 }]);
  });

  it("1001 kayıt iki sayfada eksiksiz birleşir", async () => {
    const { companies, calls } = await anonCompanies(1001);
    expect(companies).toHaveLength(1001);
    expect(calls).toEqual([
      { from: 0, to: 999 },
      { from: 1000, to: 1999 },
    ]);
  });

  it("1068 kayıt iki sayfada tamamlanır (son sayfa eksik)", async () => {
    const { companies, calls } = await anonCompanies(1068);
    expect(companies).toHaveLength(1068);
    expect(new Set(companies.map((c) => c.id)).size).toBe(1068);
    expect(calls).toEqual([
      { from: 0, to: 999 },
      { from: 1000, to: 1999 },
    ]);
  });

  it("tam 2000 kayıt iki sayfada biter (fazladan istek yok)", async () => {
    const { companies, calls } = await anonCompanies(2000);
    expect(companies).toHaveLength(2000);
    expect(calls).toEqual([
      { from: 0, to: 999 },
      { from: 1000, to: 1999 },
    ]);
  });

  it("2001 kayıt üç sayfada eksiksiz birleşir", async () => {
    const { companies, calls } = await anonCompanies(2001);
    expect(companies).toHaveLength(2001);
    expect(calls).toEqual([
      { from: 0, to: 999 },
      { from: 1000, to: 1999 },
      { from: 2000, to: 2999 },
    ]);
  });

  it("ikinci sayfa hata verirse eksik firma listesi başarı olarak sunulmaz", async () => {
    mock.rows.companies = companyRows(1500);
    mock.fail = { table: "companies", request: 1 };

    // Panel (session): kritik hata fırlatır.
    await expect(loadSnapshot()).rejects.toThrow(/companies: boom/);

    // Anon: mevcut tolerans korunur — tablo boş kalır, ilk sayfa 1000 satırı
    // kısmi başarı olarak yazılmaz.
    mock.calls = [];
    const { db } = await loadSnapshot({ scope: "anon" });
    expect(db.companies).toEqual([]);
  });

  it("sayfalar arasında yinelenen kayıtları tekilleştirir", async () => {
    const firstPage = companyRows(1000);
    const duplicate = firstPage[999];
    const extra = companyRow(1000);
    mock.pages.companies = [firstPage, [duplicate, extra]];

    const { db } = await loadSnapshot({ scope: "anon" });
    expect(db.companies).toHaveLength(1001);
    expect(new Set(db.companies.map((c) => c.id)).size).toBe(1001);
    expect(db.companies.at(-1)?.id).toBe("c-1000");
  });

  it("anon ve admin kapsamı aynı sayfalamayı kullanır; tablo kapsamları korunur", async () => {
    mock.rows.companies = companyRows(1068);

    const anon = await loadSnapshot({ scope: "anon" });
    const anonTables = new Set(mock.calls.map((c) => c.table));
    expect(anon.db.companies).toHaveLength(1068);
    expect(anonTables.has("sales")).toBe(false);
    for (const table of ANON_PUBLIC_TABLES) expect(anonTables.has(table)).toBe(true);

    mock.calls = [];
    const admin = await loadSnapshot();
    const adminTables = new Set(mock.calls.map((c) => c.table));
    expect(admin.db.companies).toHaveLength(1068);
    expect(adminTables.has("sales")).toBe(true);
    expect(adminTables.has("teams_overview")).toBe(true);
  });
});
