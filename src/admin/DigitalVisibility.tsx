import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Camera,
  Eye,
  Globe,
  MessageCircle,
  MousePointerClick,
  Navigation,
  Phone,
  RefreshCw,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { formatDateTime } from "../lib/format";
import {
  engagementSummaryTotals,
  fetchEngagementCompaniesPage,
  fetchEngagementSummary,
  type EngagementCompanyAdminRow,
  type EngagementSummary,
} from "../lib/dataSource";
import { ENGAGEMENT_KINDS, zeroEngagementCounts } from "../lib/engagement";
import { localEngagementSummary } from "../lib/engagementLocal";
import { listCompanies, listEngagementCounters } from "../lib/repo";
import { isSupabaseConfigured } from "../lib/supabase";
import type { EngagementKind } from "../lib/types";

/*
 * DİJİTAL GÖRÜNÜRLÜK — İşlem Merkezi'nin kompakt ölçüm şeridi
 *
 * Veri tüm sayaç tablosunu indirmeden sunucudan özetle okunur
 * (`engagement_public_summary` RPC'si) ve ilk 15 firma sunucu taraflı
 * sayfalı sorgudan gelir (0034). Böylece Dashboard açılışı ağır tablo
 * indirmesi yapmaz; panel "Yenile" aynı özet sorgusunu yineler.
 *
 * Sayaçlar firma + tür başına BİRİKİMLİ toplamdır; olay geçmişi
 * saklanmadığı için günlük ya da haftalık büyüme grafiği üretilmez.
 * Mevcut 0018 sayaç mantığı ve kayıt yapısı değiştirilmez.
 */

const numberFormat = new Intl.NumberFormat("tr-TR");
const timeFormat = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });

const STAT_ITEMS: Array<{
  kind: EngagementKind;
  label: string;
  icon: LucideIcon;
  iconClass?: string;
}> = [
  { kind: "profil", label: "Profil görüntülenmesi", icon: Eye },
  { kind: "telefon", label: "Telefon", icon: Phone, iconClass: "dv__stat-icon--phone" },
  { kind: "whatsapp", label: "WhatsApp", icon: MessageCircle, iconClass: "dv__stat-icon--whatsapp" },
  { kind: "yol", label: "Yol tarifi", icon: Navigation, iconClass: "dv__stat-icon--neutral" },
  { kind: "instagram", label: "Instagram", icon: Camera, iconClass: "dv__stat-icon--camera" },
  { kind: "web", label: "Web sitesi", icon: Globe, iconClass: "dv__stat-icon--web" },
];

/** Demo modu: yerel sayaçlardan aynı özet ve ilk 15 listesini üretir. */
function localVisibility(): { summary: EngagementSummary; top: EngagementCompanyAdminRow[] } {
  const counters = listEngagementCounters();
  const perCompany = new Map<
    string,
    { counts: Record<EngagementKind, number>; total: number }
  >();

  for (const counter of counters) {
    let entry = perCompany.get(counter.companyId);
    if (!entry) {
      entry = { counts: zeroEngagementCounts(), total: 0 };
      perCompany.set(counter.companyId, entry);
    }
    entry.counts[counter.kind] += counter.count;
    entry.total += counter.count;
  }

  const companiesById = new Map(
    listCompanies({ includeUnpublished: true }).map((company) => [company.id, company]),
  );
  const top: EngagementCompanyAdminRow[] = [];
  for (const [companyId, entry] of perCompany) {
    if (entry.counts.profil <= 0) continue;
    const company = companiesById.get(companyId);
    top.push({
      companyId,
      name: company?.name ?? "Firma kaydı yok",
      published: company?.published ?? false,
      counts: entry.counts,
      total: entry.total,
    });
  }
  top.sort(
    (a, b) =>
      b.counts.profil - a.counts.profil ||
      b.total - a.total ||
      a.name.localeCompare(b.name, "tr"),
  );

  return {
    summary: localEngagementSummary(counters),
    top: top.slice(0, 15),
  };
}

