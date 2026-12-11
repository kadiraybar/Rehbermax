import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Sale } from "./types";

/**
 * AŞAMA 3 — kısmi yükleme omurgası.
 *
 * Supabase istemcisi SAHTE kurulur (yazım yalnız kayıt altına alınır);
 * dataSource'ın boşDB/snapshotTables gerçeği KORUNUR, yalnız loadSnapshot
 * yönlendirilir. Doğrulananlar:
 *  - anon boot + oturum çekirdeği arasında MÜKERRER indirme yok,
 *  - cities/city_districts birlikte eksik sayılır (tek alan, çift tablo),
 *  - ensureTables önce flush eder, yalnız eksik tabloları çeker, tekrar sormaz,
 *  - kısmi uygulama cache ↔ baseline'i birlikte günceller: flush silme üretmez,
 *    yerel silme sunucuya silme olarak yansır (baseline satırı içerir),
 *  - rol değişiminde çekirdek dışı her şey boşalır (eski RLS verisi taşınmaz).
 */
const h = vi.hoisted(() => ({
  loadCalls: [] as string[][],
  order: [] as string[],
  writes: [] as Array<Record<string, unknown>>,
  sales: [] as Sale[],
}));

vi.mock("./supabase", () => ({
  isSupabaseConfigured: true,
  supabase: {
    from(table: string) {
      return {
        upsert(rows: unknown[]) {
          h.writes.push({ op: "upsert", table, rows });
          return Promise.resolve({ error: null });
        },
        delete() {
          return {
            in(_column: string, ids: unknown[]) {
              h.writes.push({ op: "delete", table, ids });
              return Promise.resolve({ error: null });
            },
            match(row: unknown) {
              h.writes.push({ op: "delete", table, match: row });
              return Promise.resolve({ error: null });
            },
          };
        },
        update(_values: unknown) {
          return {
            eq() {
              return {
                select() {
                  return {
                    maybeSingle: async () => ({ data: { id: 1 }, error: null }),
                  };
                },
              };
            },
          };
        },
      };
    },
  },
}));

vi.mock("./dataSource", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./dataSource")>();
  return {
    ...actual,
    // Gerçek flush süzülür (doFlush/syncSnapshot gerçek çalışır) + sıra kaydı.
    flushNow: vi.fn(async () => {
      h.order.push("flush");
      await actual.flushNow();
    }),
    loadSnapshot: vi.fn(async (opts?: { tables?: readonly string[] }) => {
      h.order.push("load");
      const tables = [...(opts?.tables ?? [])];
      h.loadCalls.push(tables);
      const db = actual.emptyDB();
      if (tables.includes("sales")) db.sales = h.sales;
      return { db, tables };
    }),
  };
});

import { applyCoreSnapshot, applyRemoteChanges, applySnapshot, ensureTables, getDB, missingTables, setCompanyWindow } from "./repo";
import { emptyDB, flushNow, PANEL_CORE_TABLES, SESSION_CORE_TABLES } from "./dataSource";
import type { Company } from "./types";

const ANON4 = ["categories", "cities", "city_districts", "app_settings"];

function sale(id: string): Sale {
  return {
    id,
    companyId: "comp-1",
    channel: "dogrudan",
    amount: 1000,
    status: "odendi",
    createdAt: "2026-01-01T00:00:00.000Z",
  };
}

beforeEach(() => {
  h.loadCalls = [];
  h.order = [];
  h.writes = [];
  h.sales = [];
  // Sıfır durum: cache boş, yüklü küme boş, baseline cache ile eşit.
  applySnapshot(emptyDB(), []);
});

