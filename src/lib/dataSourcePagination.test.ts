import { beforeEach, describe, expect, it, vi } from "vitest";
import { ANON_PUBLIC_TABLES, fetchCompanySummaries, loadSnapshot } from "./dataSource";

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
  /** Her isteğin uygulanan `ORDER BY` kolonları (kararlı sayfalama kontrolü). */
  orderCalls: [] as Array<{ table: string; cols: string[] }>,
  /**
   * Canlı yazım simülasyonu — yalnız `liveTable` tablosunda uygulanır:
   *  - grow: yanıt (ve count) üretildikten SONRA satır ekler (INSERT).
   *    "once" = yalnız ilk istekten sonra; "always" = her istekten sonra.
   *    `growAt` verilirse satır o indise sıkıştırılır (sayfa sınırı testleri).
   *  - shrink: aynı anda satır siler (DELETE) — okunmamış satır kaybı yaratır.
   */
  liveTable: "companies",
  grow: null as null | "once" | "always",
  growAt: null as number | null,
  grown: new Set<string>(),
  shrink: null as null | "once" | "always",
  shrunk: new Set<string>(),
}));

vi.mock("./supabase", () => ({
  SUPABASE_URL: "http://localhost",
  SUPABASE_ANON_KEY: "test-key",
  isSupabaseConfigured: true,
  supabase: {
    from(table: string) {
      let from = 0;
      let to = 999;
      let orderCols: string[] = [];
      type MockQuery = {
        select: () => MockQuery;
        order: (col: string, opts?: { ascending?: boolean }) => MockQuery;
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
        order(col: string) {
          orderCols.push(col);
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
          mock.orderCalls.push({ table, cols: [...orderCols] });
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
          // Canlı yazım simülasyonu: yanıt (ve count) üretildikten sonra
          // eklenir/silinir — gerçek PostgREST davranışı (exact count bayatlar).
          if (table === mock.liveTable) {
            const shouldGrow =
              mock.grow === "always" ||
              (mock.grow === "once" && !mock.grown.has(table) && requestIndex === 0);
            if (shouldGrow) {
              mock.grown.add(table);
              const arr = (mock.rows[table] ??= []);
              const row = { ...companyRow(arr.length) };
              if (mock.growAt !== null) arr.splice(mock.growAt, 0, row);
              else arr.push(row);
            }
            const shouldShrink =
              mock.shrink === "always" ||
              (mock.shrink === "once" && !mock.shrunk.has(table) && requestIndex === 0);
            if (shouldShrink) {
              mock.shrunk.add(table);
              (mock.rows[table] ?? []).pop();
            }
          }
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
    mock.orderCalls = [];
    mock.grow = null;
    mock.growAt = null;
    mock.grown.clear();
    mock.shrink = null;
    mock.shrunk.clear();
  });

  it("999 kayıt tek sayfada gelir", async () => {
    const { companies, calls } = await anonCompanies(999);
    expect(companies).toHaveLength(999);
    expect(calls).toEqual([{ from: 0, to: 999 }]);
  });

  it("tam 1000 kayıtta tavan koruması tek ek istek doğrular", async () => {
    const { companies, calls } = await anonCompanies(1000);
    expect(companies).toHaveLength(1000);
    expect(calls).toEqual([
      { from: 0, to: 999 },
      { from: 1000, to: 1999 }, // tavan doldu → kuyruk boş mu?
    ]);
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

  it("tam 2000 kayıtta tavan koruması kuyruğu doğrular (ek istek)", async () => {
    const { companies, calls } = await anonCompanies(2000);
    expect(companies).toHaveLength(2000);
    expect(calls).toEqual([
      { from: 0, to: 999 },
      { from: 1000, to: 1999 },
      { from: 2000, to: 2999 }, // tavan doldu → kuyruk boş mu?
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

  it("tüm sayfalama sorguları kararlı sıralama uygular (id yoksa PK çapası)", async () => {
    mock.rows.companies = companyRows(3);
    await loadSnapshot(); // session: tüm tablolar sıralı okunur
    const byTable = new Map(mock.orderCalls.map((o) => [o.table, o.cols]));
    expect(byTable.get("companies")).toEqual(["id"]);
    expect(byTable.get("sales")).toEqual(["id"]);
    // `id` OLMAYAN kaynaklar birincil anahtarıyla sıralanır:
    expect(byTable.get("city_districts")).toEqual(["city_id", "district"]);
    expect(byTable.get("company_engagement_counters")).toEqual(["company_id", "kind"]);
    expect(byTable.get("teams_overview")).toEqual(["team_id"]);
    // Çağrılan HER tablo sıralı okundu — ordersız istek yok.
    for (const c of mock.calls) {
      expect(byTable.get(c.table)?.length ?? 0, c.table).toBeGreaterThan(0);
    }
  });

  /* ---- CANLI YAZIM: INSERT büyümedir, hata değildir ---- */

  it("okuma sırasında INSERT: ilk deneme tamamlanır, kayıp/yinelenme yok", async () => {
    mock.rows.companies = companyRows(1001);
    mock.grow = "once"; // ilk sayfa count aldıktan SONRA 1 satır ekler
    const { db } = await loadSnapshot({ scope: "anon" });
    // 1002/1001 → büyüme hata değil: yeniden deneme yapılmadan başarı.
    expect(db.companies).toHaveLength(1002);
    expect(new Set(db.companies.map((c) => c.id)).size).toBe(1002);
    expect(companyCalls()).toHaveLength(2); // 2 sayfa, TEK deneme
  });

  it("INSERT her istekte sürse bile ilk deneme tamamlanır", async () => {
    mock.rows.companies = companyRows(1001);
    mock.grow = "always";
    const { db } = await loadSnapshot({ scope: "anon" });
    // 1001 orijinal + ilk turda eklenen 1 yeni satır; sonradan eklenenler
    // okuma penceresine girmez (tutarlı snapshot).
    expect(new Set(db.companies.map((c) => c.id)).size).toBe(1002);
    expect(companyCalls()).toHaveLength(2); // hata/ retry yok
  });

  it("sayfa sınırına INSERT: orijinal kayıtların hiçbiri atlanmaz", async () => {
    // N=1500, 2. sayfa [1000-1999]. İlk sayfadan SONRA sınırın başına
    // (index 1000) yeni satır sıkıştırılır → doğrudan 2. sayfaya düşer.
    mock.rows.companies = companyRows(1500);
    mock.grow = "once";
    mock.growAt = 1000;
    const { db } = await loadSnapshot({ scope: "anon" });
    const ids = new Set(db.companies.map((c) => c.id));
    expect(ids.size).toBe(1501);
    for (let i = 0; i < 1500; i++) expect(ids.has(`c-${i}`)).toBe(true); // kayıp yok
    expect(ids.has("c-1500")).toBe(true); // yeni satır da geldi
    expect(companyCalls()).toHaveLength(2); // tek deneme
  });

  it("INSERT sayfayı kaydırınca yinelenen tekilleşir, orijinal kayıp olmaz", async () => {
    // N=1500, index 500'e INSERT: 2. sayfa 1 satır kaymış başlar → sınır
    // satırı (c-999) yinelenir (tekilleşir); yeni satır bu turda görünmez.
    mock.rows.companies = companyRows(1500);
    mock.grow = "once";
    mock.growAt = 500;
    const { db } = await loadSnapshot({ scope: "anon" });
    const ids = new Set(db.companies.map((c) => c.id));
    // toplanan == toplam (1500) → yeniden denemesiz başarı; orijinal 1500'ün
    // tamamı var, eşzamanlı yeni satır yok — kısmi veri değil, tutarlı snapshot.
    expect(ids).toEqual(new Set(companyRows(1500).map((r) => r.id as string)));
    expect(companyCalls()).toHaveLength(2);
  });

  it("tam sayı tabloda INSERT kuyruğu tavan korumasıyla okunur", async () => {
    // N=2000 (tavan tam dolu). 2. sayfadan SONRA ortaya (index 1500) INSERT:
    // planlanmış aralıklar orijinal c-1999'u kaçırır → ek kuyruk sayfası
    // onu kurtarır (atlamasızlık).
    mock.rows.companies = companyRows(2000);
    mock.grow = "once";
    mock.growAt = 1500;
    const { db } = await loadSnapshot({ scope: "anon" });
    const ids = new Set(db.companies.map((c) => c.id));
    expect(ids.size).toBe(2001);
    expect(ids.has("c-1999")).toBe(true); // kuyruğa kaçan orijinal kurtarıldı
    expect(ids.has("c-2000")).toBe(true); // yeni satır da geldi
    expect(companyCalls()).toEqual([
      { from: 0, to: 999 },
      { from: 1000, to: 1999 },
      { from: 2000, to: 2999 }, // tavan koruması
    ]);
  });

  /* ---- EKSİK YANIT: silme/ kırpma → bir kez yeniden dene, sonra sert hata ---- */

  it("eksik yanıt bir kez baştan denenir; ikinci deneme düzelirse kayıp olmaz", async () => {
    mock.rows.companies = companyRows(1001);
    mock.shrink = "once"; // ilk sayfadan SONRA okunmamış 1 satır silinir
    const { db } = await loadSnapshot({ scope: "anon" });
    expect(db.companies).toHaveLength(1000); // kalan kayıtlar eksiksiz
    expect(companyCalls()).toHaveLength(4); // 2 sayfa × 2 deneme
  });

  it("her denemede eksiklik varsa sert hata döner (deneme 2 işaretli)", async () => {
    mock.rows.companies = companyRows(2500); // 3 sayfa: her denemede okunmamış satır kalır
    mock.shrink = "always";
    // Kısmi satır asla başarı sayılmaz; hata hangi denemenin düştüğünü söyler.
    await expect(loadSnapshot()).rejects.toThrow(/companies: .*\(\d+\/\d+\) — deneme 2/);
    expect(companyCalls()).toHaveLength(6); // 3 sayfa × 2 deneme
  });

  /* ---- ÖLÇEK: 20 bin+ kayıt ---- */

  it("20 bin+ kayıt (20.666) tek turda eksiksiz sayfalanır", async () => {
    mock.rows.companies = companyRows(20666);
    const { db } = await loadSnapshot({ scope: "anon" });
    expect(db.companies).toHaveLength(20666);
    expect(new Set(db.companies.map((c) => c.id)).size).toBe(20666);
    const calls = companyCalls();
    expect(calls).toHaveLength(21); // 1 ilk + 20 sayfa (6'lı 4 tur)
    expect(calls[0]).toEqual({ from: 0, to: 999 });
    expect(calls.at(-1)).toEqual({ from: 20000, to: 20999 });
  });

  it("20 bin+ kayıtta okuma sırasında INSERT: eksiksiz, tek deneme", async () => {
    mock.rows.companies = companyRows(20666);
    mock.grow = "once";
    const { db } = await loadSnapshot({ scope: "anon" });
    const ids = new Set(db.companies.map((c) => c.id));
    expect(ids.size).toBe(20667); // 20.666 orijinal + 1 yeni
    expect(ids.has("c-20665")).toBe(true); // kuyruk dahil orijinal kayıp yok
    expect(ids.has("c-20666")).toBe(true);
    expect(companyCalls()).toHaveLength(21); // yeniden deneme yok (büyüme = başarı)
  });
});

/* ============ fetchCompanySummaries — aynı doğrulama ============ */

describe("fetchCompanySummaries — canlı yazım toleransı", () => {
  beforeEach(() => {
    mock.rows = {};
    mock.pages = {};
    mock.fail = { table: "", request: -1 };
    mock.calls = [];
    mock.orderCalls = [];
    mock.grow = null;
    mock.growAt = null;
    mock.grown.clear();
    mock.shrink = null;
    mock.shrunk.clear();
  });

  it("INSERT ile büyüyen tablo ilk denemede tamamlanır (yeniden deneme yok)", async () => {
    mock.rows.companies = companyRows(1001);
    mock.grow = "once";
    const rows = await fetchCompanySummaries();
    expect(rows).toHaveLength(1002);
    expect(new Set(rows.map((r) => r.id)).size).toBe(1002);
    expect(companyCalls()).toHaveLength(2); // tek deneme
  });

  it("eksik yanıt bir kez baştan denenir", async () => {
    mock.rows.companies = companyRows(1001);
    mock.shrink = "once";
    const rows = await fetchCompanySummaries();
    expect(rows).toHaveLength(1000);
    expect(companyCalls()).toHaveLength(4); // 2 sayfa × 2 deneme
  });

  it("her denemede eksiklik varsa deneme 2 işaretli sert hata", async () => {
    mock.rows.companies = companyRows(2500);
    mock.shrink = "always";
    await expect(fetchCompanySummaries()).rejects.toThrow(
      /companies: .*\(\d+\/\d+\) — deneme 2/,
    );
    expect(companyCalls()).toHaveLength(6);
  });

  it("tavan koruması: tam sayı tabloda INSERT kuyruğu okunur", async () => {
    mock.rows.companies = companyRows(2000);
    mock.grow = "once";
    mock.growAt = 1500;
    const rows = await fetchCompanySummaries();
    expect(rows).toHaveLength(2001);
    expect(new Set(rows.map((r) => r.id)).size).toBe(2001);
    expect(companyCalls()).toHaveLength(3); // 2 planlı + kuyruk
  });
});