export default function DigitalVisibility() {
  const [tick, setTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  const [summary, setSummary] = useState<EngagementSummary | null>(null);
  const [top, setTop] = useState<EngagementCompanyAdminRow[]>([]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  /** Bu görünümün sunucudan okunduğu an — "son sayım" tarihinden ayrıdır. */
  const [readAt, setReadAt] = useState(() => new Date());
  const hasDataRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setRefreshError(null);
    if (!hasDataRef.current) {
      setLoadState("loading");
      setLoadError(null);
    }

    const load = async (): Promise<{
      summary: EngagementSummary;
      top: EngagementCompanyAdminRow[];
    }> => {
      if (isSupabaseConfigured) {
        const [nextSummary, page] = await Promise.all([
          fetchEngagementSummary({ signal: controller.signal }),
          fetchEngagementCompaniesPage(
            { q: "", era: "all", sort: "profil", dir: "desc" },
            1,
            15,
            { signal: controller.signal },
          ),
        ]);
        return { summary: nextSummary, top: page.rows };
      }
      return Promise.resolve(localVisibility());
    };

    void load()
      .then((result) => {
        if (!alive || controller.signal.aborted) return;
        setSummary(result.summary);
        setTop(result.top);
        setReadAt(new Date());
        hasDataRef.current = true;
        setLoadState("ready");
        setRefreshing(false);
      })
      .catch((err: unknown) => {
        if (!alive || controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : "Etkileşim verileri okunamadı.";
        if (hasDataRef.current) {
          setRefreshError(message);
        } else {
          setLoadError(message);
          setLoadState("error");
        }
        setRefreshing(false);
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [tick]);

  const refresh = () => {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshError(null);
    setTick((current) => current + 1);
  };

  const totals = summary ? engagementSummaryTotals(summary, "all") : zeroEngagementCounts();
  const interactionTotal = ENGAGEMENT_KINDS.reduce((sum, kind) => sum + totals[kind], 0);
  const share = (value: number) =>
    interactionTotal > 0 ? Math.round((value / interactionTotal) * 100) : 0;
  const peak = top.reduce((max, row) => Math.max(max, row.counts.profil), 0);
  const lastUpdated = summary?.lastUpdated ?? null;

  return (
    <section className="dv dv--compact" aria-labelledby="dv-title">
      <header className="dv__head">
        <div className="dv__intro">
          <p className="dv__eyebrow">
            <TrendingUp size={13} strokeWidth={2.2} aria-hidden="true" />
            Dijital Görünürlük
          </p>
          <h2 id="dv-title" className="dv__title">
            Ziyaret ve etkileşim özeti
          </h2>
        </div>
        <div className="dv__head-actions">
          <button
            type="button"
            className={`dv__refresh${refreshing ? " dv__refresh--busy" : ""}`}
            onClick={refresh}
            disabled={refreshing || loadState === "loading"}
            aria-busy={refreshing || loadState === "loading"}
            title="Özet sayaçları sunucudan yeniden oku"
          >
            <RefreshCw size={13} strokeWidth={2.2} aria-hidden="true" />
            {refreshing ? "Yenileniyor…" : "Yenile"}
          </button>
          <Link className="dv__all" to="/yonetim/etkilesimler">
            Tümünü Gör
            <ArrowRight size={14} strokeWidth={2.1} aria-hidden="true" />
          </Link>
        </div>
      </header>

      {loadState === "error" ? (
        <p className="dv__refresh-error" role="status">
          Etkileşim özeti yüklenemedi{loadError ? `: ${loadError}` : "."}{" "}
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setTick((current) => current + 1)}
          >
            Tekrar dene
          </button>
        </p>
      ) : refreshError ? (
        <p className="dv__refresh-error" role="status">
          {refreshError}
        </p>
      ) : null}

      {loadState === "loading" ? (
        <div className="dv__loading" role="status" aria-busy="true">
          <span className="sr-only">Etkileşim verileri yükleniyor</span>
          <span className="dv__loading-bar" style={{ width: "44%" }} />
          <span className="dv__loading-bar" style={{ width: "78%" }} />
          <span className="dv__loading-bar" style={{ width: "58%" }} />
        </div>
      ) : loadState === "ready" ? (
        <>
          <div className="dv__body">
            <div className="dv__overview">
              {/* Öne çıkan toplam etkileşim */}
              <div className="dv__total">
                <span className="dv__total-label">
                  <MousePointerClick size={14} strokeWidth={2.1} aria-hidden="true" />
                  Toplam etkileşim
                </span>
                <strong className="dv__total-value">
                  {numberFormat.format(interactionTotal)}
                </strong>
                <span className="dv__total-note">Profil görüntülenmesi ve tüm tıklamalar</span>
              </div>

              {/* Altı izlenen metrik — tek şeritte, sıfır veride de aynı yükseklik */}
              <div className="dv__strip">
                {STAT_ITEMS.map(({ kind, label, icon: Icon, iconClass }) => (
                  <div className="dv__stat" key={kind}>
                    <span className={`dv__stat-icon ${iconClass ?? ""}`}>
                      <Icon size={15} strokeWidth={2} aria-hidden="true" />
                    </span>
                    <span className="dv__stat-body">
                      <span className="dv__stat-label">{label}</span>
                      <span className="dv__stat-value">{numberFormat.format(totals[kind])}</span>
                    </span>
                    <span
                      className="dv__stat-share"
                      aria-label={`Etkileşimlerin yüzde ${share(totals[kind])}`}
                    >
                      %{share(totals[kind])}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {top.length === 0 ? (
              <p className="dv__zero">
                Henüz ziyaret sayımı yok. Yayındaki firma profilleri görüntülendikçe burada
                listelenir.
              </p>
            ) : (
              <div className="dv__top">
                <h3 className="dv__top-title">
                  En çok ziyaret edilen
                  <span>İlk 15 firma</span>
                </h3>
                <ol className="dv__list">
                  {top.map((row, index) => {
                    const visits = row.counts.profil;
                    const width =
                      peak > 0 ? Math.max(6, Math.round((visits / peak) * 100)) : 0;
                    return (
                      <li key={row.companyId} className="dv__row">
                        <span className="dv__rank">{String(index + 1).padStart(2, "0")}</span>
                        <span className="dv__row-body">
                          <span className="dv__row-line">
                            <Link className="dv__row-name" to="/yonetim/etkilesimler">
                              {row.name}
                            </Link>
                            <span className="dv__row-count">
                              {numberFormat.format(visits)}
                              <em>ziyaret</em>
                            </span>
                          </span>
                          <span className="dv__track" aria-hidden="true">
                            <span className="dv__fill" style={{ width: `${width}%` }} />
                          </span>
                          <span className="dv__row-meta">
                            {numberFormat.format(row.total)} etkileşim
                            {index === 0 ? " · en yüksek" : ""}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </div>

          <details className="dv__more">
            <summary>Sayaç ayrıntıları ve yöntem</summary>
            <p>
              Sayaçlar firma ve tür başına birikimli toplamdır; olay geçmişi tutulmadığı için
              günlük ya da haftalık büyüme grafiği gösterilmez. &quot;Son sayım&quot; en yeni
              ziyaretin saatidir, sayfanın açıldığı saat değildir; yeni ziyaret gelmedikçe
              değişmez.
              {lastUpdated ? <> Son sayım: {formatDateTime(lastUpdated)}.</> : null} Bu görünüm{" "}
              {timeFormat.format(readAt)} itibarıyla okundu.
            </p>
          </details>
        </>
      ) : null}
    </section>
  );
}
