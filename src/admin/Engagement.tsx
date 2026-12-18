import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  ChevronsUpDown,
  Eye,
  MousePointerClick,
} from "lucide-react";
import { PanelHead } from "./AdminLayout";
import { EmptyState, ErrorBanner, Loading, StatCard } from "../components/ui";
import { formatDateTime } from "../lib/format";
import {
  DEFAULT_ENGAGEMENT_PAGE_SIZE,
  ENGAGEMENT_PAGE_SIZE_OPTIONS,
  engagementSummaryHasFiltered,
  engagementSummaryTotals,
  fetchEngagementCompaniesPage,
  fetchEngagementSummary,
  type EngagementCompanyAdminRow,
  type EngagementCompanySortKey,
  type EngagementEra,
  type EngagementSummary,
} from "../lib/dataSource";
import {
  ENGAGEMENT_KINDS,
  resolveEngagementRule,
  zeroEngagementCounts,
} from "../lib/engagement";
import { getSettings, listCompanies, listEngagementCounters } from "../lib/repo";
import { localEngagementSummary } from "../lib/engagementLocal";
import { normalizeSearch } from "../lib/slug";
import { isSupabaseConfigured } from "../lib/supabase";
import type { EngagementKind, EngagementRule } from "../lib/types";

/*
 * ZİYARET VE ETKİLEŞİMLER
 *
 * Özet (tür başına toplamlar) ve firma bazlı liste artık tüm tabloyu
 * indirmeden sunucudan okunur (0034):
 *  - Özet: `engagement_public_summary` RPC'si → yalnız toplamlar.
 *  - Detay: `engagement_companies_page` RPC'si → sunucu taraflı arama,
 *    sıralama ve sayfalama; kullanıcı "Kayıtları yükle" deyince çağrılır.
 *
 * Sayaçlar firma + tür başına birikimli tek satırdır; olay geçmişi yoktur.
 * Bu yüzden tarih aralığı filtresi uygulanmaz; yalnız son güncelleme zamanı
 * gösterilir. Mevcut sayaç değerleri ve sayım mantığı değiştirilmez.
 *
 * 0033 DÖNEM AYRIMI: sayaç iki dönemi birden taşır —
 *   yeni = `filtered_count` (0033 sonrası), eski = `count − filtered_count`.
 * Dönem anahtarı yalnız bu iki değeri seçer; İKİ DÖNEM ASLA TOPLANMAZ.
 * 0033 henüz koşulmadıysa (kolon yok) anahtar gizlenir, tek dönem gösterilir.
 */

type SortDir = "asc" | "desc";

const COLUMNS: Array<{ kind: EngagementKind; short: string }> = [
  { kind: "profil", short: "Profil" },
  { kind: "telefon", short: "Telefon" },
  { kind: "whatsapp", short: "WhatsApp" },
  { kind: "yol", short: "Yol tarifi" },
  { kind: "instagram", short: "Instagram" },
  { kind: "web", short: "Web sitesi" },
];

const numberFormat = new Intl.NumberFormat("tr-TR");
const SEARCH_DEBOUNCE_MS = 250;

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/**
 * Seçili dönem sayacı için bir sonraki bildirim eşiği (yoksa null).
 * Eşikler dönem sayacından değerlendirilir (0033); ayarlar değişmez.
 */
function nextThreshold(count: number, rule: EngagementRule): number | null {
  if (!rule.enabled || !Number.isFinite(count) || count < 0) return null;
  const candidates: number[] = [];
  if (rule.tier1Enabled && rule.tier1Interval >= 1) {
    candidates.push(rule.tier1Interval * (Math.floor(count / rule.tier1Interval) + 1));
  }
  if (rule.tier2Enabled && rule.tier2Start >= 1) {
    let step = rule.tier2Start;
    while (step <= count) step *= 2;
    candidates.push(step);
  }
  return candidates.length ? Math.min(...candidates) : null;
}

interface PageFilters {
  q: string;
  era: EngagementEra;
  sort: EngagementCompanySortKey;
  dir: SortDir;
}

