import { beforeEach, describe, expect, it, vi } from "vitest";
import migrationSql from "../../supabase/migrations/0034_engagement_overview.sql?raw";
import {
  engagementSummaryHasFiltered,
  engagementSummaryTotals,
  fetchEngagementCompaniesPage,
  fetchEngagementSummary,
} from "./dataSource";
import { ENGAGEMENT_KINDS } from "./engagement";

/**
 * 0034 etkileşim özeti + firma bazlı sayfalama testleri.
 * Supabase `rpc` sahtedir; ağ yok, gerçek veri yok.
 */
const mock = vi.hoisted(() => ({
  calls: [] as Array<{
    fn: string;
    params?: Record<string, unknown>;
    signal?: AbortSignal;
  }>,
  responses: {} as Record<string, { data: unknown; error: { message: string } | null }>,
}));

vi.mock("./supabase", () => ({
  SUPABASE_URL: "http://localhost",
  SUPABASE_ANON_KEY: "test-key",
  isSupabaseConfigured: true,
  supabase: {
    rpc(fn: string, params?: Record<string, unknown>) {
      const state: { fn: string; params?: Record<string, unknown>; signal?: AbortSignal } = {
        fn,
        params,
      };
      mock.calls.push(state);
      return {
        abortSignal(signal?: AbortSignal) {
          state.signal = signal;
          if (signal?.aborted) {
            return Promise.resolve({ data: null, error: { message: "AbortError" } });
          }
          return Promise.resolve(mock.responses[fn] ?? { data: [], error: null });
        },
      };
    },
  },
}));

beforeEach(() => {
  mock.calls = [];
  mock.responses = {};
});

describe("fetchEngagementSummary — tür başına özet", () => {
  it("sunucudan gelen türleri eşler, eksik türleri 0 yapar ve filtered alanını korur", async () => {
    mock.responses.engagement_public_summary = {
      data: [
        { kind: "profil", total: 49123, filtered: 7201, companies: 1840, updated_at: "2026-03-02T10:00:00Z" },
        { kind: "telefon", total: 900, filtered: 120, companies: 1840, updated_at: "2026-03-01T10:00:00Z" },
        { kind: "bilinmeyen", total: 999, filtered: 999, companies: 1, updated_at: "2026-04-01T10:00:00Z" },
      ],
      error: null,
    };

    const summary = await fetchEngagementSummary();
    expect(summary.companyCount).toBe(1840);
    expect(summary.lastUpdated).toBe("2026-03-02T10:00:00Z");
    expect(summary.rows.map((row) => row.kind)).toEqual(ENGAGEMENT_KINDS);
    expect(summary.rows.find((row) => row.kind === "profil")).toEqual({
      kind: "profil",
      total: 49123,
      filtered: 7201,
    });
    expect(summary.rows.find((row) => row.kind === "web")).toEqual({
      kind: "web",
      total: 0,
      filtered: 0,
    });
    expect(engagementSummaryHasFiltered(summary)).toBe(true);
    expect(mock.calls[0].fn).toBe("engagement_public_summary");
    expect(mock.calls[0].params).toBeUndefined();
  });

  it("filtered değerleri null ise kolon yok (tek dönem) kabul edilir", async () => {
    mock.responses.engagement_public_summary = {
      data: [{ kind: "profil", total: 50, filtered: null, companies: 3, updated_at: null }],
      error: null,
    };
    const summary = await fetchEngagementSummary();
    expect(summary.rows.find((row) => row.kind === "profil")?.filtered).toBeNull();
    expect(engagementSummaryHasFiltered(summary)).toBe(false);
    expect(summary.lastUpdated).toBeNull();
  });

  it("boş sonuçta tüm türler 0 ve firma sayısı 0 döner", async () => {
    const summary = await fetchEngagementSummary();
    expect(summary.companyCount).toBe(0);
    expect(summary.lastUpdated).toBeNull();
    expect(summary.rows.every((row) => row.total === 0 && row.filtered === null)).toBe(true);
  });

  it("RPC hatasını bağlamla fırlatır", async () => {
    mock.responses.engagement_public_summary = {
      data: null,
      error: { message: "permission denied" },
    };
    await expect(fetchEngagementSummary()).rejects.toThrow(
      /engagement_public_summary: permission denied/,
    );
  });

  it("iptal sinyali sağlanan sinyale bağlanır", async () => {
    const controller = new AbortController();
    await fetchEngagementSummary({ signal: controller.signal });
    const signal = mock.calls[0].signal;
    expect(signal).toBeDefined();
    expect(signal?.aborted).toBe(false);
    controller.abort();
    expect(signal?.aborted).toBe(true);
  });
});

