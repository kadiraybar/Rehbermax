import { describe, expect, it } from "vitest";
import {
  ANON_PUBLIC_TABLES,
  ENGAGEMENT_TABLES,
  assertRepTeamRefs,
  categoryFromRow,
  categoryToRow,
  citiesFromRows,
  companyFromRow,
  companyToRow,
  emptyDB,
  hoursFromValue,
  leadFromRow,
  leadToRow,
  paymentFromRow,
  repFromRow,
  repToRow,
  saleFromRow,
  saleToRow,
  settingsFromRow,
  snapshotTables,
  syncSnapshot,
} from "./dataSource";
import type { Company, DB, Sale } from "./types";

/**
 * Supabase veri kaynağı dönüşümleri — SAF birim testler (ağ yok).
 * Kolon eşleşmeleri 0001_init.sql + 0003/0004 additive kolonlarına karşı doğrulanır.
 */

describe("loadSnapshot tablo listesi — 0018 yetki sınırı", () => {
  /*
   * 0018 bu iki tabloya yalnız `authenticated` rolüne SELECT verir; anon için
   * GRANT yoktur. Anon görüntüsünde tablo sorgulanırsa PostgREST 42501
   * (`permission denied for table company_engagement_counters`) döner ve tüm
   * görüntü düşer. Bu yüzden anon listesi bu tabloları HİÇ içermemelidir.
   */
  it("anon görüntüsünde sayaç tabloları hiç sorgulanmaz", () => {
    const tables = snapshotTables(false);
    for (const table of ENGAGEMENT_TABLES) expect(tables).not.toContain(table);
    expect(tables).toContain("companies");
  });

  it("yönetici görüntüsünde sayaç tabloları okunur", () => {
    const tables = snapshotTables(true);
    for (const table of ENGAGEMENT_TABLES) expect(tables).toContain(table);
  });

  it("her tablo listede en fazla bir kez yer alır", () => {
    const tables = snapshotTables(true);
    expect(new Set(tables).size).toBe(tables.length);
  });

  it("anon kapsamı yalnız kamu tablolarını sorgular", () => {
    const tables = snapshotTables(true, "anon");
    expect(tables).toEqual([...ANON_PUBLIC_TABLES]);
    // Kişisel/parasal veriler anon'a asla sorgulanmaz.
    for (const table of [
      "sales",
      "payments",
      "commissions",
      "commission_payouts",
      "memberships",
      "sales_reps",
      "teams",
      "teams_overview",
      "leads",
      "rep_applications",
      "team_join_applications",
      "audit_log",
    ]) {
      expect(tables).not.toContain(table);
    }
    expect(tables).toContain("companies");
  });

  it("anon kapsamı panel kapsamının alt kümesidir", () => {
    const anon = snapshotTables(true, "anon");
    const session = snapshotTables(true, "session");
    expect(anon.length).toBeLessThan(session.length);
    for (const table of anon) expect(session).toContain(table);
  });
});