/** Demo modu: sunucu RPC'sinin arama/sıralama/dönem/sayfalama karşılığı. */
function localCompaniesPage(
  filters: PageFilters,
  page: number,
  pageSize: number,
): { rows: EngagementCompanyAdminRow[]; total: number } {
  const counters = listEngagementCounters();
  const byCompany = new Map<string, Record<EngagementKind, number>>();

  for (const counter of counters) {
    let counts = byCompany.get(counter.companyId);
    if (!counts) {
      counts = zeroEngagementCounts();
      byCompany.set(counter.companyId, counts);
    }
    const filtered = counter.filteredCount ?? 0;
    counts[counter.kind] =
      filters.era === "new"
        ? filtered
        : filters.era === "old"
          ? Math.max(0, counter.count - filtered)
          : counter.count;
  }

  const needle = normalizeSearch(filters.q);
  const rows: EngagementCompanyAdminRow[] = [];
  for (const company of listCompanies({ includeUnpublished: true })) {
    const counts = byCompany.get(company.id);
    if (!counts) continue;
    if (needle && !normalizeSearch(company.name).includes(needle)) continue;
    const total = ENGAGEMENT_KINDS.reduce((sum, kind) => sum + counts[kind], 0);
    // Seçili dönemde hiç etkileşimi olmayan firma listeye girmez (0034 RPC ile aynı).
    if (total <= 0) continue;
    rows.push({
      companyId: company.id,
      name: company.name,
      published: company.published,
      counts,
      total,
    });
  }

  const direction = filters.dir === "asc" ? 1 : -1;
  rows.sort((a, b) => {
    let order: number;
    if (filters.sort === "name") order = a.name.localeCompare(b.name, "tr");
    else if (filters.sort === "total") order = a.total - b.total;
    else order = a.counts[filters.sort] - b.counts[filters.sort];
    return order !== 0 ? order * direction : a.name.localeCompare(b.name, "tr");
  });

  const start = (Math.max(1, page) - 1) * pageSize;
  return { rows: rows.slice(start, start + pageSize), total: rows.length };
}

function SortButton({
  label,
  sortKey,
  active,
  dir,
  onSort,
  align,
}: {
  label: string;
  sortKey: EngagementCompanySortKey;
  active: boolean;
  dir: SortDir;
  onSort: (key: EngagementCompanySortKey) => void;
  align?: "end";
}) {
  return (
    <button
      type="button"
      className={`adm-sort ${active ? "is-active" : ""}`}
      style={align === "end" ? { justifyContent: "flex-end" } : undefined}
      onClick={() => onSort(sortKey)}
      aria-label={`${label} sütununa göre sırala`}
    >
      <span>{label}</span>
      {active ? (
        dir === "desc" ? (
          <ArrowDown size={12} strokeWidth={2.4} aria-hidden="true" />
        ) : (
          <ArrowUp size={12} strokeWidth={2.4} aria-hidden="true" />
        )
      ) : (
        <ChevronsUpDown size={12} strokeWidth={2} aria-hidden="true" className="adm-sort__idle" />
      )}
    </button>
  );
}

