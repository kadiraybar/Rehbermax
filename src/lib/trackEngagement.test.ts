import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DB } from "./types";
import { ENGAGEMENT_DEFAULTS } from "./engagement";
import { seedDB } from "../data/seed";

/**
 * PROFİL SAYIMI — istek SUNUCUYA gider (0033).
 *
 * Kamu görüntüsünde `companies` tablosu indirilmez (firma verisi `catalog.ts`
 * ile sayfalanır); bu yüzden `trackEngagement` yerel aramayla başlayamaz.
 * Eski hata: fonksiyon önce bellekte firmayı arıyor, bulamayınca hiç istek
 * atmadan dönüyordu → profil görüntülemeleri sayılmıyordu.
 *
 * 0033 ile tarayıcıdan anon RPC (v1) kapatıldı; istek `POST
 * /api/track-engagement` (Netlify Function) olur. Gerçek ağa hiçbir istek
 * gitmez; `fetch` taklit edilir.
 */
const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  flushNow: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("./dataSource", () => ({
  bindSyncBridge: vi.fn(),
  ENGAGEMENT_TABLES: ["company_engagement_counters", "company_engagement_notifications"],
  emptyDB: (): DB => ({
    categories: [],
    cities: [],
    companies: [],
    reps: [],
    teams: [],
    leads: [],
    visits: [],
    sales: [],
    payments: [],
    memberships: [],
    commissions: [],
    referrals: [],
    repApplications: [],
    settings: {
      membershipPrice: 1000,
      featuredPrice: 2000,
      webPrice: 3000,
      repCommission: 50,
      referralReward: 100,
      renewalCommission: 600,
      teamCapacity: 15,
      ...ENGAGEMENT_DEFAULTS,
      updatedAt: "",
    },
    audit: [],
  }),
  flushNow: h.flushNow,
  loadSnapshot: vi.fn(),
  scheduleSync: vi.fn(),
}));

vi.mock("./supabase", () => ({
  isSupabaseConfigured: true,
  supabase: { from: h.from, rpc: h.rpc },
}));

import { getDB, setDB, trackEngagement } from "./repo";

function jsonResponse(status: number): Response {
  return new Response(status === 200 ? '{"ok":true}' : '{"error":"x"}', {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

beforeEach(() => {
  h.rpc.mockReset();
  h.from.mockReset();
  h.flushNow.mockReset();
  h.fetch.mockReset();
  vi.stubGlobal("fetch", h.fetch);
  // Kamu görüntüsü: firma listesi bellekte YOK.
  const db = seedDB();
  db.companies = [];
  setDB(db);
});

describe("trackEngagement — kamu görüntüsü", () => {
  it("yerel firma kaydı yokken de sayım isteği sunucuya gider", async () => {
    h.fetch.mockResolvedValue(jsonResponse(200));

    await trackEngagement("firma-yerelde-yok", "profil");

    expect(h.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = h.fetch.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/track-engagement");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ companyId: "firma-yerelde-yok", kind: "profil" });
    // Yerel sayım yapılmaz: yazım sunucuda.
    expect(getDB().engagementCounters ?? []).toHaveLength(0);
    // Eski anon RPC yolu kapatıldı: istemci artık RPC çağırmaz.
    expect(h.rpc).not.toHaveBeenCalled();
  });

  it("sunucu hatası (503) ziyaretçi akışını durdurmaz", async () => {
    h.fetch.mockResolvedValue(jsonResponse(503));

    await expect(trackEngagement("firma-yerelde-yok", "telefon")).resolves.toBeNull();
    expect(h.fetch).toHaveBeenCalledTimes(1);
  });

  it("ağ hatasında da akış durmaz", async () => {
    h.fetch.mockRejectedValue(new Error("offline"));

    await expect(trackEngagement("firma-yerelde-yok", "whatsapp")).resolves.toBeNull();
  });
});
