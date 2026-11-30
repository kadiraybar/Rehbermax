import { describe, expect, it } from "vitest";
import { searchScore } from "./search";
import { distanceKm, formatDistanceKm } from "./coordinates";

const firm = {
  name: "Kadınana Kasabı",
  category: "Kasaplar",
  district: "Merkez",
  description: "Kurbanlık ve günlük et satışı.",
};

describe("searchScore", () => {
  it("Türkçe karakterleri normalize eder (kuafor → Kuaför)", () => {
    expect(searchScore({ name: "Kuaför Ayşe", category: "Güzellik" }, "kuafor")).not.toBeNull();
    expect(searchScore({ name: "Şuhut Sofrası", category: "Restoranlar" }, "suhut")).not.toBeNull();
  });

  it("Türkçe ek ve ünsüz yumuşamasını yakalar (kasap → Kasabı)", () => {
    expect(searchScore(firm, "kasap")).not.toBeNull();
    expect(searchScore(firm, "kasabi")).not.toBeNull();
  });

  it("tek harf yazım hatasını tolere eder (restorant → Restoran)", () => {
    expect(
      searchScore({ name: "Anadolu Restoran", category: "Yemek" }, "restorant"),
    ).not.toBeNull();
  });

  it("kısa kelimelerde tolerans uygulamaz", () => {
    expect(searchScore(firm, "kas")).not.toBeNull(); // önek olarak eşleşir
    expect(searchScore({ name: "Oto Yıkama" }, "xyz")).toBeNull();
  });

  it("ilgisiz sorguda null döner", () => {
    expect(searchScore(firm, "eczane")).toBeNull();
  });

  it("ad eşleşmesi açıklama eşleşmesinden yüksek puan alır", () => {
    const byName = searchScore(firm, "kasap") ?? 0;
    const byDescription = searchScore(
      { ...firm, name: "Merkez Gıda", description: "Kasap ürünleri satılır." },
      "kasap",
    ) ?? 0;
    expect(byName).toBeGreaterThan(byDescription);
  });

  it("çok kelimeli sorguda her kelime eşleşmeli", () => {
    expect(searchScore(firm, "kadınana kasap")).not.toBeNull();
    expect(searchScore(firm, "kadınana eczane")).toBeNull();
  });
});

describe("distanceKm", () => {
  it("aynı noktada 0, Afyon–Ankara yaklaşık 260 km", () => {
    const afyon = { latitude: 38.756, longitude: 30.538 };
    expect(distanceKm(afyon, afyon)).toBe(0);
    const ankara = { latitude: 39.933, longitude: 32.859 };
    const km = distanceKm(afyon, ankara);
    expect(km).toBeGreaterThan(230);
    expect(km).toBeLessThan(260);
  });

  it("insan-okur mesafe biçimi", () => {
    expect(formatDistanceKm(0.85)).toBe("850 m");
    expect(formatDistanceKm(1.24)).toBe("1,2 km");
    expect(formatDistanceKm(24.3)).toBe("24 km");
  });
});
