import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_ENGAGEMENT_PAGE_SIZE,
  ENGAGEMENT_PAGE_SIZE_OPTIONS,
  fetchEngagementCountersPage,
  fetchEngagementNotificationsRecent,
} from "./dataSource";

/**
 * Ayarlar — etkileşim sayaçları sunucu taraflı sayfalama testleri.
 *
 * `supabase` sahte kurulur; sorgu zinciri (select/or/order/range/in/limit/
 * abortSignal) kayıt altına alınır. Ağ yok, gerçek veri yok.
 */
type Call = {
  table: string;
  cols?: string;
  countOpt?: string;
  or?: string;
  orders: Array<{ col: string; ascending?: boolean }>;
  range?: [number, number];
  inCol?: string;
  inValues?: string[];
  limit?: number;
  signal?: AbortSignal;
};

const mock = vi.hoisted(() => ({
  calls: [] as Call[],
  results: {} as Record<string, Record<string, unknown>[]>,
  counts: {} as Record<string, number>,
  fail: { table: "", message: "" },
}));

vi.mock("./supabase", () => ({
  SUPABASE_URL: "http://localhost",
  SUPABASE_ANON_KEY: "test-key",
  isSupabaseConfigured: true,
  supabase: {
    from(table: string) {
      const state: Call = { table, orders: [] };
      mock.calls.push(state);
      const q: Record<string, unknown> = {};
      const chain = () => q;
      q.select = (cols: string, opts?: { count?: string }) => {
        state.cols = cols;
        state.countOpt = opts?.count;
        return q;
      };
      q.or = (expr: string) => {
        state.or = expr;
        return q;
      };
      q.order = (col: string, opts?: { ascending?: boolean }) => {
        state.orders.push({ col, ascending: opts?.ascending });
        return q;
      };
      q.range = (from: number, to: number) => {
        state.range = [from, to];
        return q;
      };
      q.in = (col: string, values: readonly string[]) => {
        state.inCol = col;
        state.inValues = [...values];
        return q;
      };
      q.limit = (limit: number) => {
        state.limit = limit;
        return q;
      };
      q.abortSignal = (signal?: AbortSignal) => {
        state.signal = signal;
        return Promise.resolve().then(() => {
          if (mock.fail.table === table) {
            return { data: null, error: { message: mock.fail.message }, count: null };
          }
          if (signal?.aborted) {
            return { data: null, error: { message: "AbortError" }, count: null };
          }
          let rows = [...(mock.results[table] ?? [])];
          if (state.inCol && state.inValues) {
            rows = rows.filter((row) => state.inValues!.includes(String(row[state.inCol!])));
          }
          if (state.range) {
            rows = rows.slice(state.range[0], state.range[1] + 1);
          }
          if (state.limit !== undefined) rows = rows.slice(0, state.limit);
          const count = table in mock.counts ? mock.counts[table] : rows.length;
          return { data: rows, error: null, count };
        });
      };
      return q as typeof q & { [key: string]: unknown } & ReturnType<typeof chain>;
    },
  },
}));

function companyRow(index: number): Record<string, unknown> {
  return {
    id: `c-${index}`,
    name: `Firma ${String(index).padStart(3, "0")}`,
    published: index % 2 === 0,
  };
}

function companyRows(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, index) => companyRow(index));
}

beforeEach(() => {
  mock.calls = [];
  mock.results = {};
  mock.counts = {};
  mock.fail = { table: "", message: "" };
});