describe("engagementSummaryTotals — dönem toplamları", () => {
  const summary = {
    companyCount: 2,
    lastUpdated: null,
    rows: [
      { kind: "profil" as const, total: 1000, filtered: 300 },
      { kind: "telefon" as const, total: 100, filtered: 40 },
      { kind: "whatsapp" as const, total: 0, filtered: 0 },
      { kind: "yol" as const, total: 0, filtered: 0 },
      { kind: "instagram" as const, total: 0, filtered: 0 },
      { kind: "web" as const, total: 0, filtered: 0 },
    ],
  };

  it("tüm dönemlerde count toplamını verir", () => {
    const totals = engagementSummaryTotals(summary, "all");
    expect(totals.profil).toBe(1000);
    expect(totals.telefon).toBe(100);
  });

  it("yeni dönem filtered_count, eski dönem count − filtered_count; iki dönem toplanmaz", () => {
    const fresh = engagementSummaryTotals(summary, "new");
    const legacy = engagementSummaryTotals(summary, "old");
    expect(fresh.profil).toBe(300);
    expect(legacy.profil).toBe(700);
    expect(fresh.profil + legacy.profil).toBe(summary.rows[0].total);
    expect(fresh.telefon).toBe(40);
    expect(legacy.telefon).toBe(60);
  });

  it("filtered null ise yeni dönem 0, eski dönem negatif olmaz", () => {
    const single = {
      companyCount: 1,
      lastUpdated: null,
      rows: ENGAGEMENT_KINDS.map((kind) => ({ kind, total: 10, filtered: null })),
    };
    expect(engagementSummaryTotals(single, "new").profil).toBe(0);
    expect(engagementSummaryTotals(single, "old").profil).toBe(10);
    expect(engagementSummaryTotals(single, "all").profil).toBe(10);
  });
});

describe("fetchEngagementCompaniesPage — sunucu taraflı sayfalama", () => {
  it("arama/dönem/sıralama/sayfa parametrelerini RPC'ye geçirir ve satırları eşler", async () => {
    mock.responses.engagement_companies_page = {
      data: [
        {
          company_id: "c-1",
          name: "Firma Bir",
          published: true,
          profil: 120,
          telefon: 10,
          whatsapp: 5,
          yol: 2,
          instagram: 1,
          web: 3,
          total: 141,
          grand_total: 321,
        },
        {
          company_id: "c-2",
          name: "Firma İki",
          published: false,
          profil: 8,
          telefon: 0,
          whatsapp: 0,
          yol: 0,
          instagram: 0,
          web: 0,
          total: 8,
          grand_total: 321,
        },
      ],
      error: null,
    };

    const result = await fetchEngagementCompaniesPage(
      { q: "  kuafor  ", era: "new", sort: "telefon", dir: "asc" },
      3,
      50,
    );
    expect(result.total).toBe(321);
    expect(result.rows).toHaveLength(2);
    expect(result.rows[0]).toEqual({
      companyId: "c-1",
      name: "Firma Bir",
      published: true,
      counts: { profil: 120, telefon: 10, whatsapp: 5, yol: 2, instagram: 1, web: 3 },
      total: 141,
    });
    expect(result.rows[1].published).toBe(false);

    const call = mock.calls[0];
    expect(call.fn).toBe("engagement_companies_page");
    expect(call.params).toEqual({
      p_q: "kuafor",
      p_era: "new",
      p_sort: "telefon",
      p_dir: "asc",
      p_limit: 50,
      p_offset: 100,
    });
  });

  it("sayfa boyu 100 dışına taşmaz, sayfa en az 1 kabul edilir", async () => {
    mock.responses.engagement_companies_page = { data: [], error: null };
    const result = await fetchEngagementCompaniesPage({}, 0, 500);
    expect(result).toEqual({ rows: [], total: 0 });
    expect(mock.calls[0].params).toMatchObject({
      p_era: "all",
      p_sort: "total",
      p_dir: "desc",
      p_limit: 100,
      p_offset: 0,
    });
  });

  it("eksik toplam alanını sayaçlardan hesaplar", async () => {
    mock.responses.engagement_companies_page = {
      data: [
        {
          company_id: "c-1",
          name: "Firma",
          published: true,
          profil: 4,
          telefon: 1,
          whatsapp: 0,
          yol: 0,
          instagram: 0,
          web: 0,
          grand_total: 1,
        },
      ],
      error: null,
    };
    const result = await fetchEngagementCompaniesPage({}, 1, 50);
    expect(result.rows[0].total).toBe(5);
    expect(result.total).toBe(1);
  });

  it("RPC hatasını bağlamla fırlatır", async () => {
    mock.responses.engagement_companies_page = {
      data: null,
      error: { message: "yetkisiz" },
    };
    await expect(fetchEngagementCompaniesPage({}, 1, 50)).rejects.toThrow(
      /engagement_companies_page: yetkisiz/,
    );
  });
});

