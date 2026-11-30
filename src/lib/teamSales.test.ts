import { describe, expect, it } from "vitest";
import {
  inSalesPeriod,
  periodStart,
  summarizeSales,
  type SalesPeriod,
} from "./teamSales";
import type { Sale } from "./types";

const NOW = new Date(2026, 10, 30, 12, 0); // 30 Kasım 2026, Pazartesi

function sale(
  id: string,
  repId: string | null,
  at: Date,
  amount: number,
  status: Sale["status"] = "odendi",
): Sale {
  return {
    id,
    repId,
    companyId: `co-${id}`,
    channel: "temsilci",
    amount,
    status,
    createdAt: at.toISOString(),
  };
}

describe("dönem başlangıçları", () => {
  it("bugün, hafta (pazartesi), ay ve yıl sınırlarını verir", () => {
    expect(periodStart("today", NOW)?.getTime()).toBe(new Date(2026, 10, 30).getTime());
    expect(periodStart("week", NOW)?.getTime()).toBe(new Date(2026, 10, 30).getTime());
    expect(periodStart("month", NOW)?.getTime()).toBe(new Date(2026, 10, 1).getTime());
    expect(periodStart("year", NOW)?.getTime()).toBe(new Date(2026, 0, 1).getTime());
    expect(periodStart("all", NOW)).toBeNull();
  });

  it("hafta ortasında pazartesiyi başlangıç alır", () => {
    const wednesday = new Date(2026, 11, 2, 9, 0); // 2 Aralık 2026, Çarşamba
    expect(periodStart("week", wednesday)?.getTime()).toBe(new Date(2026, 10, 30).getTime());
  });
});

describe("summarizeSales", () => {
  const sales: Sale[] = [
    sale("today", "r1", new Date(2026, 10, 30, 9), 100),
    sale("earlier-today", "r1", new Date(2026, 10, 30, 8), 200),
    sale("month", "r2", new Date(2026, 10, 1, 10), 300),
    sale("year", "r1", new Date(2026, 0, 5, 10), 400),
    sale("last-year", "r1", new Date(2025, 11, 31, 10), 500),
    sale("pending", "r1", new Date(2026, 10, 30, 10), 999, "potansiyel"),
    sale("cancelled", "r1", new Date(2026, 10, 30, 11), 888, "iptal"),
    sale("other-rep", "r3", new Date(2026, 10, 30, 10), 777),
    sale("direct", null, new Date(2026, 10, 30, 10), 666),
  ];

  const cases: Array<[SalesPeriod, number, number]> = [
    ["today", 2, 300],
    ["week", 2, 300],
    ["month", 3, 600],
    ["year", 4, 1000],
    ["all", 5, 1500],
  ];

  it.each(cases)("%s döneminde yalnız kesinleşmiş satışları sayar", (period, count, amount) => {
    expect(summarizeSales(sales, ["r1", "r2"], period, NOW)).toEqual({ count, amount });
  });

  it("onay tarihi varsa dönemi ona göre belirler", () => {
    const confirmedToday: Sale = {
      ...sale("late-confirm", "r1", new Date(2025, 0, 10), 250, "odendi"),
      confirmedAt: new Date(2026, 10, 30, 8).toISOString(),
    };
    expect(inSalesPeriod(confirmedToday, "today", NOW)).toBe(true);
    expect(summarizeSales([confirmedToday], ["r1"], "month", NOW)).toEqual({
      count: 1,
      amount: 250,
    });
  });

  it("personel listesi boşsa sıfır döner", () => {
    expect(summarizeSales(sales, [], "all", NOW)).toEqual({ count: 0, amount: 0 });
  });
});