describe("fetchEngagementCountersPage — sunucu taraflı sayfalama", () => {
  it("sayfa aralığını ve kararlı sıralamayı uygular; yalnız gerekli kolonları ister", async () => {
    mock.results.companies = companyRows(120);
    mock.counts.companies = 24621;
    mock.results.company_engagement_counters = [];

    const page = await fetchEngagementCountersPage({}, 2, 50, { withCount: true });
    expect(page.total).toBe(24621);
    expect(page.rows).toHaveLength(50);
    expect(page.rows[0].companyId).toBe("c-50");

    const companiesCall = mock.calls[0];
    expect(companiesCall.table).toBe("companies");
    expect(companiesCall.cols).toBe("id,name,published");
    expect(companiesCall.countOpt).toBe("exact");
    expect(companiesCall.range).toEqual([50, 99]);
    expect(companiesCall.orders).toEqual([
      { col: "name", ascending: true },
      { col: "id", ascending: true },
    ]);
    // Sayfa dışı firmaların sorgusu yapılmadı; yalnız sayfa kimlikleri geldi.
    expect(companiesCall.inCol).toBeUndefined();

    const countersCall = mock.calls[1];
    expect(countersCall.table).toBe("company_engagement_counters");
    expect(countersCall.cols).toBe("company_id,kind,count");
    expect(countersCall.inCol).toBe("company_id");
    expect(countersCall.inValues).toHaveLength(50);
    expect(countersCall.inValues?.[0]).toBe("c-50");
    expect(countersCall.inValues?.at(-1)).toBe("c-99");
    expect(countersCall.range).toBeUndefined();
  });

  it("sayfa geçişinde count tekrar sorulmaz (withCount false → total null)", async () => {
    mock.results.companies = companyRows(120);
    const page = await fetchEngagementCountersPage({}, 1, 100);
    expect(page.total).toBeNull();
    expect(mock.calls[0].countOpt).toBeUndefined();
    expect(mock.calls[0].range).toEqual([0, 99]);
    expect(DEFAULT_ENGAGEMENT_PAGE_SIZE).toBe(50);
    expect([...ENGAGEMENT_PAGE_SIZE_OPTIONS]).toEqual([50, 100]);
  });

  it("sayfa boyu 100 dışına taşmaz; sayfa numarası en az 1 kabul edilir", async () => {
    mock.results.companies = companyRows(5);
    await fetchEngagementCountersPage({}, 0, 500);
    expect(mock.calls[0].range).toEqual([0, 99]); // en çok 100
  });

  it("firma adı araması sunucu tarafında ilike desenleriyle yapılır", async () => {
    mock.results.companies = [companyRow(0)];
    await fetchEngagementCountersPage({ q: "  Kuafor  " }, 1, 50);
    const expr = mock.calls[0].or ?? "";
    expect(expr).toContain("name.ilike.*kuafor*");
    expect(mock.calls[0].range).toEqual([0, 49]);
  });

  it("sayaç satırlarını firma başına eşler; eksik tür 0, geçersiz tür yok sayılır", async () => {
    mock.results.companies = [
      { id: "c-1", name: "Bir", published: true },
      { id: "c-2", name: "İki", published: false },
    ];
    mock.results.company_engagement_counters = [
      { company_id: "c-1", kind: "profil", count: 12 },
      { company_id: "c-1", kind: "telefon", count: 3.9 },
      { company_id: "c-1", kind: "gecersiz", count: 99 },
      { company_id: "c-2", kind: "whatsapp", count: -4 },
      { company_id: "baska", kind: "web", count: 8 },
    ];
    const page = await fetchEngagementCountersPage({}, 1, 50);
    const first = page.rows.find((row) => row.companyId === "c-1");
    const second = page.rows.find((row) => row.companyId === "c-2");
    expect(first?.counts).toEqual({
      profil: 12,
      telefon: 3,
      whatsapp: 0,
      yol: 0,
      instagram: 0,
      web: 0,
    });
    expect(second?.counts).toEqual({
      profil: 0,
      telefon: 0,
      whatsapp: 0,
      yol: 0,
      instagram: 0,
      web: 0,
    });
    expect(first?.published).toBe(true);
    expect(second?.published).toBe(false);
  });

  it("firma yoksa sayaç sorgusu çalıştırılmaz", async () => {
    mock.results.companies = [];
    const page = await fetchEngagementCountersPage({}, 1, 50, { withCount: true });
    expect(page.rows).toEqual([]);
    expect(page.total).toBe(0);
    expect(mock.calls).toHaveLength(1);
  });

  it("hata mesajını tablo bağlamıyla fırlatır", async () => {
    mock.fail = { table: "companies", message: "boom" };
    await expect(fetchEngagementCountersPage({}, 1, 50)).rejects.toThrow(/companies: boom/);

    mock.calls = [];
    mock.fail = { table: "company_engagement_counters", message: "denied" };
    mock.results.companies = [companyRow(0)];
    await expect(fetchEngagementCountersPage({}, 1, 50)).rejects.toThrow(
      /company_engagement_counters: denied/,
    );
  });

  it("iptal sinyali sağlanan sinyale bağlanır ve iptal edilen istek hata verir", async () => {
    mock.results.companies = [companyRow(0)];
    const controller = new AbortController();
    await fetchEngagementCountersPage({}, 1, 50, { signal: controller.signal });
    const signal = mock.calls[0].signal;
    expect(signal).toBeDefined();
    expect(signal?.aborted).toBe(false);
    controller.abort();
    expect(signal?.aborted).toBe(true);

    mock.calls = [];
    await expect(
      fetchEngagementCountersPage({}, 1, 50, { signal: controller.signal }),
    ).rejects.toThrow(/AbortError/);
  });
});

