import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Eye,
  MessageCircle,
  MousePointerClick,
  Phone,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { formatDateTime } from "../lib/format";
import { ENGAGEMENT_TABLES } from "../lib/dataSource";
import { isSupabaseConfigured } from "../lib/supabase";
import {
  companyIndex,
  ensureTables,
  fetchEngagementStats,
  getLoadedTables,
  listEngagementCounters,
  reloadEngagementTables,
} from "../lib/repo";
import type { EngagementStats } from "../lib/repo";
import { ENGAGEMENT_KINDS } from "../lib/engagement";
import type { EngagementCounter, EngagementKind } from "../lib/types";

/*
 * DİJİTAL GÖRÜNÜRLÜK — İşlem Merkezi'nin kompakt ölçüm şeridi
 *
 * Veri yalnız mevcut 0018 sayaç tablosundan (`listEngagementCounters`) ve
 * firma adları için O(1) şirket indeksinden okunur. Sayaçlar firma + tür
 * başına BİRİKİMLİ toplam tutar; olay geçmişi saklanmadığı için günlük ya da
 * haftalık büyüme grafiği bu bölümde de üretilmez.
 *
 * Panel `useAdminLiveUpdates` + `emitLiveDataChanged` ile yenilenen repo
 * belleğini okur; "Yenile" düğmesi aynı okumayı isteğe bağlı olarak tekrar
 * çalıştırır (yeni bir veri yolu veya RPC eklenmez).
 *
 * Yerleşim: dört sayaç tek şeritte; ilk 15 firma yalnız gerçek ziyaret verisi
 * varsa listelenir. Yöntem notu katlanır `details` içinde tutulur ki sıfır
 * veride panel gereksiz yükseklik kaplamasın.
 */

const numberFormat = new Intl.NumberFormat("tr-TR");
const timeFormat = new Intl.DateTimeFormat("tr-TR", { hour: "2-digit", minute: "2-digit" });

/** 0033 bot dışlama nedenleri → panel etiketi (yalnız sayı saklanır). */
const BOT_REASON_LABELS: Record<string, string> = {
  verified: "Google doğrulandı",
  unverified: "doğrulanamayan Google UA",
  dns_timeout: "DNS zaman aşımı",
  known_crawler: "bilinen AI/arama tarayıcısı",
};

interface TopRow {
  id: string;
  name: string;
  visits: number;
  total: number;
}

function emptyTotals(): Record<EngagementKind, number> {
  const totals = {} as Record<EngagementKind, number>;
  for (const kind of ENGAGEMENT_KINDS) totals[kind] = 0;
  return totals;
}

