import { useEffect, useState } from "react";
import {
  Camera,
  Eye,
  Globe,
  MessageCircle,
  MousePointerClick,
  Navigation,
  Phone,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import {
  engagementSummaryTotals,
  fetchEngagementSummary,
  type EngagementSummary,
} from "../lib/dataSource";
import { ENGAGEMENT_KINDS, ENGAGEMENT_LABELS, zeroEngagementCounts } from "../lib/engagement";
import { localEngagementSummary } from "../lib/engagementLocal";
import { formatDateTime } from "../lib/format";
import { isSupabaseConfigured } from "../lib/supabase";
import type { EngagementKind } from "../lib/types";

/**
 * TEMSİLCİ — DİJİTAL GÖRÜNÜRLÜK SAYFASI
 *
 * Satış görüşmesinde işletme sahibine Rehbermax'taki gerçek görünürlüğü
 * göstermek için tasarlanmış sunum ekranı. Sayılar mevcut
 * `company_engagement_counters` tablosundan, sunucudaki genel toplam
 * RPC'siyle (`engagement_public_summary`) okunur; firma adı/kimliği veya
 * tüm sayaç tablosu istemciye inmez. Temsilci yalnız genel istatistikleri
 * görür. Sayaçlar ikinci kez hesaplanmaz; mevcut kayıt mantığı değişmez.
 */

const numberFormat = new Intl.NumberFormat("tr-TR");

const METRICS: Array<{
  kind: EngagementKind;
  hint: string;
  icon: LucideIcon;
}> = [
  { kind: "profil", hint: "Firma profili açılma sayısı", icon: Eye },
  { kind: "telefon", hint: "Telefon bağlantısına tıklama", icon: Phone },
  { kind: "whatsapp", hint: "WhatsApp ile iletişim başlatma", icon: MessageCircle },
  { kind: "yol", hint: "Haritada yol tarifi açma", icon: Navigation },
  { kind: "web", hint: "İşletme sitesine geçiş", icon: Globe },
  { kind: "instagram", hint: "Instagram profiline geçiş", icon: Camera },
];

export default function RepDigitalVisibility() {
  const [summary, setSummary] = useState<EngagementSummary | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let alive = true;
    setLoadState("loading");
    setError(null);

    const load = async (): Promise<EngagementSummary> =>
      isSupabaseConfigured
        ? fetchEngagementSummary({ signal: controller.signal })
        : Promise.resolve(localEngagementSummary());

    void load()
      .then((value) => {
        if (!alive || controller.signal.aborted) return;
        setSummary(value);
        setLoadState("ready");
      })
      .catch((err: unknown) => {
        if (!alive || controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : "Görünürlük verileri okunamadı.");
        setLoadState("error");
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [attempt]);

  const totals = summary ? engagementSummaryTotals(summary, "all") : zeroEngagementCounts();
  const totalInteractions = ENGAGEMENT_KINDS.reduce((sum, kind) => sum + totals[kind], 0);
  const share = (value: number) =>
    totalInteractions > 0 ? Math.round((value / totalInteractions) * 100) : 0;

  return (
    <div className="rep-stack rep-dv">
      <section className="rep-dv-hero" aria-labelledby="rep-dv-title">
        <span className="rep-dv-hero__eyebrow">
          <TrendingUp size={14} strokeWidth={2.2} aria-hidden="true" />
          Dijital Görünürlük
        </span>
        <h1 id="rep-dv-title">İşletmeniz Rehbermax&apos;ta ne kadar görünür?</h1>
        <p>
          Firma profili görüntülendikçe ve ziyaretçiler iletişim bağlantılarına tıkladıkça
          Rehbermax&apos;taki görünürlük artar. Aşağıdaki sayılar bugüne kadar toplanan gerçek
          etkileşimleri gösterir.
        </p>

        {loadState === "loading" ? (
          <div className="rep-dv-total rep-dv-total--loading" role="status" aria-busy="true">
            <span className="sr-only">Görünürlük verileri yükleniyor</span>
            <span className="rep-dv-skeleton rep-dv-skeleton--label" />
            <span className="rep-dv-skeleton rep-dv-skeleton--value" />
            <span className="rep-dv-skeleton rep-dv-skeleton--note" />
          </div>
        ) : loadState === "error" ? (
          <div className="rep-dv-error" role="alert">
            <p>Görünürlük verileri yüklenemedi.</p>
            {error ? <span>{error}</span> : null}
            <button
              type="button"
              className="rep-btn rep-btn--sm rep-btn--white"
              onClick={() => setAttempt((n) => n + 1)}
            >
              Tekrar dene
            </button>
          </div>
        ) : (
          <div className="rep-dv-total">
            <span className="rep-dv-total__label">
              <MousePointerClick size={14} strokeWidth={2.1} aria-hidden="true" />
              Toplam etkileşim
            </span>
            <strong className="rep-dv-total__value">
              {numberFormat.format(totalInteractions)}
            </strong>
            <span className="rep-dv-total__note">
              Profil görüntülenmesi ve tüm tıklamalar
              {summary && summary.companyCount > 0
                ? ` · ${numberFormat.format(summary.companyCount)} firmada sayım`
                : ""}
            </span>
          </div>
        )}
      </section>

      {loadState === "ready" && totalInteractions === 0 ? (
        <div className="rep-note rep-dv-zero">
          <Eye size={16} strokeWidth={1.9} aria-hidden="true" />
          <span>
            Henüz etkileşim verisi oluşmadı. Profil görüntülendikçe ve tıklamalar geldikçe
            sayaçlar burada güncellenir.
          </span>
        </div>
      ) : null}

      <section className="rep-dv-grid" aria-label="Etkileşim istatistikleri">
        {METRICS.map(({ kind, hint, icon: Icon }) => {
          const label = ENGAGEMENT_LABELS[kind];
          const value = totals[kind];
          const pct = share(value);
          return (
            <article key={kind} className={`rep-dv-card rep-dv-card--${kind}`}>
              <span className="rep-dv-card__icon" aria-hidden="true">
                <Icon size={18} strokeWidth={2} />
              </span>
              <span className="rep-dv-card__label">{label}</span>
              {loadState === "loading" ? (
                <span
                  className="rep-dv-skeleton rep-dv-skeleton--card"
                  role="status"
                  aria-label={`${label} yükleniyor`}
                />
              ) : loadState === "error" ? (
                <span className="rep-dv-card__value rep-dv-card__value--muted">—</span>
              ) : (
                <>
                  <strong className="rep-dv-card__value">
                    {numberFormat.format(value)}
                  </strong>
                  <span className="rep-dv-card__meta">
                    {hint}
                    {totalInteractions > 0 ? ` · %${pct}` : ""}
                  </span>
                </>
              )}
            </article>
          );
        })}
      </section>

      {loadState === "ready" && summary?.lastUpdated ? (
        <p className="rep-dv-updated">
          Son güncelleme: {formatDateTime(summary.lastUpdated)}
        </p>
      ) : null}

      <section className="rep-dv-cta" aria-labelledby="rep-dv-cta-title">
        <span className="rep-dv-cta__eyebrow">Rehbermax</span>
        <h2 id="rep-dv-cta-title">Rehbermax ile Daha Fazla Görünür Olun</h2>
        <p>
          Telefon, WhatsApp, yol tarifi, web sitesi ve sosyal medya bağlantıları tek bir
          profilde buluşur. Müşteriler işletmenizi daha kolay bulur ve sizinle daha hızlı
          iletişim kurar.
        </p>
      </section>
    </div>
  );
}
