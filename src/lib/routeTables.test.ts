import { describe, expect, it } from "vitest";
import { COMPANY_SUMMARY_TABLE } from "./dataSource";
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
      "/yonetim/icerik", // açıklama/saat/hizmet okur
      "/yonetim/ice-aktar", // duplicate denetimi adres/telefon okur
      "/yonetim/toplu-tarama", // tarama + yayın guard'ı
      "/temsilci/yeni",
      "/temsilci/taslak/abc",
    ]) {
      expect(routeTables(path), path).toContain("companies");
    }
  });

  it("diğer panel rotaları yalnız özet firma listesi ister (tam tablo yok)", () => {
    for (const path of [
      "/yonetim", // dashboard sayaçları + firma indeksi
      "/yonetim/kategoriler",
      "/yonetim/sehirler",
      "/yonetim/temsilciler",
      "/yonetim/adaylar",
      "/yonetim/satislar",
      "/yonetim/odemeler",
      "/yonetim/uyelikler",
      "/yonetim/raporlar",
      "/yonetim/firma-akisi",
      "/temsilci",
      "/temsilci/satislarim",
    ]) {
      const tables = routeTables(path);
      expect(tables, path).toContain(COMPANY_SUMMARY_TABLE);
      expect(tables, path).not.toContain("companies");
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

  it("Dashboard (index) satış zinciri + ekip ister; etkileşim rota turunda DEĞİL (A)", () => {
    const tables = routeTables("/yonetim");
    expect(tables).toContain("sales");
    expect(tables).toContain("teams");
    // Çekirdek ve dashboard tabloları aynı yükleme turundadır.
    expect(tables).toContain(COMPANY_SUMMARY_TABLE);
    expect(tables).toContain("categories");
    // A: ~20 bin satırlık etkileşim sayaçları ilk ekranı bekletmez —
    // DigitalVisibility panel açıldıktan sonra arka planda ister.
    expect(tables).not.toContain("company_engagement_counters");
    expect(tables).not.toContain("company_engagement_notifications");
  });

  it("etkileşim sayfası rota kapısında sayaç/firma tablosu beklemez (0034 RPC)", () => {
    const tables = routeTables("/yonetim/etkilesimler");
    expect(tables).toEqual(expect.arrayContaining(CORE));
    expect(tables).not.toContain("company_engagement_counters");
    expect(tables).not.toContain("company_engagement_notifications");
    expect(tables).not.toContain(COMPANY_SUMMARY_TABLE);
    expect(tables).not.toContain("companies");
  });

  it("firma silme etkisi için sayaç tabloları yalnız /yonetim/firmalar'da yüklenir", () => {
    expect(routeTables("/yonetim/firmalar")).toContain("company_engagement_counters");
    expect(routeTables("/yonetim/firmalar")).toContain("company_engagement_notifications");
    // Dashboard dışı diğer rotalar da etkileşim istemez (davranış değişmedi).
    expect(routeTables("/yonetim/satislar")).not.toContain("company_engagement_counters");
    expect(routeTables("/yonetim/firma-akisi")).not.toContain("company_engagement_counters");
  });

  it("temsilci Dijital Görünürlük rotası yalnız çekirdekle açılır", () => {
    const tables = routeTables("/temsilci/dijital-gorunurluk");
    expect(tables).toEqual(expect.arrayContaining(CORE));
    expect(tables).not.toContain("company_engagement_counters");
    expect(tables).not.toContain(COMPANY_SUMMARY_TABLE);
    expect(tables).not.toContain("companies");
  });

  it("Ayarlar rotası sayaç/bildirim/firma özetlerini rota kapısında beklemez", () => {
    const tables = routeTables("/yonetim/ayarlar");
    // Yalnız panel çekirdeği (app_settings dahil) açılışta gerekli.
    expect(tables).toEqual(expect.arrayContaining(CORE));
    expect(tables).not.toContain("company_engagement_counters");
    expect(tables).not.toContain("company_engagement_notifications");
    expect(tables).not.toContain(COMPANY_SUMMARY_TABLE);
    expect(tables).not.toContain("companies");
  });

  it("sonu boşluk / bilinmeyen alt rota güvenlidir", () => {
    expect(routeTables("/yonetim/")).toEqual(routeTables("/yonetim"));
    expect(routeTables("/yonetim/olmayan-sayfa")).toEqual([]);
    expect(routeTables("/temsilci")).toContain("sales");
  });
});
