import { describe, expect, it } from "vitest";
import type { Settings } from "./types";
import { ENGAGEMENT_DEFAULTS } from "./engagement";
import { isValidPackageAmount, membershipPackages, packageAmount, PACKAGE_LABELS } from "./packages";

/** Üç fiyat da bağımsız verilen tip-uyumlu settings. */
const makeSettings = (patch: Partial<Settings> = {}): Settings => ({
  membershipPrice: 1000,
  featuredPrice: 2000,
  webPrice: 3000,
  repCommission: 50,
  referralReward: 100,
  renewalCommission: 600,
  teamCapacity: 15,
  ...ENGAGEMENT_DEFAULTS,
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...patch,
});

describe("membershipPackages (tek kaynak)", () => {
  it("üç paketi de settings fiyatlarından okur; hiçbiri sabit/katı değildir", () => {
    const s = makeSettings({ membershipPrice: 1111, featuredPrice: 2222, webPrice: 3333 });
    const packages = membershipPackages(s);
    expect(packages).toHaveLength(3);
    expect(packages.map((p) => p.key)).toEqual(["normal", "featured", "web"]);
    expect(packages.map((p) => p.amount)).toEqual([1111, 2222, 3333]);
  });

  it("Öne Çıkan artık membershipPrice'in katı değil — bağımsız değişir", () => {
    const s = makeSettings({ membershipPrice: 1000, featuredPrice: 1500 });
    expect(packageAmount(s, "featured")).toBe(1500);
    // Normal değişince Öne Çıkan kendiliğinden değişmez.
    const s2 = makeSettings({ membershipPrice: 5000, featuredPrice: 1500 });
    expect(packageAmount(s2, "featured")).toBe(1500);
    expect(packageAmount(s2, "normal")).toBe(5000);
  });

  it("her paketin adı PACKAGE_LABELS ile aynıdır (Fiyatlar/İletişim/panel tutarlılığı)", () => {
    for (const p of membershipPackages(makeSettings())) {
      expect(p.label).toBe(PACKAGE_LABELS[p.key]);
      expect(p.features.length).toBeGreaterThan(0);
    }
  });

  it("üçüncü paket (web) ilk iki paketin özelliklerini içerir", () => {
    const [normal, featured, web] = membershipPackages(makeSettings());
    expect(web.features.some((f) => f.includes("Normal") || f.includes("Öne Çıkan"))).toBe(true);
    // Web paketi, Öne Çıkan'ın tüm özelliklerini kapsar (üst paket = tümü).
    expect(web.features.join(" ")).toContain("Öne Çıkan Paket'in tüm özellikleri");
    expect(normal.features.length).toBeGreaterThan(0);
    expect(featured.features.length).toBeGreaterThan(0);
  });
});

describe("isValidPackageAmount", () => {
  it("üç paketin tutarını da kabul eder; tutarsız tutarı reddeder", () => {
    const s = makeSettings({ membershipPrice: 1000, featuredPrice: 2000, webPrice: 3500 });
    expect(isValidPackageAmount(1000, s)).toBe(true);
    expect(isValidPackageAmount(2000, s)).toBe(true);
    expect(isValidPackageAmount(3500, s)).toBe(true);
    expect(isValidPackageAmount(999, s)).toBe(false);
    expect(isValidPackageAmount(0, s)).toBe(false);
  });

  it("geçersiz anahtar fırlatır", () => {
    const s = makeSettings();
    expect(() => packageAmount(s, "gold" as never)).toThrow(/Geçersiz paket/);
  });
});
