import { Link } from "react-router-dom";
import { ArrowUpRight, ChevronRight, MapPin, Phone } from "lucide-react";
import { companyIndex, getCityById, listCategories } from "../lib/repo";
import type { Company } from "../lib/types";
import { firmInitials, firmPhoto, formatPhone, telHref } from "../lib/format";
import { formatDistanceKm } from "../lib/coordinates";
import { isOpenNow } from "../lib/hours";
import { CategoryGlyph } from "./CategoryGlyph";

/**
 * Firma kartı.
 * - `featured`: ana sayfa vitrin kartı (medya alanı + künye + eylemler).
 * - `row`: arama/liste sayfaları için taranması kolay kompakt satır.
 */
export function FirmCard({
  id,
  company: provided,
  variant = "row",
  distanceKm,
  maskPhone = false,
}: {
  id?: string;
  /**
   * Sunucudan sayfalı gelen firma satırı. Verilmezse bellek indeksinden
   * (`companyIndex`) okunur — panel listeleri bu yolu kullanmaya devam eder.
   */
  company?: Company;
  variant?: "row" | "featured";
  /** Ziyaretçi konumu seçildiğinde kartta gösterilen mesafe. */
  distanceKm?: number;
  /**
   * Numarayı liste üzerinde gizle: rakamlar yerine aynı genişlikte nokta
   * dizisi çizilir (DOM'a gerçek numara yazılmaz), bulanık gösterilir ve
   * tıklanabilir `tel:` bağlantısı kurulmaz. Numara firma profilinde açılır.
   */
  maskPhone?: boolean;
}) {
  // O(1) indeks araması: 1000 firmada kart gridi O(n²) taramadan tek geçişi düşer.
  const company = provided ?? (id ? companyIndex().get(id) : undefined);
  if (!company) return null;
  const category = listCategories().find((c) => c.id === company.categoryId);
  const city = getCityById(company.cityId);
  const phoneHref = telHref(company.phone);
  const phoneLabel = formatPhone(company.phone);
  const photo = firmPhoto(company.images);
  const place = [company.district, city?.name].filter(Boolean).join(", ");

  // Saat verisi hiç yoksa "Kapalı" demek yanıltıcı olur — durum rozeti gösterilmez.
  const hasHours = [company.hours?.weekday, company.hours?.saturday, company.hours?.sunday].some(
    (s) => !!s && s.trim().length > 0,
  );
  const open = hasHours ? isOpenNow(company.hours) : false;
  const href = `/firma/${company.slug}`;

  if (variant === "featured") {
    return (
      <article className="firm-card">
        <div className="firm-card__top">
          <span className="firm-card__avatar" aria-hidden="true">
            {photo ? <img src={photo} alt="" loading="lazy" /> : firmInitials(company.name)}
          </span>
          <div className="firm-card__ids">
            <h3 className="firm-card__name">
              <Link to={href}>{company.name}</Link>
            </h3>
            {category && (
              <Link className="firm-card__cat" to={`/kategori/${category.slug}`}>
                {category.name}
              </Link>
            )}
          </div>
          {/* Profil bağlantısı: kartın sağ üstünde sade ok dairesi */}
          <Link className="firm-card__go" to={href} aria-label={`${company.name} profili`}>
            <ArrowUpRight size={16} strokeWidth={2} aria-hidden="true" />
          </Link>
        </div>
        {(place || distanceKm !== undefined) && (
          <p className="firm-card__loc">
            <MapPin size={14} strokeWidth={1.9} aria-hidden="true" />
            {place}
            {distanceKm !== undefined && (
              <span className="firm-card__distance"> · {formatDistanceKm(distanceKm)}</span>
            )}
          </p>
        )}
        <div className="firm-card__foot">
          {phoneHref ? (
            <a className="firm-card__phone" href={phoneHref}>
              <Phone size={14} strokeWidth={1.9} aria-hidden="true" />
              {phoneLabel}
            </a>
          ) : (
            <span className="firm-card__phone is-empty">Telefon belirtilmemiş</span>
          )}
          {hasHours && (
            <span className={`firm-status ${open ? "is-open" : "is-closed"}`}>
              <span className="firm-status__dot" aria-hidden="true" />
              {open ? "Şu an açık" : "Kapalı"}
            </span>
          )}
        </div>
      </article>
    );
  }

  return (
    <article className={`firm-row${company.featured ? " firm-row--featured" : ""}`}>
      <span className="firm-row__mark" aria-hidden="true">
        <CategoryGlyph name={category?.name ?? ""} size={17} />
      </span>
      <div className="firm-row__main">
        <h3 className="firm-row__name">
          <Link to={href}>{company.name}</Link>
        </h3>
        <p className="firm-row__sub">
          {category?.name ?? "Kategori belirtilmemiş"}
          {(company.district || city) && (
            <>
              {" "}
              <span className="firm-row__dot" aria-hidden="true" />{" "}
              {company.district || city?.name}
            </>
          )}
        </p>
        {/* Mobilde telefon adın altında görünür; geniş ekranda sağ sütuna taşınır */}
        {phoneHref &&
          (maskPhone ? (
            <span className="firm-row__phone firm-row__phone--inline firm-row__phone--masked">
              <Phone size={13} strokeWidth={1.9} aria-hidden="true" />
              <span className="firm-row__phone-digits" aria-hidden="true">
                {phoneLabel.replace(/\d/g, "•")}
              </span>
              <span className="sr-only">Telefon numarası firma profilinde görünür</span>
            </span>
          ) : (
            <a className="firm-row__phone firm-row__phone--inline" href={phoneHref}>
              <Phone size={13} strokeWidth={1.9} aria-hidden="true" />
              {phoneLabel}
            </a>
          ))}
        {distanceKm !== undefined && (
          <span className="firm-row__distance">{formatDistanceKm(distanceKm)}</span>
        )}
      </div>
      <div className="firm-row__meta">
        {phoneHref &&
          (maskPhone ? (
            <span
              className="firm-row__phone firm-row__phone--meta firm-row__phone--masked"
              title="Telefon numarası firma profilinde görünür"
            >
              <Phone size={14} strokeWidth={1.9} aria-hidden="true" />
              <span className="firm-row__phone-digits" aria-hidden="true">
                {phoneLabel.replace(/\d/g, "•")}
              </span>
              <span className="sr-only">Telefon numarası firma profilinde görünür</span>
            </span>
          ) : (
            <a className="firm-row__phone firm-row__phone--meta" href={phoneHref}>
              <Phone size={14} strokeWidth={1.9} aria-hidden="true" />
              {phoneLabel}
            </a>
          ))}
        {hasHours && (
          <span className={`firm-status ${open ? "is-open" : "is-closed"}`}>
            <span className="firm-status__dot" aria-hidden="true" />
            {open ? "Açık" : "Kapalı"}
          </span>
        )}
      </div>
      <Link className="firm-row__go" to={href} aria-label={`${company.name} profili`}>
        <ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
      </Link>
    </article>
  );
}

export function FirmGrid({
  ids,
  companies,
  variant = "row",
  distances,
  maskPhone,
}: {
  /** Bellek indeksinden çizilecek kimlikler (panel/örnek veri yolu). */
  ids?: string[];
  /** Sunucudan gelen satırlar (kamu listeleri) — tam tablo indirilmez. */
  companies?: Company[];
  variant?: "row" | "featured";
  /** id → km; yalnız konumu bilinen firmalar için dolu. */
  distances?: Record<string, number>;
  /** Kartlarda telefonu gizle (bkz. FirmCard `maskPhone`). */
  maskPhone?: boolean;
}) {
  const items: Array<{ id?: string; company?: Company }> = companies
    ? companies.map((company) => ({ company }))
    : (ids ?? []).map((id) => ({ id }));
  return (
    <div className={variant === "featured" ? "firm-grid" : "firm-list"}>
      {items.map((item, index) => (
        <FirmCard
          key={item.company?.id ?? item.id ?? index}
          id={item.id}
          company={item.company}
          variant={variant}
          maskPhone={maskPhone}
          distanceKm={
            distances?.[item.company?.id ?? item.id ?? ""] ?? undefined
          }
        />
      ))}
    </div>
  );
}