describe("kısmi yükleme — eksik tablo hesabı", () => {
  it("anon boot sonrası oturum çekirdeği yalnız eksik tabloları ister (mükerrer yok)", () => {
    applySnapshot(emptyDB(), ANON4);
    // Katalog anon'dan geldi → oturum çekirdeği yalnız rol duyarlı tablolar.
    // Aşama 4: companies çekirdekten çıktı — rota kapısı gerektiğinde ister.
    expect(missingTables(PANEL_CORE_TABLES)).toEqual(["leads", "sales_reps"]);
    expect(missingTables(PANEL_CORE_TABLES)).not.toContain("categories");
    expect(missingTables(PANEL_CORE_TABLES)).not.toContain("cities");
    expect(missingTables(PANEL_CORE_TABLES)).not.toContain("app_settings");
    expect(missingTables(PANEL_CORE_TABLES)).not.toContain("companies");
    expect(missingTables(["companies"])).toEqual(["companies"]);
  });

  it("şehir birimi: ilçe eksikse şehirle birlikte yeniden okunur", () => {
    applySnapshot(emptyDB(), ["cities"]);
    expect(missingTables(["city_districts"])).toEqual(["cities", "city_districts"]);
    expect(missingTables(["cities"])).toEqual(["cities", "city_districts"]);
    applySnapshot(emptyDB(), ["cities", "city_districts"]);
    expect(missingTables(["cities"])).toEqual([]);
  });

  it("bilinmeyen tablo adı tekil birim sayılır (yüklü değilse eksik)", () => {
    applySnapshot(emptyDB(), ANON4);
    expect(missingTables(["olmayan_tablo"])).toEqual(["olmayan_tablo"]);
    expect(missingTables([])).toEqual([]);
  });
});

describe("ensureTables", () => {
  it("önce flush, sonra yalnız eksik tablolar; ikinci çağrı tekrar sormaz", async () => {
    applySnapshot(emptyDB(), ANON4);
    await ensureTables(PANEL_CORE_TABLES);
    expect(h.order[0]).toBe("flush"); // bekleyen yerel yazım çekilen veriyi ezmesin
    expect(h.loadCalls).toEqual([["leads", "sales_reps"]]);
    expect(missingTables(PANEL_CORE_TABLES)).toEqual([]);

    await ensureTables(PANEL_CORE_TABLES);
    expect(h.loadCalls).toHaveLength(1); // zaten yüklü → ağ yok
  });

  it("eşzamanlı aynı çağrı tek turda birleşir", async () => {
    applySnapshot(emptyDB(), ANON4);
    await Promise.all([ensureTables(PANEL_CORE_TABLES), ensureTables(PANEL_CORE_TABLES)]);
    expect(h.loadCalls).toHaveLength(1);
  });

  it("yükledikten sonraki flush sunucuya hiçbir şey yazmaz (cache ↔ baseline eşit)", async () => {
    applySnapshot(emptyDB(), ANON4);
    h.sales = [sale("s-1")];
    await ensureTables(PANEL_CORE_TABLES);
    await ensureTables(["sales"]);
    h.writes = [];
    await flushNow();
    expect(h.writes).toEqual([]);
  });

  it("kısmi çekilen tablo baseline'a da yazılır: yerel silme sunucuya silme olur", async () => {
    applySnapshot(emptyDB(), ANON4);
    h.sales = [sale("s-1"), sale("s-2")];
    await ensureTables(PANEL_CORE_TABLES);
    await ensureTables(["sales"]);
    h.writes = [];
    getDB().sales.pop(); // yerel silme (s-2)
    await flushNow();
    expect(h.writes).toContainEqual(
      expect.objectContaining({ op: "delete", table: "sales", ids: ["s-2"] }),
    );
  });
});

