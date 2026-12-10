import {
  ArrowRight,
  ArrowUpRight,
  BadgeCheck,
  Check,
  Clock,
  Compass,
  Globe2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { Link } from "react-router-dom";
import { SEO } from "../components/SEO";
import { membershipPackages, type PackageKey } from "../lib/packages";
import { getSettings } from "../lib/repo";
import { formatTRY } from "../lib/format";
import { useBrand } from "../brand/useBrand";
import "./pricing.css";

/** Paket başına kart ikonu — tek kaynak (membershipPackages) ile birlikte okunur. */
const PLAN_ICON: Record<PackageKey, typeof Compass> = {
  normal: Compass,
  featured: Sparkles,
  web: Globe2,
};

const PLAN_TAG: Record<PackageKey, string | null> = {
  normal: null,
  featured: "En çok tercih edilen",
  web: "Web sitesi dahil",
};

/** Kartın altındaki tek satırlık "kime uygun" notu. */
const PLAN_FIT: Record<PackageKey, string> = {
  normal: "Rehberde yerini almak isteyen işletmeler",
  featured: "Listelerde öne çıkmak isteyen işletmeler",
  web: "Kendi dijital vitrinini isteyen işletmeler",
};

/** Görünürlük merdiveni — hero'nun sağındaki ölçek (fiyat tekrarı yapmaz). */
const LADDER = [
  { label: "Rehberde yer al", level: 38 },
  { label: "Öne çıkanlarda görün", level: 68 },
  { label: "Kendi sitene sahip ol", level: 100 },
];

/**
 * /fiyatlar — Üç üyelik paketinin güncel fiyatları.
 *
 * TEK KAYNAK: fiyatlar sabit yazılmaz; `membershipPackages(getSettings())`
 * üzerinden app_settings'ten okunur. Ayarlar'dan fiyat değişince bu sayfa
 * (ve İletişim sayfası, panel paket seçimi) aynı değeri gösterir.
 *
 * Tasarım dili: sıcak kâğıt zemin, mürekkep tipografi, kireç vurgu ve
 * mono etiketler (rehbermax.css ile aynı aile). Tüm kurallar `.pr-page`
 * kapsamında yaşar; global katmana ve diğer sayfalara dokunmaz.
 */
export function PricingPage() {
  const brand = useBrand();
  const packages = membershipPackages(getSettings());

  return (
    <SEO
      title={`Fiyatlar | ${brand.name}`}
      description={`${brand.name} üyelik paketleri ve fiyatları: Normal Paket, Öne Çıkan Paket ve işletmenize özel web sitesi içeren Web Sitesi Paketi.`}
    >
      <div className="pr-page">
        {/* ——— HERO ——— */}
        <section className="pr-hero" aria-labelledby="pr-baslik">
          <div className="pr-hero__mesh" aria-hidden="true" />
          <div className="pr-hero__aura" aria-hidden="true" />

          <div className="container pr-hero__inner">
            <div className="pr-hero__copy">
              <p className="pr-eyebrow">
                <span className="pr-eyebrow__dot" aria-hidden="true" />
                Yıllık üyelik · 3 paket
              </p>

              <h1 className="pr-title" id="pr-baslik">
                İşletmeniz için <span className="pr-mark">doğru paketi</span> seçin
              </h1>

              <p className="pr-lede">
                Üç paketin de fiyatı günceldir ve yıllık ödemelidir. Tüm paketler firmanızı{" "}
                {brand.name} rehberine taşır; üst paketler görünürlüğü ve dijital varlığı artırır.
              </p>

              <div className="pr-proof">
                <span>
                  <BadgeCheck size={15} strokeWidth={2} aria-hidden="true" />
                  Gizli ücret yok
                </span>
                <span>
                  <Clock size={15} strokeWidth={2} aria-hidden="true" />
                  12 ay geçerli
                </span>
                <span>
                  <ShieldCheck size={15} strokeWidth={2} aria-hidden="true" />
                  Başvuru önce
                </span>
              </div>

              <div className="pr-hero__actions">
                <Link className="pr-btn pr-btn--ink" to="/iletisim#basvuru">
                  Başvuru yap
                  <ArrowUpRight size={17} strokeWidth={2.2} aria-hidden="true" />
                </Link>
                <Link className="pr-btn pr-btn--ghost" to="/firmalar">
                  Firmaları keşfet
                </Link>
              </div>
            </div>

            <aside className="pr-ladder" aria-label="Paketlerin görünürlük kademeleri">
              <div className="pr-ladder__head">
                <span>Görünürlük</span>
                <span className="pr-ladder__hint">3 kademe</span>
              </div>
              <ol className="pr-ladder__list">
                {LADDER.map((step, i) => (
                  <li key={step.label} className={i === LADDER.length - 1 ? "is-top" : undefined}>
                    <span className="pr-ladder__no">{String(i + 1).padStart(2, "0")}</span>
                    <span className="pr-ladder__label">{step.label}</span>
                    <span className="pr-ladder__bar" aria-hidden="true">
                      <i style={{ width: `${step.level}%` }} />
                    </span>
                  </li>
                ))}
              </ol>
              <p className="pr-ladder__note">Her üst paket, alt paketin tüm özelliklerini içerir.</p>
            </aside>
          </div>
        </section>

        {/* ——— PAKETLER ——— */}
        <section className="pr-plans" aria-label="Üyelik paketleri">
          <div className="container">
            <div className="pr-sec-head">
              <p className="pr-sec-eyebrow">Paketler</p>
              <h2 className="pr-sec-title">Fiyatlar açık, kapsam net.</h2>
            </div>

            <div className="pr-grid">
              {packages.map((p, i) => {
                const Icon = PLAN_ICON[p.key];
                const tag = PLAN_TAG[p.key];
                const featured = p.key === "featured";
                return (
                  <article
                    key={p.key}
                    className={`pr-card${featured ? " is-featured" : ""}${
                      p.key === "web" ? " is-web" : ""
                    }`}
                  >
                    <div className="pr-card__top">
                      <span className="pr-card__ico">
                        <Icon size={19} strokeWidth={1.9} aria-hidden="true" />
                      </span>
                      <span className="pr-card__index">
                        {String(i + 1).padStart(2, "0")} / 03
                      </span>
                    </div>

                    <h3 className="pr-card__name">{p.label}</h3>
                    {tag && <span className="pr-tag">{tag}</span>}
                    <p className="pr-card__fit">{PLAN_FIT[p.key]}</p>

                    <div className="pr-card__price">
                      <span className="pr-card__amount">{formatTRY(p.amount)}</span>
                      <span className="pr-card__per">/ yıl</span>
                    </div>
                    <p className="pr-card__billing">Tek ödeme · 12 ay yayında</p>

                    <ul className="pr-card__feats">
                      {p.features.map((feature) => (
                        <li key={feature}>
                          <Check size={15} strokeWidth={2.4} aria-hidden="true" />
                          <span>{feature}</span>
                        </li>
                      ))}
                    </ul>

                    <Link
                      className={`pr-btn pr-card__cta ${featured ? "pr-btn--lime" : "pr-btn--outline"}`}
                      to="/iletisim#basvuru"
                    >
                      Bu paketle başvur
                      <ArrowRight size={16} strokeWidth={2.2} aria-hidden="true" />
                    </Link>
                  </article>
                );
              })}
            </div>

            <p className="pr-plans__note">
              Fiyatlar yukarıda yazan yıllık tutarlardır; kurulum, yayın veya komisyon adı altında ek
              ücret alınmaz.
            </p>
          </div>
        </section>

        {/* ——— GÜVENCE ŞERİDİ ——— */}
        <section className="pr-assure" aria-label="Üyelik koşulları">
          <div className="container pr-assure__grid">
            <div className="pr-assure__item">
              <span className="pr-assure__ico">
                <BadgeCheck size={18} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <div>
                <h3>Gizli ücret yok</h3>
                <p>
                  Ek ücret, kurulum bedeli veya komisyon alınmaz; ödediğiniz tutar yukarıdaki
                  fiyattır.
                </p>
              </div>
            </div>
            <div className="pr-assure__item">
              <span className="pr-assure__ico">
                <Clock size={18} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <div>
                <h3>12 ay geçerli</h3>
                <p>
                  Her paket 12 ay boyunca aktiftir; yenileme kararınızı süre dolmadan
                  verebilirsiniz.
                </p>
              </div>
            </div>
            <div className="pr-assure__item">
              <span className="pr-assure__ico">
                <ShieldCheck size={18} strokeWidth={1.9} aria-hidden="true" />
              </span>
              <div>
                <h3>Başvuru önce</h3>
                <p>
                  Önce kayıt bilgilerinizi onaylarız, ardından ödeme adımını birlikte
                  netleştiririz.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* ——— CTA ——— */}
        <section className="pr-cta-wrap">
          <div className="container">
            <div className="pr-cta">
              <div className="pr-cta__copy">
                <p className="pr-cta__eyebrow">Başvuru</p>
                <h2>Firmanızı bugün rehbere taşıyın.</h2>
                <p>
                  Formu doldurun; paket seçimini ve kayıt bilgilerinizi birlikte netleştirelim.
                </p>
              </div>
              <div className="pr-cta__actions">
                <Link className="pr-btn pr-btn--lime" to="/iletisim#basvuru">
                  Başvuru formunu aç
                  <ArrowRight size={17} strokeWidth={2.2} aria-hidden="true" />
                </Link>
                <Link className="pr-btn pr-btn--panel-ghost" to="/iletisim">
                  Soru sor
                </Link>
              </div>
            </div>
          </div>
        </section>
      </div>
    </SEO>
  );
}
