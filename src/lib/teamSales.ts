import type { Sale } from "./types";

/**
 * Ekip/personel satış özeti — yalnız GERÇEK satış kayıtlarından.
 *
 * "Satış" = kesinleşmiş satış (`status === "odendi"`); potansiyel ve iptal
 * sayılmaz. Dönem, onay tarihi varsa onu (confirmedAt), yoksa kayıt tarihini
 * (createdAt) kullanır — Reports.tsx ile aynı kural.
 */
export type SalesPeriod = "today" | "week" | "month" | "year" | "all";

export const SALES_PERIODS: ReadonlyArray<{ key: SalesPeriod; label: string }> = [
  { key: "today", label: "Bugün" },
  { key: "week", label: "Bu hafta" },
  { key: "month", label: "Bu ay" },
  { key: "year", label: "Bu yıl" },
  { key: "all", label: "Tüm zamanlar" },
];

/** Dönem başlangıcı; "all" için null. Hafta pazartesi başlar. */
export function periodStart(period: SalesPeriod, now = new Date()): Date | null {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  switch (period) {
    case "today":
      return day;
    case "week":
      day.setDate(day.getDate() - ((day.getDay() + 6) % 7));
      return day;
    case "month":
      return new Date(now.getFullYear(), now.getMonth(), 1);
    case "year":
      return new Date(now.getFullYear(), 0, 1);
    case "all":
      return null;
  }
}

export function isConfirmedSale(sale: Sale): boolean {
  return sale.status === "odendi";
}

export function saleDate(sale: Sale): Date {
  return new Date(sale.confirmedAt ?? sale.createdAt);
}

export function inSalesPeriod(sale: Sale, period: SalesPeriod, now = new Date()): boolean {
  const start = periodStart(period, now);
  return !start || saleDate(sale).getTime() >= start.getTime();
}

export interface SalesSummary {
  count: number;
  amount: number;
}

/** Verilen personellerin dönemdeki kesinleşmiş satış adedi ve tutarı. */
export function summarizeSales(
  sales: readonly Sale[],
  repIds: readonly string[],
  period: SalesPeriod,
  now = new Date(),
): SalesSummary {
  const ids = new Set(repIds);
  let count = 0;
  let amount = 0;
  for (const sale of sales) {
    if (!sale.repId || !ids.has(sale.repId)) continue;
    if (!isConfirmedSale(sale) || !inSalesPeriod(sale, period, now)) continue;
    count += 1;
    amount += sale.amount;
  }
  return { count, amount };
}
