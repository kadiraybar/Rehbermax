import { useEffect, useRef, useState } from "react";
import { ErrorBanner, Loading } from "../components/ui";
import {
  DEFAULT_ENGAGEMENT_PAGE_SIZE,
  ENGAGEMENT_PAGE_SIZE_OPTIONS,
  fetchEngagementCountersPage,
  fetchEngagementNotificationsRecent,
  type EngagementCounterAdminRow,
  type EngagementNotificationAdminRow,
} from "../lib/dataSource";
import { ENGAGEMENT_KINDS, ENGAGEMENT_LABELS } from "../lib/engagement";
import { formatDateTime } from "../lib/format";
import {
  listCompanies,
  listEngagementCounters,
  listEngagementNotifications,
} from "../lib/repo";
import { normalizeSearch } from "../lib/slug";
import { isSupabaseConfigured } from "../lib/supabase";
import type { EngagementKind } from "../lib/types";

/**
 * AYARLAR — FİRMA ETKİLEŞİM SAYAÇLARI VE SON EŞİK BİLDİRİMLERİ
 *
 * Bu dosya Ayarlar'dan lazy (ayrı chunk) yüklenir. Sayaç tablosu artık
 * sunucu taraflı sayfalanır (50/100 firma): yalnız o sayfanın firma adları ve
 * sayaçları okunur, arama ve sayfalama Supabase'de yapılır. Sayaç/bildirim
 * sorguları birbirinden ve diğer ayarlardan bağımsızdır; unmount'ta iptal edilir.
 */

const SEARCH_DEBOUNCE_MS = 250;
const NOTIFICATION_LIMIT = 12;

const numberFormat = new Intl.NumberFormat("tr-TR");

const KIND_SHORT: Record<EngagementKind, string> = {
  profil: "Profil",
  telefon: "Telefon",
  whatsapp: "WhatsApp",
  yol: "Yol tarifi",
  instagram: "Instagram",
  web: "Web",
};

function emptyCounts(): Record<EngagementKind, number> {
  const counts = {} as Record<EngagementKind, number>;
  for (const kind of ENGAGEMENT_KINDS) counts[kind] = 0;
  return counts;
}