export default function DigitalVisibility() {
  const [tick, setTick] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);
  /** 0033 gözlem sayaçları: bot filtresi + rate-limit aşımı (opsiyonel). */
  const [stats, setStats] = useState<EngagementStats | null>(null);
  /** Bu görünümün sunucudan okunduğu an — "son sayım" tarihinden ayrıdır. */
  const [readAt, setReadAt] = useState(() => new Date());
  /*
   * A — ARKA PLAN YÜKLEME: dashboard'un kritik veri turunda etkileşim
   * tabloları yok (routeTables). Sayaçlar gelene kadar iskelet gösterilir;
   * böylece "yüklenmedi" ile "gerçek 0" birbirinden ayrılır. `ensureTables`
   * tek-uçuşu sayesinde /yonetim/etkilesimler kapısı bu turu paylaşır —
   * veri iki kez inmez. Hata durumunda "Tekrar dene" aynı yolu kullanır.
   */
  const engagementLoaded = () =>
    !isSupabaseConfigured || getLoadedTables().includes(ENGAGEMENT_TABLES[0]);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">(() =>
    engagementLoaded() ? "ready" : "loading",
  );
  const [loadAttempt, setLoadAttempt] = useState(0);

  useEffect(() => {
    if (engagementLoaded()) return;
    let alive = true;
    ensureTables(ENGAGEMENT_TABLES)
      .then(() => {
        if (!alive) return;
        setReadAt(new Date());
        setLoadState("ready");
        setTick((tick) => tick + 1);
      })
      .catch(() => {
        // Hata yalnız bu görünüme düşer: panel açılışı engellenmez.
        if (alive) setLoadState("error");
      });
    return () => {
      alive = false;
    };
  }, [loadAttempt]);

  /*
   * 0033 gözlem sayaçları (bot filtresi + rate-limit aşımı). Ayrı tur:
   * sayaç tabloları yüklenmeden de denenebilir, hata paneli düşürmez
   * (0033 henüz koşulmadıysa tablolar yok → boş döner).
   */
  useEffect(() => {
    if (loadState !== "ready") return;
    let alive = true;
    fetchEngagementStats()
      .then((value) => {
        if (alive) setStats(value);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [loadState, loadAttempt, tick]);

  /*
   * "Yenile" SUNUCUDAN okur (repo.reloadEngagementTables): yalnız yeniden
   * çizmek bayat veriyi gösterirdi. Demo modda repo isteği atlar, veri
   * zaten yereldir.
   */
  const refresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    setRefreshError(null);
    try {
      await reloadEngagementTables();
      setReadAt(new Date());
      setTick((tick) => tick + 1);
    } catch (error) {
      setRefreshError(
        error instanceof Error ? error.message : "Sayaçlar yenilenemedi. Tekrar deneyin.",
      );
    } finally {
      setRefreshing(false);
    }
  };

  const counters = listEngagementCounters();
  const companiesById = companyIndex();

  const totals = emptyTotals();
  const perCompany = new Map<string, { visits: number; total: number }>();
  for (const counter of counters) {
    totals[counter.kind] += counter.count;
    let entry = perCompany.get(counter.companyId);
    if (!entry) {
      entry = { visits: 0, total: 0 };
      perCompany.set(counter.companyId, entry);
    }
    entry.total += counter.count;
    if (counter.kind === "profil") entry.visits += counter.count;
  }

  const top: TopRow[] = [];
  for (const [companyId, entry] of perCompany) {
    if (entry.visits <= 0) continue;
    top.push({
      id: companyId,
      name: companiesById.get(companyId)?.name ?? "Firma kaydı yok",
      visits: entry.visits,
      total: entry.total,
    });
  }
  top.sort((a, b) => b.visits - a.visits || b.total - a.total || a.name.localeCompare(b.name, "tr"));
  const leaders = top.slice(0, 15);
  const peak = leaders[0]?.visits ?? 0;

  const visitTotal = totals.profil;
  const interactionTotal = counters.reduce((sum, counter) => sum + counter.count, 0);
  const lastUpdated = counters.reduce<string | null>(
    (latest, counter) => (!latest || counter.updatedAt > latest ? counter.updatedAt : latest),
    null,
  );
  const share = (value: number) =>
    interactionTotal > 0 ? Math.round((value / interactionTotal) * 100) : 0;

  /*
   * 0033 DÖNEM AYRIMI — iki dönem ASLA toplanmaz:
   *   yeni   = filtered_count (0033 sonrası; yeni eşikler bundan sayılır),
   *   eski   = count − filtered_count (0033 öncesi geçmiş, değişmez).
   * 0033 henüz koşulmadıysa (kolon yok) sayaçlar tek dönemde gösterilir.
   */
  const hasFiltered = counters.some((counter) => counter.filteredCount !== undefined);
  const newValue = (counter: EngagementCounter) =>
    hasFiltered ? counter.filteredCount ?? 0 : counter.count;
  const legacyValue = (counter: EngagementCounter) =>
    hasFiltered ? Math.max(0, counter.count - (counter.filteredCount ?? 0)) : 0;
  const sumWhere = (value: (counter: EngagementCounter) => number, only?: EngagementKind) =>
    counters.reduce((sum, counter) => (only && counter.kind !== only ? sum : sum + value(counter)), 0);
  const eraNew = { profil: sumWhere(newValue, "profil"), total: sumWhere(newValue) };
  const eraOld = { profil: sumWhere(legacyValue, "profil"), total: sumWhere(legacyValue) };

  /* 0033 gözlem satırı: bot dışlamaları + rate-limit aşımı (ham IP/UA yok). */
  const botTotal = stats?.bots.reduce((sum, row) => sum + row.count, 0) ?? 0;
  const botReasons = (stats?.bots ?? [])
    .filter((row) => row.count > 0)
    .sort((a, b) => b.count - a.count)
    .map((row) => `${BOT_REASON_LABELS[row.reason] ?? row.reason}: ${numberFormat.format(row.count)}`);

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
            onClick={() => void refresh()}
            disabled={refreshing || loadState === "loading"}
            aria-busy={refreshing || loadState === "loading"}
            title="Sayaçları sunucudan yeniden oku"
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
          Etkileşim sayaçları yüklenemedi.{" "}
          <button
            type="button"
            className="btn btn--sm"
            onClick={() => setLoadAttempt((n) => n + 1)}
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
        /* A: sayaçlar gelene kadar iskelet — yüklenmemiş veri gerçek 0 sayılmaz. */
        <div className="dv__loading" role="status" aria-busy="true">
          <span className="sr-only">Etkileşim verileri yükleniyor</span>
          <span className="dv__loading-bar" style={{ width: "44%" }} />
          <span className="dv__loading-bar" style={{ width: "78%" }} />
          <span className="dv__loading-bar" style={{ width: "58%" }} />
        </div>
      ) : (
        <>
      {/* Dört sayaç — tek satırda, sıfır veride de aynı yükseklik. */}
      <div className="dv__strip">
        <div className="dv__stat">
          <span className="dv__stat-icon">
            <Eye size={16} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="dv__stat-body">
            <span className="dv__stat-label">Profil ziyareti</span>
            <span className="dv__stat-value">{numberFormat.format(visitTotal)}</span>
          </span>
        </div>

        <div className="dv__stat dv__stat--accent">
          <span className="dv__stat-icon">
            <MousePointerClick size={16} strokeWidth={1.9} aria-hidden="true" />
          </span>
          <span className="dv__stat-body">
            <span className="dv__stat-label">Toplam etkileşim</span>
            <span className="dv__stat-value">{numberFormat.format(interactionTotal)}</span>
          </span>
        </div>

        <div className="dv__stat">
          <span className="dv__stat-icon dv__stat-icon--phone">
            <Phone size={15} strokeWidth={2} aria-hidden="true" />
          </span>
          <span className="dv__stat-body">
            <span className="dv__stat-label">Telefon</span>
            <span className="dv__stat-value">{numberFormat.format(totals.telefon)}</span>
          </span>
          <span
            className="dv__stat-share"
            aria-label={`Etkileşimlerin yüzde ${share(totals.telefon)}`}
          >
            %{share(totals.telefon)}
          </span>
        </div>

        <div className="dv__stat">
          <span className="dv__stat-icon dv__stat-icon--whatsapp">
            <MessageCircle size={15} strokeWidth={2} aria-hidden="true" />
          </span>
          <span className="dv__stat-body">
            <span className="dv__stat-label">WhatsApp</span>
            <span className="dv__stat-value">{numberFormat.format(totals.whatsapp)}</span>
          </span>
          <span
            className="dv__stat-share"
            aria-label={`Etkileşimlerin yüzde ${share(totals.whatsapp)}`}
          >
            %{share(totals.whatsapp)}
          </span>
        </div>
      </div>

      {/* 0033 dönem ayrımı — iki dönem asla toplanmaz. */}
      <div className="dv__eras">
        {hasFiltered ? (
          <>
            <span>
              <strong>Yeni dönem:</strong> {numberFormat.format(eraNew.profil)} profil ·{" "}
              {numberFormat.format(eraNew.total)} etkileşim
            </span>
            <span>
              <strong>Eski dönem (0033 öncesi):</strong> {numberFormat.format(eraOld.profil)}{" "}
              profil · {numberFormat.format(eraOld.total)} etkileşim
            </span>
            <span className="dv__eras-note">
              İki dönem toplanmaz; yeni eşikler yalnız yeni dönemden sayılır.
            </span>
          </>
        ) : (
          <span>Dönem ayrımı henüz uygulanmadı (0033); sayaçlar tek dönemde.</span>
        )}
      </div>

      {leaders.length === 0 ? (
        <p className="dv__zero">
          Henüz ziyaret sayımı yok. Yayındaki firma profilleri görüntülendikçe burada listelenir.
        </p>
      ) : (
        <div className="dv__top">
          <h3 className="dv__top-title">
            En çok ziyaret edilen
            <span>İlk 15 firma</span>
          </h3>
          <ol className="dv__list">
            {leaders.map((row, index) => {
              const width = peak > 0 ? Math.max(6, Math.round((row.visits / peak) * 100)) : 0;
              return (
                <li key={row.id} className="dv__row">
                  <span className="dv__rank">{String(index + 1).padStart(2, "0")}</span>
                  <span className="dv__row-body">
                    <span className="dv__row-line">
                      <Link className="dv__row-name" to="/yonetim/etkilesimler">
                        {row.name}
                      </Link>
                      <span className="dv__row-count">
                        {numberFormat.format(row.visits)}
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

      <details className="dv__more">
        <summary>Sayaç ayrıntıları ve yöntem</summary>
        <p>
          Sayaçlar firma ve tür başına birikimli toplamdır; olay geçmişi tutulmadığı için günlük ya
          da haftalık büyüme grafiği gösterilmez. "Son sayım" en yeni ziyaretin saatidir, sayfanın
          açıldığı saat değildir; yeni ziyaret gelmedikçe değişmez.
          {lastUpdated ? <> Son sayım: {formatDateTime(lastUpdated)}.</> : null} Bu görünüm{" "}
          {timeFormat.format(readAt)} itibarıyla okundu.
        </p>
        <p>
          Bot/filtresi: {numberFormat.format(botTotal)} istek dışlandı
          {botReasons.length ? ` (${botReasons.join(" · ")})` : ""}. Yalnız sayı saklanır; ham IP
          veya kullanıcı aracısı tutulmaz. Son 24 saatte limit aşımı:{" "}
          {numberFormat.format(stats?.rateDrops24h ?? 0)} — normalde ~0'dır; sürekli büyüme gerçek
          bir kullanıcının engellendiğini gösterir.
        </p>
      </details>
        </>
      )}
    </section>
  );
}
