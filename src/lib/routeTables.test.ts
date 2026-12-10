import { describe, expect, it } from "vitest";
import { routeTables } from "./routeTables";

/**
 * AŞAMA 3 — rota → veri grubu eşlemesi.
 *
 * Kapı (RouteDataGate) bu listeyi `missingTables` ile birleştirip eksik
 * tabloları `ensureTables` ile çeker. Yanlış eşleşme = sayfa ya boş açılır
 * (eksik tablo) ya da gereksiz tablo indirilir — ikisi de kontrol edilir.
 */
describe("routeTables", () => {
  it("panel rotaları çekirdeği ve sayfa verisini aynı kapıda ister", () => {
    for (const path of [
      "/yonetim/icerik",
      "/yonetim/kategoriler",
      "/yonetim/sehirler",
      "/yonetim/ice-aktar",
      "/yonetim/personel-ekle",
      "/temsilci/yeni",
      "/temsilci/taslaklar",
      "/temsilci/taslak/abc",
      "/temsilci/taslak/abc/odeme",
    ]) {
      expect(routeTables(path), path).toEqual(
        expect.arrayContaining([
          "categories",
          "cities",
          "city_districts",
          "companies",
          "leads",
          "app_settings",
          "sales_reps",
        ]),
      );
    }
    expect(routeTables("/giris")).toEqual([]);
    expect(routeTables("/")).toEqual([]);
  });

  it("denetim yalnız kendi rotasında ister, başka rotalar audit istemez", () => {
    expect(routeTables("/yonetim/denetim")).toContain("audit_log");
    expect(routeTables("/yonetim/denetim")).toContain("companies");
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
      expect.arrayContaining(["companies", "leads", "sales_reps", "teams", "sales"]),
    );
    expect(routeTables("/yonetim/ekipler")).toContain("team_join_applications");
    expect(routeTables("/yonetim/ekipler")).toContain("companies");
    expect(routeTables("/temsilci/taslak/abc")).toContain("companies");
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