function errorText(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/** Demo modu: yerel küçük veri üzerinde aynı sayfalama ve arama davranışı. */
function loadLocalCountersPage(
  q: string,
  page: number,
  pageSize: number,
  withCount: boolean,
) {
  const companies = listCompanies({ includeUnpublished: true });
  const needle = normalizeSearch(q);
  const filtered = needle
    ? companies.filter((company) => normalizeSearch(company.name).includes(needle))
    : companies;
  const start = (page - 1) * pageSize;
  const pageCompanies = filtered.slice(start, start + pageSize);
  const countsByCompany = new Map<string, Record<EngagementKind, number>>();
  for (const counter of listEngagementCounters()) {
    let counts = countsByCompany.get(counter.companyId);
    if (!counts) {
      counts = emptyCounts();
      countsByCompany.set(counter.companyId, counts);
    }
    counts[counter.kind] = counter.count;
  }
  const rows: EngagementCounterAdminRow[] = pageCompanies.map((company) => ({
    companyId: company.id,
    name: company.name,
    published: company.published,
    counts: countsByCompany.get(company.id) ?? emptyCounts(),
  }));
  return { rows, total: withCount ? filtered.length : null };
}

function loadLocalNotifications(): EngagementNotificationAdminRow[] {
  const names = new Map(
    listCompanies({ includeUnpublished: true }).map((company) => [company.id, company.name]),
  );
  return listEngagementNotifications(NOTIFICATION_LIMIT).map((notification) => ({
    notification,
    companyName: names.get(notification.companyId) ?? "Silinmiş firma",
  }));
}

export default function EngagementDataSections() {
  return (
    <>
      <EngagementCountersCard />
      <EngagementNotificationsCard />
    </>
  );
}

function EngagementCountersCard() {
  const [query, setQuery] = useState("");
  const [qApplied, setQApplied] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_ENGAGEMENT_PAGE_SIZE);
  const [rows, setRows] = useState<EngagementCounterAdminRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const requestSeq = useRef(0);
  const countedKey = useRef("");
  const filtersKeyRef = useRef("");

  /** Arama yalnız kısa bir sessizlikten sonra uygulanır (tuş başına istek yok). */
  useEffect(() => {
    const timer = window.setTimeout(() => setQApplied(query.trim()), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [query]);

  const filterKey = `${qApplied}\u0001${pageSize}`;

  useEffect(() => {
    // Filtre veya sayfa boyu değişince ilk sayfaya dön; eski aralık istenmez.
    if (filtersKeyRef.current !== filterKey) {
      filtersKeyRef.current = filterKey;
      if (page !== 1) {
        requestSeq.current += 1;
        setPage(1);
        return;
      }
    }
    const seq = ++requestSeq.current;
    const controller = new AbortController();
    const countKey = `${filterKey}\u0001${reloadTick}`;
    const withCount = countedKey.current !== countKey;
    setLoading(true);
    setError(null);

    const load = async () => {
      if (isSupabaseConfigured) {
        return fetchEngagementCountersPage({ q: qApplied }, page, pageSize, {
          withCount,
          signal: controller.signal,
        });
      }
      return loadLocalCountersPage(qApplied, page, pageSize, withCount);
    };

    void load()
      .then((result) => {
        if (seq !== requestSeq.current || controller.signal.aborted) return;
        countedKey.current = countKey;
        setRows(result.rows);
        if (result.total !== null) setTotal(result.total);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current || controller.signal.aborted) return;
        setError(errorText(err, "Sayaçlar okunamadı."));
        setLoading(false);
      });

    return () => controller.abort();
  }, [filterKey, qApplied, page, pageSize, reloadTick]);

  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const rangeStart = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, total);

  return (
    <div className="card card__pad mt-18">
      <h3 style={{ fontWeight: 800 }}>Firma etkileşim sayaçları</h3>
      <p className="text-muted small">
        Yalnız gerçek ziyaret ve tıklamalar sayılır; firma bazında ve tür bazında bağımsızdır.
        Sayfa başına yalnız görünen firmaların sayaçları okunur. Değerler{" "}
        <strong>tüm dönemlerin toplamıdır</strong> (eski + yeni); dönem ayrımı Ziyaret ve
        Etkileşimler ekranında görünür.
      </p>

      <div
        className="mt-14"
        style={{
          display: "flex",
          gap: 10,
          alignItems: "flex-end",
          flexWrap: "wrap",
        }}
      >
        <label className="field" style={{ flex: "1 1 240px", minWidth: 200, maxWidth: 360 }}>
          <span className="field__label">Firma adıyla ara</span>
          <input
            className="input"
            type="search"
            placeholder="Firma adı yazın…"
            aria-label="Firma adıyla ara"
            value={query}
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
          gap: 10,
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
        }}
      >
        <span className="small text-muted">
          Toplam <strong>{numberFormat.format(total)}</strong> firma
          {total > 0 ? ` · ${numberFormat.format(rangeStart)}–${numberFormat.format(rangeEnd)} arası` : ""}
          {" · "}Sayfa <strong>{safePage}</strong> / <strong>{pageCount}</strong>
        </span>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setPage(1)}
            disabled={loading || safePage <= 1}
            aria-label="İlk sayfa"
          >
            «
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={loading || safePage <= 1}
          >
            Önceki
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
            disabled={loading || safePage >= pageCount}
          >
            Sonraki
          </button>
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setPage(pageCount)}
            disabled={loading || safePage >= pageCount}
            aria-label="Son sayfa"
          >
            »
          </button>
        </div>
      </div>

      {loading ? <Loading label="Firma etkileşim sayaçları yükleniyor…" /> : null}

      {error ? (
        <div className="mt-14">
          <ErrorBanner message={`Etkileşim sayaçları yüklenemedi: ${error}`} />
          <div className="form-row mt-14">
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => setReloadTick((tick) => tick + 1)}
              disabled={loading}
            >
              Tekrar dene
            </button>
          </div>
        </div>
      ) : null}

      {!loading && !error && rows.length === 0 ? (
        <p className="text-muted small mt-14">
          {qApplied ? "Aramanızla eşleşen firma yok." : "Henüz firma kaydı yok."}
        </p>
      ) : null}

      {rows.length > 0 ? (
        <div className="table-wrap mt-14">
          <table className="table" style={{ minWidth: 640 }}>
            <thead>
              <tr>
                <th>Firma</th>
                {ENGAGEMENT_KINDS.map((kind) => (
                  <th key={kind}>{KIND_SHORT[kind]}</th>
                ))}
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
                  {ENGAGEMENT_KINDS.map((kind) => (
                    <td
                      key={kind}
                      data-label={KIND_SHORT[kind]}
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      {numberFormat.format(row.counts[kind] ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}

function EngagementNotificationsCard() {
  const [rows, setRows] = useState<EngagementNotificationAdminRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setLoading(true);
    setError(null);

    const load = async () => {
      if (isSupabaseConfigured) {
        return fetchEngagementNotificationsRecent(NOTIFICATION_LIMIT, {
          signal: controller.signal,
        });
      }
      return loadLocalNotifications();
    };

    void load()
      .then((result) => {
        if (!alive || controller.signal.aborted) return;
        setRows(result);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setError(errorText(err, "Bildirimler okunamadı."));
        setLoading(false);
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [reloadTick]);

  return (
    <div className="card card__pad mt-18">
      <h3 style={{ fontWeight: 800 }}>
        Son eşik bildirimleri{rows.length > 0 ? ` (${rows.length})` : ""}
      </h3>
      <p className="text-muted small">
        Her firma için ayrı tutulur; aynı firma + tür + sayaç değeri tek satırdır.
      </p>

      {loading ? <Loading label="Son eşik bildirimleri yükleniyor…" /> : null}

      {error ? (
        <div className="mt-14">
          <ErrorBanner message={`Eşik bildirimleri yüklenemedi: ${error}`} />
          <div className="form-row mt-14">
            <button
              type="button"
              className="btn btn--sm"
              onClick={() => setReloadTick((tick) => tick + 1)}
              disabled={loading}
            >
              Tekrar dene
            </button>
          </div>
        </div>
      ) : null}

      {!loading && !error && rows.length === 0 ? (
        <p className="text-muted small mt-14">Henüz eşik aşılmadı.</p>
      ) : null}

      {rows.length > 0 ? (
        <div className="table-wrap mt-14">
          <table className="table" style={{ minWidth: 560 }}>
            <thead>
              <tr>
                <th>Firma</th>
                <th>Etkileşim</th>
                <th>Sayaç</th>
                <th>Kademe</th>
                <th>Tarih</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ notification, companyName }) => (
                <tr key={notification.id}>
                  <td data-label="Firma">
                    <strong>{companyName}</strong>
                  </td>
                  <td data-label="Etkileşim">{ENGAGEMENT_LABELS[notification.kind]}</td>
                  <td data-label="Sayaç" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {numberFormat.format(notification.count)}
                  </td>
                  <td data-label="Kademe">
                    {notification.tier === 2
                      ? notification.tier1Also
                        ? "Katlanan + sabit aralık"
                        : "Katlanan eşik"
                      : "Sabit aralık"}
                  </td>
                  <td data-label="Tarih">{formatDateTime(notification.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