describe("dataSource satır dönüşümleri", () => {
  it("company roundtrip: camelCase ↔ snake_case", () => {
    const c: Company = {
      id: "c1",
      name: "Test Firma",
      slug: "test-firma",
      categoryId: "cat1",
      cityId: "city1",
      district: "Merkez",
      address: "Adres",
      phone: "0555",
      email: "a@b.c",
      website: "https://x.y",
      socials: { instagram: "ig" },
      description: "açıklama",
      images: ["🏠"],
      hours: { weekday: "09-18", saturday: "", sunday: "" },
      featured: true,
      published: false,
      repId: "rep1",
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-02T00:00:00.000Z",
    };
    const row = companyToRow(c);
    expect(row).toMatchObject({
      category_id: "cat1",
      city_id: "city1",
      sales_rep_id: "rep1",
      featured: true,
      published: false,
    });
    const back = companyFromRow(row as Record<string, unknown>);
    expect(back).toEqual(c);
  });

  it("koordinatlı firma: latitude/longitude doğru alana eşlenir, yer değişmez", () => {
    const c: Company = {
      id: "c-coord",
      name: "Konumlu Firma",
      slug: "konumlu-firma",
      categoryId: "cat1",
      cityId: "city1",
      district: "Merkez",
      address: "Adres",
      phone: "0555",
      socials: {},
      description: "",
      images: [],
      hours: { weekday: "", saturday: "", sunday: "" },
      featured: false,
      published: true,
      createdAt: "",
      updatedAt: "",
      latitude: 38.754321,
      longitude: 30.52,
    };
    const row = companyToRow(c);
    expect(row.latitude).toBe(38.754321); // enlem
    expect(row.longitude).toBe(30.52); // boylam — tersine dönüş YOK
    const back = companyFromRow(row as Record<string, unknown>);
    expect(back.latitude).toBe(38.754321);
    expect(back.longitude).toBe(30.52);
  });

  it("koordinatsız firmada satıra lat/lng key'i KONMAZ", () => {
    const c: Company = {
      id: "c-nocoord",
      name: "Konumsuz",
      slug: "konumsuz",
      categoryId: "cat1",
      cityId: "city1",
      district: "Merkez",
      address: "Adres",
      phone: "0555",
      socials: {},
      description: "",
      images: [],
      hours: { weekday: "", saturday: "", sunday: "" },
      featured: false,
      published: true,
      createdAt: "",
      updatedAt: "",
    };
    const row = companyToRow(c);
    expect(Object.keys(row)).not.toContain("latitude");
    expect(Object.keys(row)).not.toContain("longitude");
  });

  it("companyFromRow: sayısal metin koordinatı sayıya çevirir", () => {
    const back = companyFromRow({
      id: "c-num",
      name: "X",
      slug: "x",
      latitude: "38.754321",
      longitude: "30.52",
    });
    expect(back.latitude).toBe(38.754321);
    expect(back.longitude).toBe(30.52);
  });

  it("companyFromRow: geçersiz koordinatı yok sayar", () => {
    const back = companyFromRow({
      id: "c-bad",
      name: "X",
      slug: "x",
      latitude: 120,
      longitude: 30,
    });
    expect(back.latitude).toBeUndefined();
    expect(back.longitude).toBeUndefined();
  });

  it("companyFromRow: koordinat kolonları yoksa undefined döner", () => {
    const back = companyFromRow({
      id: "c3",
      name: "X",
      slug: "x",
      category_id: "k",
      city_id: "sehir",
      district: "d",
      address: "a",
      phone: "p",
      created_at: "",
      updated_at: "",
    });
    expect(back.latitude).toBeUndefined();
    expect(back.longitude).toBeUndefined();
  });

  it("company null alanları → string fallback", () => {
    const back = companyFromRow({
      id: "c2",
      name: "X",
      slug: "x",
      category_id: "k",
      city_id: "sehir",
      district: null,
      address: null,
      phone: null,
      email: null,
      website: null,
      socials: null,
      description: null,
      images: null,
      hours: null,
      created_at: null,
      updated_at: null,
    });
    expect(back.district).toBe("");
    expect(back.email).toBeUndefined();
    expect(back.images).toEqual([]);
    expect(back.hours).toEqual({ weekday: "", saturday: "", sunday: "" });
  });

  it("companyFromRow: boş hours nesnesini üç boş alana normalize eder", () => {
    const back = companyFromRow({ id: "c-empty-hours", name: "X", slug: "x", hours: {} });
    expect(back.hours).toEqual({ weekday: "", saturday: "", sunday: "" });
  });

  it("companyFromRow: kısmi hours nesnesinde eksik günleri boş metin yapar", () => {
    const back = companyFromRow({
      id: "c-partial-hours",
      name: "X",
      slug: "x",
      hours: { weekday: "09:00 - 18:00" },
    });
    expect(back.hours).toEqual({ weekday: "09:00 - 18:00", saturday: "", sunday: "" });
  });

  it("hoursFromValue: geçerli saat verisini değiştirmeden korur", () => {
    const hours = { weekday: "08:00 - 19:00", saturday: "Kapalı", sunday: "09:00 - 14:00" };
    expect(hoursFromValue(hours)).toEqual(hours);
  });

  it("lead status/source güvenli parçalama", () => {
    const l = leadFromRow({
      id: "l1",
      sales_rep_id: null,
      company_name: "Aday A",
      status: "geçersiz-değer",
      source: "web",
      visit_count: 3,
    });
    expect(l.status).toBe("yeni");
    expect(l.source).toBe("web");
    expect(l.visitCount).toBe(3);
  });

  it("lead roundtrip", () => {
    const l = leadToRow({
      id: "l2",
      repId: "rep9",
      companyName: "A",
      categoryId: undefined,
      cityId: undefined,
      district: undefined,
      phone: undefined,
      note: "",
      status: "irtibat",
      visitCount: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      source: "sahada",
    });
    expect(l.sales_rep_id).toBe("rep9");
    expect(l.category_id).toBeNull();
    expect(leadFromRow(l as Record<string, unknown>).categoryId).toBeUndefined();
  });

  it("lead: adres/koordinat not işaretiyle taşınır, UI notu temiz kalır", () => {
    const row = leadToRow({
      id: "l3",
      companyName: "Aday",
      note: "Yetkili: Ayşe",
      address: "Marulcu Mah., No:45, Merkez, Afyonkarahisar",
      latitude: 38.754321,
      longitude: 30.52,
      status: "yeni",
      visitCount: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      source: "sahada",
    });

    expect(row.note).toContain("[FR-KONUM v1]");
    const back = leadFromRow(row as Record<string, unknown>);
    expect(back.note).toBe("Yetkili: Ayşe");
    expect(back.address).toBe("Marulcu Mah., No:45, Merkez, Afyonkarahisar");
    expect(back.latitude).toBe(38.754321);
    expect(back.longitude).toBe(30.52);
  });

  it("lead: paket seçimi not işaretiyle taşınır (RPC kolonu yok)", () => {
    const row = leadToRow({
      id: "l4",
      companyName: "Paketli Aday",
      note: "Telefonla görüşüldü",
      packageKey: "featured",
      status: "yeni",
      visitCount: 0,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      source: "web",
    });
    expect(row.note).toContain("[FR-KONUM v1]");
    const back = leadFromRow(row as Record<string, unknown>);
    expect(back.packageKey).toBe("featured");
    expect(back.note).toBe("Telefonla görüşüldü");
  });

  it("cities + city_districts → City[] birleştirme", () => {
    const cities = citiesFromRows(
      [
        { id: "c1", name: "Afyonkarahisar", slug: "afyonkarahisar" },
        { id: "c2", name: "İstanbul", slug: "istanbul" },
      ],
      [
        { city_id: "c1", district: "Merkez" },
        { city_id: "c1", district: "Sandıklı" },
      ],
    );
    expect(cities[0].districts).toEqual(["Merkez", "Sandıklı"]);
    expect(cities[1].districts).toEqual([]);
  });

  it("rep roundtrip + unknown status", () => {
    const row = repToRow({
      id: "r1",
      name: "Ayşe",
      phone: "1",
      code: "AF-001",
      status: "aktif",
      customCommissionRate: 12.5,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    expect(row.custom_commission_rate).toBe(12.5);
    const back = repFromRow({ ...row, status: "bilinmeyen" });
    expect(back.status).toBe("aktif"); // güvenli varsayılan
  });

  it("sale status/channel güvenli parçalama", () => {
    const s = saleFromRow({
      id: "s1",
      sales_rep_id: null,
      company_id: "co1",
      channel: "yanlış",
      amount: "1000", // PostgREST numeric string dönebilir
      status: "odendi",
    });
    expect(s.channel).toBe("temsilci");
    expect(s.status).toBe("odendi");
    expect(s.amount).toBe(1000);
  });

  it("sale roundtrip", () => {
    const sale: Sale = {
      id: "s2",
      repId: null,
      companyId: "co1",
      channel: "dogrudan",
      amount: 500,
      // 0025: paket anahtarı yoksa null saklanır (eski satışlar değişmez).
      packageKey: null,
      status: "potansiyel",
      createdAt: "2026-01-01T00:00:00.000Z",
    };
    const row = saleToRow(sale);
    expect(row.sales_rep_id).toBeNull();
    expect(row.referral_code).toBeNull();
    expect(saleFromRow(row as Record<string, unknown>)).toEqual(sale);
  });

  it("payment status güvenli parçalama", () => {
    const p = paymentFromRow({
      id: "p1",
      sale_id: "s1",
      amount: 100,
      provider: "stripe",
      provider_ref: "ref1",
      status: "geçersiz",
      idempotency_key: "k1",
    });
    expect(p.status).toBe("beklemede");
  });

  it("category fallback ikon", () => {
    expect(categoryFromRow({ id: "k", name: "N", slug: "n", icon: null }).icon).toBe("🏢");
  });

  it("settings: boş satır → migration varsayılanları (komisyon oranı %50)", () => {
    const s = settingsFromRow(null);
    expect(s).toMatchObject({ membershipPrice: 1000, repCommission: 50, referralReward: 100, renewalCommission: 600 });
  });

  it("settings: eski TL değerli satır (>100) yüzde olarak yorumlanmaz; %50 sayılır", () => {
    const s = settingsFromRow({ membership_price: 1000, rep_commission: 600, referral_reward: 100, renewal_commission: 600, updated_at: "" });
    expect(s.repCommission).toBe(50);
  });
});

describe("emptyDB guard'ı", () => {
  it("tohumsuz boş DB üretir ve settings sıfırldır", () => {
    const db = emptyDB();
    expect(db.companies).toEqual([]);
    expect(db.leads).toEqual([]);
    expect(db.settings.membershipPrice).toBe(0);
    expect(db.audit).toEqual([]);
  });
});

describe("syncSnapshot ayar-değişim kuralı", () => {
  it("değerler aynıysa live'a bağlantı kurmadan çalışırlabilir (client olmadan hızlı çıkış)", async () => {
    // Supabase istemcisi olmayan ortamda syncSnapshot direkt hata fırlatır;
    // bu davranış "yanlışlıkla demo yazımı"nı bloklamanın son savunmasıdır.
    const db: DB = emptyDB();
    await expect(syncSnapshot(db, db)).rejects.toThrow(/Supabase/i);
  });
});

describe("categoryToRow", () => {
  it("roundtrip", () => {
    const cat = { id: "k1", name: "KAFE", slug: "kafe", icon: "☕" };
    expect(categoryFromRow(categoryToRow(cat) as Record<string, unknown>)).toEqual(cat);
  });
});

describe("assertRepTeamRefs — bayat baseline FK koruması", () => {
  const teams = [{ id: "t-ok", name: "Winner", leaderRepId: "r1", createdAt: "2026-01-01T00:00:00Z" }];
  const rep = (teamId: string | null) => ({
    id: "r1",
    name: "Ayşe Yılmaz",
    team_id: teamId,
    created_at: "2026-01-01T00:00:00Z",
  });

  it("geçerli null takım senaryosu hata üretmez", () => {
    expect(() => assertRepTeamRefs([rep(null)], teams)).not.toThrow();
  });

  it("local.teams içinde bulunan referans hata üretmez", () => {
    expect(() => assertRepTeamRefs([rep("t-ok")], teams)).not.toThrow();
  });

  it("silinmiş takım referansı senkronu durdurur ve temsilci + team_id bildirir", () => {
    // Bayat baseline: out-of-band temizlikte takım silindi, local'de referans kaldı.
    expect(() => assertRepTeamRefs([rep("c2c03555-f60d-4b8d-bc92-db1b9e582b55")], teams)).toThrow(
      /Ayşe Yılmaz.*c2c03555-f60d-4b8d-bc92-db1b9e582b55/,
    );
  });

  it("boş string team_id null muamelesi görür", () => {
    expect(() => assertRepTeamRefs([rep("")], teams)).not.toThrow();
  });

  it("takım listesi boşken dolu referans patlar, null referans patlamaz", () => {
    expect(() => assertRepTeamRefs([rep("t-ok")], [])).toThrow(/t-ok/);
    expect(() => assertRepTeamRefs([rep(null)], [])).not.toThrow();
  });
});
