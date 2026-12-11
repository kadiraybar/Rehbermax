import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DB } from "./types";
import { ENGAGEMENT_DEFAULTS } from "./engagement";
import { seedDB } from "../data/seed";

/**
 * PROFİL SAYIMI — yerel firma kaydı olmadan da istek gitmeli.
 *
 * Kamu görüntüsünde `companies` tablosu indirilmez (firma verisi `catalog.ts`
 * ile sayfalanır); bu yüzden `trackEngagement` yerel aramayla başlayamaz.
 * Eski hata: fonksiyon önce bellekte firmayı arıyor, bulamayınca hiç istek
 * atmadan dönüyordu → profil görüntülemeleri sayılmıyordu.
 *
 * Gerçek veritabanına hiçbir istek gitmez; Supabase istemcisi taklit edilir.
 */
const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  from: vi.fn(),
  flushNow: vi.fn(),
}));

vi.mock("./dataSource", () => ({
  bindSyncBridge: vi.fn(),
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

beforeEach(() => {
  h.rpc.mockReset();
  h.from.mockReset();
  h.flushNow.mockReset();
  // Kamu görüntüsü: firma listesi bellekte YOK.
  const db = seedDB();
  db.companies = [];
  setDB(db);
});

describe("trackEngagement — kamu görüntüsü", () => {
  it("yerel firma kaydı yokken de sayım isteği sunucuya gider", async () => {
    h.rpc.mockResolvedValue({ data: [{ count: 1 }], error: null });

    await trackEngagement("firma-yerelde-yok", "profil");

    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith("track_company_engagement", {
      p_company_id: "firma-yerelde-yok",
      p_kind: "profil",
    });
    // Yerel sayım yapılmaz: yazım sunucuda.
    expect(getDB().engagementCounters ?? []).toHaveLength(0);
  });

  it("sunucu hatası ziyaretçi akışını durdurmaz", async () => {
    h.rpc.mockResolvedValue({ data: null, error: { message: "RLS reddetti" } });

    await expect(trackEngagement("firma-yerelde-yok", "telefon")).resolves.toBeNull();
    expect(h.rpc).toHaveBeenCalledWith("track_company_engagement", {
      p_company_id: "firma-yerelde-yok",
      p_kind: "telefon",
    });
  });
});
