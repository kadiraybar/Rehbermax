import type { EngagementSummary } from "./dataSource";
import { ENGAGEMENT_KINDS, zeroEngagementCounts } from "./engagement";
import { listEngagementCounters } from "./repo";
import type { EngagementCounter } from "./types";

/**
 * Demo modu: yerel sayaçlardan tür başına özeti üretir.
 * Supabase modunda aynı özet `engagement_public_summary` RPC'sinden gelir.
 */
export function localEngagementSummary(
  counters: readonly EngagementCounter[] = listEngagementCounters(),
): EngagementSummary {
  const totals = zeroEngagementCounts();
  const filtered = zeroEngagementCounts();
  let hasFiltered = false;
  const companies = new Set<string>();
  let lastUpdated: string | null = null;

  for (const counter of counters) {
    totals[counter.kind] += counter.count;
    if (counter.filteredCount !== undefined) {
      hasFiltered = true;
      filtered[counter.kind] += counter.filteredCount;
    }
    companies.add(counter.companyId);
    if (!lastUpdated || counter.updatedAt > lastUpdated) lastUpdated = counter.updatedAt;
  }

  return {
    rows: ENGAGEMENT_KINDS.map((kind) => ({
      kind,
      total: totals[kind],
      filtered: hasFiltered ? filtered[kind] : null,
    })),
    companyCount: companies.size,
    lastUpdated,
  };
}