export default function AdminEngagement() {
  /* ---------- Özet (ilk açılışta yalnız bu okunur) ---------- */
  const [summary, setSummary] = useState<EngagementSummary | null>(null);
  const [summaryState, setSummaryState] = useState<"loading" | "ready" | "error">("loading");
  const [summaryError, setSummaryError] = useState<string | null>(null);
  const [summaryTick, setSummaryTick] = useState(0);
  const [era, setEra] = useState<"new" | "old">("new");

  /* ---------- Detay (kullanıcı isteyince yüklenir) ---------- */
  const [query, setQuery] = useState("");
  const [qApplied, setQApplied] = useState("");
  const [sortKey, setSortKey] = useState<EngagementCompanySortKey>("total");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_ENGAGEMENT_PAGE_SIZE);
  const [detailRequested, setDetailRequested] = useState(false);
  const [rows, setRows] = useState<EngagementCompanyAdminRow[]>([]);
  const [total, setTotal] = useState(0);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailTick, setDetailTick] = useState(0);

  const requestSeq = useRef(0);
  const filtersKeyRef = useRef("");

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setSummaryState("loading");
    setSummaryError(null);

    const load = async (): Promise<EngagementSummary> =>
      isSupabaseConfigured
        ? fetchEngagementSummary({ signal: controller.signal })
        : Promise.resolve(localEngagementSummary());

    void load()
      .then((value) => {
        if (!alive || controller.signal.aborted) return;
        setSummary(value);
        setSummaryState("ready");
      })
      .catch((err: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setSummaryError(errorText(err, "Etkileşim özeti okunamadı."));
        setSummaryState("error");
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [summaryTick]);

  useEffect(() => {
    const timer = window.setTimeout(() => setQApplied(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const hasFiltered = summary ? engagementSummaryHasFiltered(summary) : false;
  const effectiveEra: EngagementEra = hasFiltered ? era : "all";
  const filterKey = `${qApplied}\u0001${effectiveEra}\u0001${sortKey}\u0001${sortDir}\u0001${pageSize}`;

  useEffect(() => {
    // Filtre/sıralama/sayfa boyu değişince ilk sayfaya dön.
    if (filtersKeyRef.current !== filterKey) {
      filtersKeyRef.current = filterKey;
      if (page !== 1) {
        requestSeq.current += 1;
        setPage(1);
        return;
      }
    }
    if (!detailRequested) return;

    const seq = ++requestSeq.current;
    const controller = new AbortController();
    setDetailLoading(true);
    setDetailError(null);

    const filters: PageFilters = {
      q: qApplied,
      era: effectiveEra,
      sort: sortKey,
      dir: sortDir,
    };
    const load = async () =>
      isSupabaseConfigured
        ? fetchEngagementCompaniesPage(filters, page, pageSize, {
            signal: controller.signal,
          })
        : Promise.resolve(localCompaniesPage(filters, page, pageSize));

    void load()
      .then((result) => {
        if (seq !== requestSeq.current || controller.signal.aborted) return;
        setRows(result.rows);
        setTotal(result.total);
        setDetailLoading(false);
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current || controller.signal.aborted) return;
        setDetailError(errorText(err, "Firma kayıtları okunamadı."));
        setDetailLoading(false);
      });

    return () => controller.abort();
  }, [
    filterKey,
    detailRequested,
    page,
    pageSize,
    qApplied,
    effectiveEra,
    sortKey,
    sortDir,
    detailTick,
  ]);

  const totals = summary ? engagementSummaryTotals(summary, effectiveEra) : zeroEngagementCounts();
  const profileTotal = totals.profil;
  const interactionTotal = ENGAGEMENT_KINDS.reduce((sum, kind) => sum + totals[kind], 0);
  const companyCount = summary?.companyCount ?? 0;
  const lastUpdated = summary?.lastUpdated ?? null;

  const profilRule = resolveEngagementRule(getSettings(), "profil");
  const upcoming = nextThreshold(profileTotal, profilRule);
  const eraLabel = hasFiltered ? (era === "new" ? "yeni dönem" : "eski dönem") : "tüm dönemler";

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const rangeStart = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, total);

  const onSort = (key: EngagementCompanySortKey) => {
    if (key === sortKey) {
      setSortDir((current) => (current === "desc" ? "asc" : "desc"));
      return;
    }
    setSortKey(key);
    // Metin alfabetik başlar; sayısal sütunlar en yüksekten aşağı sıralanır.
    setSortDir(key === "name" ? "asc" : "desc");
  };

  const ariaSort = (key: EngagementCompanySortKey): "ascending" | "descending" | "none" =>
    sortKey === key ? (sortDir === "asc" ? "ascending" : "descending") : "none";

  return (
    <div className="panel-content">
      <PanelHead
        title="Ziyaret ve Etkileşimler"
        desc="Firma profillerindeki gerçek görüntülenme ve tıklamalar; firma ve tür bazında."
      />

      {summaryState === "loading" ? (
        <div className="card card__pad">
          <Loading label="Etkileşim özeti yükleniyor…" />
        </div>
      ) : summaryState === "error" ? (
        <div className="card card__pad">
          <ErrorBanner message={`Etkileşim özeti yüklenemedi: ${summaryError ?? "bilinmeyen hata"}`} />
          <div className="form-row mt-14">
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => setSummaryTick((tick) => tick + 1)}
            >
              Tekrar dene
            </button>
          </div>
        </div>
      ) : (
        <div className="stats-grid">
          <StatCard
            icon={<Eye size={20} strokeWidth={1.9} />}
            label="Toplam profil ziyareti"
            value={numberFormat.format(profileTotal)}
            hint={`${numberFormat.format(companyCount)} firmada sayım var · ${eraLabel}`}
          />
          <StatCard
            icon={<MousePointerClick size={20} strokeWidth={1.9} />}
            label="Toplam etkileşim"
            value={numberFormat.format(interactionTotal)}
            tone="primary"
            hint="Profil görüntülenmesi ve tüm tıklamalar"
          />
          <StatCard
            icon={<Activity size={20} strokeWidth={1.9} />}
            label="Son güncelleme"
            value={lastUpdated ? formatDateTime(lastUpdated) : "—"}
            hint={
              upcoming
                ? `Sonraki bildirim eşiği: ${numberFormat.format(upcoming)} · kalan ${numberFormat.format(
                    upcoming - profileTotal,
                  )} (${eraLabel})`
                : "Sayaçlar birikimli toplam tutar"
            }
          />
        </div>
      )}

      {hasFiltered && summaryState === "ready" ? (
        <div className="adm-filterbar">
          <div className="adm-filtergrid">
            <label className="adm-filter">
              <span>Dönem</span>
              <div className="adm-seg" role="group" aria-label="Dönem">
                {(["new", "old"] as const).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={era === key ? "is-active" : ""}
                    aria-pressed={era === key}
                    onClick={() => setEra(key)}
                  >
                    {key === "new" ? "Yeni (0033 sonrası)" : "Eski (0033 öncesi)"}
                  </button>
                ))}
              </div>
            </label>
          </div>
        </div>
      ) : null}

      {summaryState === "ready" && companyCount === 0 ? (
        <div className="card card__pad">
          <EmptyState
            icon={<Activity size={30} strokeWidth={1.5} aria-hidden="true" />}
            title="Henüz sayılmış ziyaret veya etkileşim yok"
            description="Firma profilleri görüntülendikçe ve iletişim bağlantılarına tıklandıkça sayaçlar burada firma bazında görünür. Yalnız yayındaki firmalarda sayım işler."
          />
        </div>
      ) : (
        <div className="card card__pad">
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 12,
              flexWrap: "wrap",
            }}
          >
            <div>
              <h3 style={{ fontWeight: 800, margin: 0 }}>Firma bazlı etkileşimler</h3>
              <p className="text-muted small" style={{ margin: "4px 0 0" }}>
                Arama, sıralama ve sayfalama sunucuda yapılır; yalnız görünen sayfa okunur.
              </p>
            </div>
            {!detailRequested ? (
              <button
                type="button"
                className="btn btn--sm btn--primary"
                onClick={() => setDetailRequested(true)}
              >
                Kayıtları yükle
              </button>
            ) : null}
          </div>

          {!detailRequested ? (
            <p className="text-muted small mt-14">
              Özet verileri hazır. Firma listesini görmek için “Kayıtları yükle” düğmesine
              dokunun.
            </p>
          ) : (
            <>
              <div
                className="mt-14"
                style={{
                  display: "flex",
                  gap: 10,
                  alignItems: "flex-end",
                  flexWrap: "wrap",
                }}
              >
                <label className="field" style={{ flex: "1 1 240px", minWidth: 200, maxWidth: 380 }}>
                  <span className="field__label">Firma adına göre ara</span>
                  <input
                    className="input"
                    type="search"
                    value={query}
                    placeholder="Firma adı yazın"
                    aria-label="Firma adına göre ara"
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </label>
                <label className="field" style={{ flex: "0 0 auto", width: 170 }}>
                  <span className="field__label">Sayfa başına kayıt</span>
                  <select
                    className="input"
                    aria-label="Sayfa başına kayıt sayısı"
                    value={pageSize}
                    onChange={(event) => setPageSize(Number(event.target.value))}
                  >
                    {ENGAGEMENT_PAGE_SIZE_OPTIONS.map((size) => (
                      <option key={size} value={size}>
                        {size} firma
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div
                className="mt-14"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  flexWrap: "wrap",
                }}
              >
                <span className="small text-muted">
                  Toplam <strong>{numberFormat.format(total)}</strong> firma
                  {total > 0
                    ? ` · ${numberFormat.format(rangeStart)}–${numberFormat.format(rangeEnd)} arası`
                    : ""}
                  {" · "}Sayfa <strong>{safePage}</strong> / <strong>{pageCount}</strong>
                </span>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setPage(1)}
                    disabled={detailLoading || safePage <= 1}
                    aria-label="İlk sayfa"
                  >
                    «
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                    disabled={detailLoading || safePage <= 1}
                  >
                    Önceki
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
                    disabled={detailLoading || safePage >= pageCount}
                  >
                    Sonraki
                  </button>
                  <button
                    type="button"
                    className="btn btn--sm"
                    onClick={() => setPage(pageCount)}
                    disabled={detailLoading || safePage >= pageCount}
                    aria-label="Son sayfa"
                  >
                    »
                  </button>
                </div>
              </div>

              {detailLoading ? <Loading label="Firma etkileşimleri yükleniyor…" /> : null}

              {detailError ? (
                <div className="mt-14">
                  <ErrorBanner message={`Firma kayıtları yüklenemedi: ${detailError}`} />
                  <div className="form-row mt-14">
                    <button
                      type="button"
                      className="btn btn--sm"
                      onClick={() => setDetailTick((tick) => tick + 1)}
                      disabled={detailLoading}
                    >
                      Tekrar dene
                    </button>
                  </div>
                </div>
              ) : null}

              {!detailLoading && !detailError && rows.length === 0 ? (
                qApplied ? (
                  <EmptyState
                    title="Aramanızla eşleşen firma yok"
                    description="Farklı bir firma adı deneyin veya aramayı temizleyin."
                    action={
                      <button type="button" className="btn btn--sm" onClick={() => setQuery("")}>
                        Aramayı temizle
                      </button>
                    }
                  />
                ) : (
                  <EmptyState
                    icon={<Activity size={30} strokeWidth={1.5} aria-hidden="true" />}
                    title="Bu sayfada kayıt yok"
                    description="Önceki sayfaya dönmek için sayfalama düğmelerini kullanın."
                  />
                )
              ) : null}

              {rows.length > 0 ? (
                <div className="table-wrap mt-14">
                  <table className="table" style={{ minWidth: 880 }}>
                    <caption className="sr-only">
                      Firma bazında profil görüntülenmesi, iletişim tıklamaları ve toplam etkileşim
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col" aria-sort={ariaSort("name")}>
                          <SortButton
                            label="Firma"
                            sortKey="name"
                            active={sortKey === "name"}
                            dir={sortDir}
                            onSort={onSort}
                          />
                        </th>
                        {COLUMNS.map((column) => (
                          <th key={column.kind} scope="col" aria-sort={ariaSort(column.kind)}>
                            <SortButton
                              label={column.short}
                              sortKey={column.kind}
                              active={sortKey === column.kind}
                              dir={sortDir}
                              onSort={onSort}
                            />
                          </th>
                        ))}
                        <th scope="col" aria-sort={ariaSort("total")}>
                          <SortButton
                            label="Toplam etkileşim"
                            sortKey="total"
                            active={sortKey === "total"}
                            dir={sortDir}
                            onSort={onSort}
                          />
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => (
                        <tr key={row.companyId}>
                          <td data-label="Firma">
                            <strong>{row.name}</strong>
                            {!row.published && (
                              <span className="text-muted small"> · yayında değil</span>
                            )}
                          </td>
                          {COLUMNS.map((column) => (
                            <td key={column.kind} data-label={column.short}>
                              {numberFormat.format(row.counts[column.kind])}
                            </td>
                          ))}
                          <td data-label="Toplam etkileşim">
                            <strong>{numberFormat.format(row.total)}</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </>
          )}
        </div>
      )}

      <p className="text-muted small mt-14">
        Sayaçlar birikimli toplamlardır; her firma ve etkileşim türü bağımsız sayılır. Olay bazlı
        kayıt tutulmadığından tarih aralığı filtresi yerine yalnız son güncelleme zamanı
        gösterilir. Bildirim eşikleri <strong>Ayarlar → Firma etkileşim sayaçları</strong>{" "}
        bölümünden yönetilir.
      </p>
    </div>
  );
}
