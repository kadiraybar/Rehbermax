import { describe, expect, it } from "vitest";
import { routeTables } from "./routeTables";

/**
 * AŞAMA 3+4 — rota → veri grubu eşlemesi.
 *
 * Kapı (RouteDataGate) bu listeyi `missingTables` ile birleştirip eksik
 * tabloları `ensureTables` ile çeker. Yanlış eşleşme = sayfa ya boş açılır
 * (eksik tablo) ya da gereksiz tablo indirilir — ikisi de kontrol edilir.
 *
 * Aşama 4: `companies` panel çekirdeğinden çıkarıldı. Tam firma listesine
 * ihtiyaç duyan rotalar açıkça ister; yalnız sayfa üzerinden okuyan
 * `/yonetim/firmalar` BİLEREK istemez.
 */
describe("routeTables", () => {
  const CORE = [
    "categories",
    "cities",
    "city_districts",
    "leads",
    "app_settings",
    "sales_reps",
  ];

  it("çekirdek tablolar her panel rotasında vardır", () => {
    for (const path of [
      "/yonetim/icerik",
      "/yonetim/kategoriler",
      "/yonetim/sehirler",
      "/yonetim/ice-aktar",
      "/yonetim/personel-ekle",
      "/yonetim/firmalar",
      "/yonetim/denetim",
      "/temsilci/yeni",
      "/temsilci/taslaklar",
      "/temsilci/taslak/abc",
      "/temsilci/taslak/abc/odeme",
    ]) {
      expect(routeTables(path), path).toEqual(expect.arrayContaining(CORE));
    }
    expect(routeTables("/giris")).toEqual([]);
    expect(routeTables("/")).toEqual([]);
  });

  it("tam firma listesi isteyen rotalar companies ister", () => {
    for (const path of [
      "/yonetim", // dashboard sayaçları + firma indeksi
      "/yonetim/icerik",
      "/yonetim/kategoriler",
      "/yonetim/sehirler",
      "/yonetim/ice-aktar",
      "/yonetim/toplu-tarama",
      "/yonetim/temsilciler",
      "/yonetim/adaylar",
      "/yonetim/satislar",
      "/yonetim/odemeler",
      "/yonetim/uyelikler",
      "/yonetim/raporlar",
      "/yonetim/etkilesimler",
      "/yonetim/ayarlar",
      "/yonetim/firma-akisi",
      "/temsilci",
      "/temsilci/yeni",
      "/temsilci/taslak/abc",
      "/temsilci/satislarim",
    ]) {
      expect(routeTables(path), path).toContain("companies");
    }
  });

  it("firma listesi sayfası ve firmsiz rotalar companies istemez (Aşama 4)", () => {
    for (const path of [
      "/yonetim/firmalar", // sayfalı liste: pencere yeterli
      "/yonetim/denetim",
      "/yonetim/personel-ekle",
      "/yonetim/basvurular",
      "/yonetim/ekipler",
      "/yonetim/ekipler/t-1",
      "/yonetim/komisyonlar",
      "/yonetim/referanslar",
      "/temsilci/taslaklar",
      "/temsilci/taslak/abc/odeme",
      "/temsilci/ekipler",
    ]) {
      expect(routeTables(path), path).not.toContain("companies");
    }
  });

  it("denetim yalnız kendi rotasında ister, başka rotalar audit istemez", () => {
    expect(routeTables("/yonetim/denetim")).toContain("audit_log");
    expect(routeTables("/yonetim/kategoriler")).not.toContain("audit_log");
    expect(routeTables("/yonetim")).not.toContain("audit_log");
  });

  it("yayın guard'ı olan rotalar satış+ödeme ister", () => {
    for (const path of ["/yonetim/firmalar", "/yonetim/toplu-tarama", "/yonetim/firma-akisi"]) {
      const tables = routeTables(path);
      expect(tables, path).toContain("sales");
      expect(tables, path).toContain("payments");
    }
  });

  it(":param segmentleri eşleşir; uzunluk eşleşmesi rotaları karıştırmaz", () => {
    expect(routeTables("/yonetim/ekipler/t-1")).toEqual(
      expect.arrayContaining(["leads", "sales_reps", "teams", "sales"]),
    );
    expect(routeTables("/yonetim/ekipler")).toContain("team_join_applications");
    expect(routeTables("/temsilci/taslak/abc")).toContain("companies");
    expect(routeTables("/temsilci/taslak/abc")).toContain("leads");
  });

  it("Dashboard (index) satış zinciri + ekip + etkileşim ister", () => {
    const tables = routeTables("/yonetim");
    expect(tables).toContain("sales");
    expect(tables).toContain("teams");
    expect(tables).toContain("company_engagement_counters");
    // Çekirdek ve dashboard tabloları aynı yükleme turundadır.
    expect(tables).toContain("companies");
    expect(tables).toContain("categories");
  });

  it("sonu boşluk / bilinmeyen alt rota güvenlidir", () => {
    expect(routeTables("/yonetim/")).toEqual(routeTables("/yonetim"));
    expect(routeTables("/yonetim/olmayan-sayfa")).toEqual([]);
    expect(routeTables("/temsilci")).toContain("sales");
  });
});
