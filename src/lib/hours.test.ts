import { afterEach, describe, expect, it, vi } from "vitest";
import { isOpenNow } from "./hours";
import type { CompanyHours } from "./types";

/** 4 Aralık 2026 Cuma (getDay() = 5) — hafta içi dalını sınar. */
function atLocalTime(hour: number, minute = 0): void {
  vi.setSystemTime(new Date(2026, 11, 4, hour, minute, 0, 0));
}

describe("isOpenNow", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("geçerli saat aralığında açık/kapalı hesabını korur", () => {
    vi.useFakeTimers();
    const hours: CompanyHours = {
      weekday: "09:00 - 18:00",
      saturday: "Kapalı",
      sunday: "Kapalı",
    };

    atLocalTime(9);
    expect(isOpenNow(hours)).toBe(true);
    atLocalTime(10);
    expect(isOpenNow(hours)).toBe(true);
    atLocalTime(18);
    expect(isOpenNow(hours)).toBe(false);
    atLocalTime(20);
    expect(isOpenNow(hours)).toBe(false);
  });

  it("boş hours nesnesinde çökmez; bozuk veri kapalı gösterilmez", () => {
    expect(() => isOpenNow({} as CompanyHours)).not.toThrow();
    expect(isOpenNow({} as CompanyHours)).toBe(true);
  });

  it("null hours ve eksik hafta içi alanında çökmez", () => {
    expect(() => isOpenNow(null)).not.toThrow();
    expect(() => isOpenNow(undefined)).not.toThrow();
    expect(() => isOpenNow({ saturday: "09:00 - 18:00" } as CompanyHours)).not.toThrow();
  });

  it("yalnızca weekday dolu kayıtta hafta içi kararı verir", () => {
    vi.useFakeTimers();
    const hours = { weekday: "09:00 - 18:00" } as CompanyHours;

    atLocalTime(10);
    expect(isOpenNow(hours)).toBe(true);
    atLocalTime(20);
    expect(isOpenNow(hours)).toBe(false);
  });
});