describe("0034 migration güvenlik invariantları", () => {
  it("yeni tablo oluşturmaz; sayaç tablolarına yazma eklemez", () => {
    expect(migrationSql).not.toMatch(/create\s+table/i);
    expect(migrationSql).not.toMatch(/insert\s+into|update\s+public\.company_engagement|delete\s+from/i);
  });

  it("iki RPC de security definer, sabit search_path ve rol denetimli", () => {
    expect(migrationSql).toMatch(/engagement_public_summary\(\)[\s\S]*security definer/);
    expect(migrationSql).toMatch(/set search_path = public/g);
    expect(migrationSql).toMatch(/current_app_role\(\)::text not in \('admin', 'temsilci'\)/);
    expect(migrationSql).toMatch(
      /engagement_companies_page[\s\S]*current_app_role\(\) is distinct from 'admin'::app_role/,
    );
  });

  it("sayfalı RPC format() içindeki LIKE yüzdesini kaçırır ve sıfır toplamlı dönem satırını dışlar", () => {
    // format($sql$) gövdesindeki tek % biçim belirteci sayılır → '%%' olmalı.
    const body = migrationSql.split("format($sql$")[1]?.split("$sql$")[0] ?? "";
    expect(body).toContain("like '%%' || $2 || '%%'");
    expect(body).not.toMatch(/like '%' \|\|/);
    // Dönem filtresinden sonra tüm sayaçları 0 olan firma listeye girmez.
    expect(body).toMatch(/where \(x\.profil \+ x\.telefon \+ x\.whatsapp \+ x\.yol \+ x\.instagram \+ x\.web\) > 0/);
    // Arama Türkçe karakterleri istemcideki normalizeSearch gibi sadeleştirir.
    expect(body).toContain("lower(translate(co.name, 'çÇğĞıIİöÖşŞüÜ', 'ccggiiioossuu'))");
  });

  it("anon/public için execute kapalı, yalnız authenticated açık", () => {
    expect(migrationSql).toMatch(
      /revoke all on function public\.engagement_public_summary\(\) from public, anon;/,
    );
    expect(migrationSql).toMatch(
      /grant execute on function public\.engagement_public_summary\(\) to authenticated;/,
    );
    expect(migrationSql).toMatch(
      /revoke all on function public\.engagement_companies_page\([^)]*\)\s+from public, anon;/,
    );
    expect(migrationSql).toMatch(
      /grant execute on function public\.engagement_companies_page\([^)]*\)\s+to authenticated;/,
    );
    expect(migrationSql).not.toMatch(/grant execute[\s\S]*to anon/i);
  });
});