describe("applyCoreSnapshot — oturum/rol değişimi", () => {
  it("çekirdek dışı tablolar boşalır ve yeniden eksik sayılır (eski RLS verisi taşınmaz)", () => {
    const db = emptyDB();
    db.sales = [sale("eski-rol")];
    applySnapshot(db, [...PANEL_CORE_TABLES, "sales"]);
    expect(missingTables(["sales"])).toEqual([]); // yüklü

    // Rol değişimi: yalnız oturum çekirdeği tazelendi.
    applyCoreSnapshot(emptyDB(), SESSION_CORE_TABLES);

    expect(missingTables(["sales"])).toEqual(["sales"]); // rota girişinde yeniden okunur
    expect(getDB().sales).toEqual([]); // eski rolün satırı cache'te değil
    expect(missingTables(PANEL_CORE_TABLES)).toEqual([]); // çekirdek korunur (katalog yeniden inmez)
  });

  it("çekirdekten olmayan tablo fetched listesinde olsa bile çekirdek dışına yazılmaz", () => {
    applySnapshot(emptyDB(), ANON4);
    applyCoreSnapshot(emptyDB(), ["sales", ...SESSION_CORE_TABLES]);
    // "sales" çekirdek dışıdır: fetched listesinde olsa bile yüklü sayılmaz.
    expect(missingTables(["sales"])).toEqual(["sales"]);
    expect(missingTables(PANEL_CORE_TABLES)).toEqual([]);
  });
});

/* ============ AŞAMA 4 — firma listesi penceresi ============ */

function windowCompany(id: string, name: string): Company {
  return {
    id,
    name,
    slug: id,
    categoryId: "cat-1",
    cityId: "city-1",
    district: "Merkez",
    address: "Adres 1",
    phone: "05000000000",
    socials: {},
    description: "",
    images: [],
    hours: { weekday: "09:00-18:00", saturday: "", sunday: "" },
    featured: false,
    published: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  } as Company;
}

describe("setCompanyWindow — sayfalı firma listesi", () => {
  it("pencere satırını cache ve baseline'a birlikte yazar: flush gereksiz yazım üretmez", async () => {
    applySnapshot(emptyDB(), ANON4);
    setCompanyWindow([windowCompany("w-1", "Pencere Firması")]);
    expect(getDB().companies.map((c) => c.id)).toEqual(["w-1"]);
    h.writes = [];
    await flushNow();
    // cache ↔ baseline eşit → sunucuya firma satırı geri yazılmaz.
    expect(h.writes).toEqual([]);
  });

  it("yerel düzenleme baseline'da da görünür: referans paylaşımı yok (fark yazılır)", async () => {
    applySnapshot(emptyDB(), ANON4);
    setCompanyWindow([windowCompany("w-1", "Önce")]);
    getDB().companies[0].name = "Sonra";
    h.writes = [];
    await flushNow();
    expect(h.writes).toContainEqual(
      expect.objectContaining({ op: "upsert", table: "companies" }),
    );
  });

  it("tam liste yüklüyse pencere yazılmaz (tam tablo 100 satırla ezilmez)", () => {
    const full = [windowCompany("tam-1", "Tam 1"), windowCompany("tam-2", "Tam 2")];
    applySnapshot({ ...emptyDB(), companies: full }, ["companies"]);
    setCompanyWindow([windowCompany("pencere-1", "Pencere")]);
    expect(getDB().companies.map((c) => c.id)).toEqual(["tam-1", "tam-2"]);
  });

  it("canlı güncelleme pencere modunda yalnız yüklü satırları günceller", async () => {
    applySnapshot(emptyDB(), ANON4);
    setCompanyWindow([windowCompany("w-1", "Yüklü")]);
    // Uzak sunucudan gelen YENİ satır pencereye girmez (tam liste değil).
    applyRemoteChanges({ companies: { upsert: [windowCompany("uzak-1", "Uzak")] } });
    expect(getDB().companies.map((c) => c.id)).toEqual(["w-1"]);
    // Yüklü satır güncellenir.
    applyRemoteChanges({ companies: { upsert: [{ ...windowCompany("w-1", "Taze") }] } });
    expect(getDB().companies[0].name).toBe("Taze");

    // Tam liste yüklendikten sonra uzak yeni satır da uygulanır.
    applySnapshot(
      { ...emptyDB(), companies: [windowCompany("w-1", "Taze")] },
      ["companies"],
    );
    applyRemoteChanges({ companies: { upsert: [windowCompany("uzak-1", "Uzak")] } });
    expect(getDB().companies.map((c) => c.id)).toEqual(["w-1", "uzak-1"]);
  });
});