describe("fetchEngagementNotificationsRecent — yalnız son kayıtlar", () => {
  it("en yeni 12 bildirimi ister ve firma adlarını yalnız gerekli kimlikler için okur", async () => {
    mock.results.company_engagement_notifications = [
      {
        id: "n-1",
        company_id: "c-1",
        kind: "profil",
        count: 100,
        threshold: 100,
        tier: 1,
        tier1_also: false,
        created_at: "2026-02-02T10:00:00.000Z",
      },
      {
        id: "n-2",
        company_id: "c-2",
        kind: "telefon",
        count: 500,
        threshold: 500,
        tier: 2,
        tier1_also: true,
        created_at: "2026-02-01T10:00:00.000Z",
      },
      {
        id: "n-3",
        company_id: "c-1",
        kind: "web",
        count: 100,
        threshold: 100,
        tier: 1,
        tier1_also: false,
        created_at: "2026-01-31T10:00:00.000Z",
      },
    ];
    mock.results.companies = [{ id: "c-1", name: "Firma Bir" }];

    const rows = await fetchEngagementNotificationsRecent(12);
    expect(rows).toHaveLength(3);
    expect(rows[0].companyName).toBe("Firma Bir");
    expect(rows[1].companyName).toBe("Silinmiş firma"); // firma kaydı yok
    expect(rows[1].notification.tier).toBe(2);
    expect(rows[1].notification.tier1Also).toBe(true);

    const notificationsCall = mock.calls[0];
    expect(notificationsCall.table).toBe("company_engagement_notifications");
    expect(notificationsCall.cols).toBe(
      "id,company_id,kind,count,threshold,tier,tier1_also,created_at",
    );
    expect(notificationsCall.orders).toEqual([{ col: "created_at", ascending: false }]);
    expect(notificationsCall.limit).toBe(12);

    const namesCall = mock.calls[1];
    expect(namesCall.table).toBe("companies");
    expect(namesCall.cols).toBe("id,name");
    expect(namesCall.inCol).toBe("id");
    expect(namesCall.inValues).toEqual(["c-1", "c-2"]); // tekil
  });

  it("bildirim yoksa firma adı sorgusu çalışmaz", async () => {
    mock.results.company_engagement_notifications = [];
    const rows = await fetchEngagementNotificationsRecent();
    expect(rows).toEqual([]);
    expect(mock.calls).toHaveLength(1);
  });

  it("hata mesajını tablo bağlamıyla fırlatır", async () => {
    mock.fail = { table: "company_engagement_notifications", message: "boom" };
    await expect(fetchEngagementNotificationsRecent()).rejects.toThrow(
      /company_engagement_notifications: boom/,
    );
  });
});
