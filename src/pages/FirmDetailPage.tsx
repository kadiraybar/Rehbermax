import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  Building2,
  CalendarClock,
  Camera,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Globe,
  Mail,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Navigation,
  Phone,
  Share2,
  ThumbsUp,
} from "lucide-react";
import { SEO } from "../components/SEO";
import { FirmGrid } from "../components/FirmCard";
import { CategoryGlyph } from "../components/CategoryGlyph";
import CompanyLocationMap from "../components/CompanyLocationMap";
import { EmptyState } from "../components/ui";
import { getCompanyBySlug, getCityById, listCategories, trackEngagement } from "../lib/repo";
import { useCatalogCompany, useRelatedCompanies } from "../lib/useCatalog";
import { isOpenNow, mapLink } from "../lib/hours";
import { normalizeCoordinates } from "../lib/coordinates";
import { useBrand } from "../brand/useBrand";
import { socialProfileUrl, whatsappHref, websiteHref } from "../lib/format";
import type { EngagementKind } from "../lib/types";
import {
  buildBreadcrumbJsonLd,
  buildLocalBusinessJsonLd,
  locationOriginSafe,
  seoPath,
} from "../lib/seo";
import { brandOgImage, firmMetaDescription, firmOgDescription, firmOgTitle, firmTitle } from "../lib/seoBuild";

/*
 * FİRMA PROFİLİ — profesyonel işletme profili
 *
 * Masaüstü: tam genişlikte kimlik bandı + iki kolon (içerik / iletişim).
 * Mobil: aynı sıra tek kolona iner; telefon ve yol tarifi yüzen çubuktan
 * tek dokunuşla erişilir. Veri disiplini: olmayan bilgi için satır, bağlantı
 * veya bölüm üretilmez; emoji yerine çizgi ikon kullanılır.
 */

const dayNames = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"] as const;

/** Yalnız gerçek http(s) görselleri kullan — emoji/demet değerleri çizilmez. */
function photosOf(images: string[] | undefined): string[] {
  return (images ?? []).filter((src) => /^https?:\/\//i.test(src));
}

export default function FirmDetailPage() {
  const { slug } = useParams();
  /*
   * Kamu açılışında firma tablosu belleğe alınmaz; doğrudan gelen profil
   * bağlantısı tek satırlık sunucu sorgusuyla açılır. Oturum/panel görüntüsü
   * varsa (aynı oturumda geziniyorsa) bellek kopyası önceliklidir.
   */
  const cachedCompany = slug ? getCompanyBySlug(slug) : undefined;
  const { company: fetchedCompany, loading: companyLoading } = useCatalogCompany(
    cachedCompany ? undefined : slug,
  );
  const company = cachedCompany ?? fetchedCompany ?? undefined;
  /*
   * Benzer firmalar firmanın şehrine kilitli: aynı kategori + aynı il
   * (ilçedekiler öne). Profil başka ile sıçramaz.
   */
  const relatedCompanies = useRelatedCompanies(
    company?.categoryId,
    company?.id,
    company?.cityId,
    company?.district,
    3,
  );

  const [copied, setCopied] = useState(false);
  /** Profil görüntülenmesi bu sayfa açılışında bir kez sayılır (çift effect yok). */
  const countedProfileFor = useRef<string | null>(null);
  const brand = useBrand();

  // Hooks kuralı: tüm hook'lar erken dönüşten ÖNCE çağrılır — bulundu/bulunamadı
  // durumları arasında hook sayısı sabit kalır (rotalar arası geçişte crash olmaz).
  const category = company ? listCategories().find((c) => c.id === company.categoryId) : undefined;
  const city = company ? getCityById(company.cityId) : undefined;
  // Faz 4E-2: canonical + pageUrl + breadcrumb son öğesi tek seoPath kaynağında.
  const canonicalPath = company ? seoPath(`/firma/${company.slug}`) : "";
  const pageUrl = canonicalPath ? `${locationOriginSafe()}${canonicalPath}` : "";

  /**
   * Etkileşim sayacı: yalnız yayındaki firmalarda ve yalnız gerçek
   * görüntüleme/tıklamalarda artar (0018). Hata ziyaretçi akışını etkilemez.
   */
  const trackClick = (kind: EngagementKind) => {
    if (company?.published) void trackEngagement(company.id, kind);
  };

  // Profil görüntülenmesi — firma değiştikçe bir kez sayılır.
  const viewedCompanyId = company?.published ? company.id : undefined;
  useEffect(() => {
    if (!viewedCompanyId || countedProfileFor.current === viewedCompanyId) return;
    countedProfileFor.current = viewedCompanyId;
    void trackEngagement(viewedCompanyId, "profil");
  }, [viewedCompanyId]);

  // JSON-LD düğümleri: yalnızca doğrulanmış veri; girdi değişmedikçe yeniden üretme
  const jsonLd = useMemo(
    () => {
      if (!company || !company.published) return [];
      return [
        buildLocalBusinessJsonLd({
          company,
          categoryName: category?.name,
          cityName: city?.name,
          pageUrl,
        }),
        buildBreadcrumbJsonLd([
          { name: "Ana sayfa", path: "/" },
          ...(city ? [{ name: city.name, path: `/sehir/${city.slug}` }] : []),
          ...(category ? [{ name: category.name, path: `/kategori/${category.slug}` }] : []),
          { name: company.name, path: canonicalPath },
        ]),
      ];
    },
    [company, category, city, canonicalPath, pageUrl],
  );

  if (!company && companyLoading) {
    return (
      <div className="section container" style={{ padding: "48px 16px" }}>
        <p className="text-muted small">Firma bilgileri yükleniyor…</p>
      </div>
    );
  }

  if (!company || !company.published) {
    return (
      <SEO title={`Firma bulunamadı | ${brand.name}`} noindex>
        <div className="section container" style={{ padding: "48px 16px" }}>
          <EmptyState
            icon={<Building2 size={30} strokeWidth={1.5} aria-hidden="true" />}
            title="Firma sayfası bulunamadı"
            description="Aradığınız firma kaldırılmış ya da henüz yayınlanmamış olabilir."
            action={
              <Link className="btn btn--primary" to="/firmalar">
                Tüm firmalara dön
              </Link>
            }
          />
        </div>
      </SEO>
    );
  }

  const open = isOpenNow(company.hours);
  const photos = photosOf(company.images);
  const coverPhoto = photos[0];

  // Veri koşulları — mevcut olmayan veri için bağlantı üretilmez.
  // Sosyal alanlar handle, @handle veya tam URL olarak girilebilir.
  const telHref = company.phone ? `tel:${company.phone.replace(/\s/g, "")}` : null;
  // Öncelik: kayıtlı koordinat → açık adres → ad + ilçe + il araması.
  const mapsHref = mapLink({
    name: company.name,
    address: company.address,
    district: company.district,
    province: city?.name,
    latitude: company.latitude,
    longitude: company.longitude,
  });
  const waHref = whatsappHref(company.socials.whatsapp);
  const instagramHref = socialProfileUrl(company.socials.instagram, "instagram");
  const facebookHref = socialProfileUrl(company.socials.facebook, "facebook");
  const siteHref = websiteHref(company.website);
  // Kayıtlı koordinat yoksa harita kartı gösterilmez (boş harita yok).
  const hasCoords = Boolean(normalizeCoordinates(company.latitude, company.longitude));
  const locationText = city ? `${city.name} / ${company.district}` : company.district;
  const cleanSite = siteHref?.replace(/^https?:\/\//, "").replace(/\/$/, "");

  // Saat verisi hiç yoksa açık/kapalı iddiası gösterilmez (yanıltıcı olmasın).
  const hasHours = Boolean(
    company.hours.weekday?.trim() ||
      company.hours.saturday?.trim() ||
      company.hours.sunday?.trim(),
  );

  const todayIndex = new Date().getDay(); // 0 = Pazar
  const hoursRows: Array<[string, string, boolean]> = [
    ["Hafta içi · Pzt–Cum", company.hours.weekday, todayIndex >= 1 && todayIndex <= 5],
    ["Cumartesi", company.hours.saturday, todayIndex === 6],
    ["Pazar", company.hours.sunday, todayIndex === 0],
  ];

  const related = relatedCompanies;

  const shareUrl = typeof window !== "undefined" ? window.location.href : "";
  const hasSocials = Boolean(waHref || instagramHref || facebookHref);

  async function copyLink() {
    try {
      await navigator.clipboard?.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      /* Pano erişimi yoksa sessizce geç — kullanıcıya yanlış başarı izlenimi verme */
    }
  }

  return (
    <SEO
      title={firmTitle(company, city?.name, brand.name)}
      description={firmMetaDescription(company, category?.name, city?.name)}
      ogTitle={firmOgTitle(company, city?.name)}
      ogDescription={firmOgDescription(company, category?.name, city?.name)}
      ogImage={brandOgImage(locationOriginSafe(), brand)}
      canonicalPath={canonicalPath}
      jsonLd={jsonLd}
    >
      <div className="container firm-page">
        <nav className="firm-crumb" aria-label="Sayfa konumu">
          <Link to="/">Ana sayfa</Link>
          <span className="firm-crumb__sep" aria-hidden="true">
            /
          </span>
          {city && (
            <>
              <Link to={`/sehir/${city.slug}`}>{city.name}</Link>
              <span className="firm-crumb__sep" aria-hidden="true">
                /
              </span>
            </>
          )}
          {category && (
            <>
              <Link to={`/kategori/${category.slug}`}>{category.name}</Link>
              <span className="firm-crumb__sep" aria-hidden="true">
                /
              </span>
            </>
          )}
          <span aria-current="page">{company.name}</span>
        </nav>

        {/* KİMLİK BANDI — ad, kategori, konum ve birincil eylemler */}
        <header className="firm-hero">
          <div className="firm-hero__id">
            <span className="firm-hero__avatar" aria-hidden={coverPhoto ? undefined : true}>
              {coverPhoto ? (
                <img src={coverPhoto} alt="" loading="lazy" />
              ) : (
                <CategoryGlyph name={category?.name ?? ""} size={30} />
              )}
            </span>
            <div className="firm-hero__text">
              {category && (
                <Link className="firm-hero__cat" to={`/kategori/${category.slug}`}>
                  <CategoryGlyph name={category.name} size={13} />
                  {category.name}
                </Link>
              )}
              <h1 className="firm-hero__name">{company.name}</h1>
              <div className="firm-hero__meta">
                {locationText && (
                  <span className="firm-hero__loc">
                    <MapPin size={15} strokeWidth={1.9} aria-hidden="true" />
                    {locationText}
                  </span>
                )}
                {hasHours && (
                  <span
                    className={`firm-status ${open ? "firm-status--open" : "firm-status--closed"}`}
                  >
                    <i className="firm-status__dot" aria-hidden="true" />
                    {open ? "Şu an açık" : "Şu an kapalı"}
                  </span>
                )}
              </div>
            </div>
          </div>

          {(telHref || mapsHref) && (
            <div className="firm-hero__actions">
              {telHref && (
                <a
                  className="btn btn--primary"
                  href={telHref}
                  onClick={() => trackClick("telefon")}
                >
                  <Phone size={17} strokeWidth={2} aria-hidden="true" />
                  Telefonla ara
                </a>
              )}
              {mapsHref && (
                <a
                  className="btn btn--secondary"
                  href={mapsHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => trackClick("yol")}
                >
                  <Navigation size={17} strokeWidth={2} aria-hidden="true" />
                  Yol tarifi
                </a>
              )}
            </div>
          )}
        </header>

        {/* MOBİL — 2×3 iletişim ızgarası; masaüstünde gizli, veri yoksa düğme yok */}
        {(telHref || mapsHref || waHref || instagramHref || facebookHref || siteHref) && (
          <div className="firm-mact" role="group" aria-label="Firma iletişim">
            {telHref && (
              <a
                className="firm-mact__btn firm-mact__btn--tel"
                href={telHref}
                onClick={() => trackClick("telefon")}
              >
                <span className="firm-mact__icon" aria-hidden="true">
                  <Phone size={19} strokeWidth={2.1} />
                </span>
                <span className="firm-mact__label">Telefon</span>
                <ChevronRight className="firm-mact__chev" size={17} strokeWidth={2.2} aria-hidden="true" />
              </a>
            )}
            {mapsHref && (
              <a
                className="firm-mact__btn firm-mact__btn--route"
                href={mapsHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackClick("yol")}
              >
                <span className="firm-mact__icon" aria-hidden="true">
                  <Navigation size={18} strokeWidth={2.1} />
                </span>
                <span className="firm-mact__label">Yol Tarifi</span>
                <ChevronRight className="firm-mact__chev" size={17} strokeWidth={2.2} aria-hidden="true" />
              </a>
            )}
            {waHref && (
              <a
                className="firm-mact__btn firm-mact__btn--wa"
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`WhatsApp ile iletişim kur: ${company.name}`}
                onClick={() => trackClick("whatsapp")}
              >
                <span className="firm-mact__icon" aria-hidden="true">
                  <MessageCircle size={19} strokeWidth={2.1} />
                </span>
                <span className="firm-mact__label">WhatsApp</span>
                <ChevronRight className="firm-mact__chev" size={17} strokeWidth={2.2} aria-hidden="true" />
              </a>
            )}
            {instagramHref && (
              <a
                className="firm-mact__btn firm-mact__btn--ig"
                href={instagramHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Instagram profili: ${company.name}`}
                onClick={() => trackClick("instagram")}
              >
                <span className="firm-mact__icon" aria-hidden="true">
                  <Camera size={19} strokeWidth={2.1} />
                </span>
                <span className="firm-mact__label">Instagram</span>
                <ChevronRight className="firm-mact__chev" size={17} strokeWidth={2.2} aria-hidden="true" />
              </a>
            )}
            {facebookHref && (
              <a
                className="firm-mact__btn firm-mact__btn--fb"
                href={facebookHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Facebook profili: ${company.name}`}
              >
                <span className="firm-mact__icon" aria-hidden="true">
                  <ThumbsUp size={19} strokeWidth={2.1} />
                </span>
                <span className="firm-mact__label">Facebook</span>
                <ChevronRight className="firm-mact__chev" size={17} strokeWidth={2.2} aria-hidden="true" />
              </a>
            )}
            {siteHref && (
              <a
                className="firm-mact__btn firm-mact__btn--web"
                href={siteHref}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Web sitesi: ${company.name}`}
                onClick={() => trackClick("web")}
              >
                <span className="firm-mact__icon" aria-hidden="true">
                  <Globe size={19} strokeWidth={2.1} />
                </span>
                <span className="firm-mact__label">Web Sitesi</span>
                <ChevronRight className="firm-mact__chev" size={17} strokeWidth={2.2} aria-hidden="true" />
              </a>
            )}
          </div>
        )}

        <div className="firm-layout">
          {/* ANA İÇERİK — açıklama, galeri, çalışma saatleri */}
          <div className="firm-main">
            {photos.length > 0 && (
              <section className="firm-card" aria-labelledby="firm-photos">
                <h2 className="firm-card__title" id="firm-photos">
                  Fotoğraflar
                </h2>
                <div className="firm-gallery">
                  {photos.slice(0, 6).map((src, index) => (
                    <img
                      key={`${src}-${index}`}
                      src={src}
                      alt={`${company.name} — fotoğraf ${index + 1}`}
                      loading="lazy"
                    />
                  ))}
                </div>
              </section>
            )}

            {/* Hakkında — açıklama gerçek bir bölüm olarak gösterilir. Metin
                boşsa bölüm çizilmez (boş başlık/boş paragraf üretilmez). */}
            {company.description.trim() && (
              <section className="firm-card" aria-labelledby="firm-about">
                <h2 className="firm-card__title" id="firm-about">
                  Hakkında
                </h2>
                <div>
                  {company.description
                    .split(/\n{2,}/)
                    .map((paragraph) => paragraph.trim())
                    .filter(Boolean)
                    .map((paragraph, index) => (
                      <p className="firm-about" key={`firm-about-${index}`}>
                        {paragraph}
                      </p>
                    ))}
                </div>
              </section>
            )}

            {hasHours && (
              <section className="firm-card" aria-labelledby="firm-hours">
                <div className="firm-card__head">
                  <h2 className="firm-card__title" id="firm-hours">
                    Çalışma saatleri
                  </h2>
                  <span className="firm-card__hint">
                    <Clock size={14} strokeWidth={1.9} aria-hidden="true" />
                    {dayNames[todayIndex]}
                  </span>
                </div>
                <div className="firm-hours">
                  {hoursRows.map(([label, value, isToday]) =>
                    value?.trim() ? (
                      <div
                        key={label}
                        className={`firm-hours__row ${isToday ? "is-today" : ""}`}
                      >
                        <span className="firm-hours__day">
                          {label}
                          {isToday && <span className="firm-hours__badge">Bugün</span>}
                        </span>
                        <span className="firm-hours__val">{value}</span>
                      </div>
                    ) : null,
                  )}
                </div>
              </section>
            )}

            {hasCoords && (
              <section className="firm-card firm-location" aria-labelledby="firm-location">
                <div className="firm-card__head">
                  <div className="firm-location__title">
                    <MapPin size={17} strokeWidth={2} aria-hidden="true" />
                    <h2 className="firm-card__title" id="firm-location">
                      Konum
                    </h2>
                  </div>
                  {mapsHref && (
                    <a
                      className="firm-location__link"
                      href={mapsHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => trackClick("yol")}
                    >
                      <MapIcon size={15} strokeWidth={2} aria-hidden="true" />
                      Haritada Görüntüle
                    </a>
                  )}
                </div>
                <CompanyLocationMap
                  address={company.address}
                  district={company.district}
                  province={city?.name}
                  latitude={company.latitude}
                  longitude={company.longitude}
                  onChange={() => undefined}
                  disabled
                  autoGeocode={false}
                />
              </section>
            )}

            {!company.description && !hasHours && photos.length === 0 && (
              <section className="firm-card">
                <h2 className="firm-card__title">Firma bilgileri</h2>
                <p className="firm-about">
                  Bu firma için henüz ayrıntılı açıklama eklenmemiş. İletişim bilgileri yanda yer
                  alıyor.
                </p>
              </section>
            )}
          </div>

          {/* YAN ALAN — iletişim ve paylaşım */}
          <aside className="firm-aside" aria-label="İletişim bilgileri">
            <section className="firm-card firm-contact">
              <h2 className="firm-card__title">
                <span className="firm-contact__title-desk">İletişim</span>
                <span className="firm-contact__title-mob">Firma bilgileri</span>
              </h2>

              {company.phone && (
                <div className="firm-contact__phone">
                  <span className="firm-contact__icon" aria-hidden="true">
                    <Phone size={16} strokeWidth={1.9} aria-hidden="true" />
                  </span>
                  <div className="firm-contact__phone-body">
                    <span className="firm-contact__label">Telefon</span>
                    <a href={telHref ?? undefined} onClick={() => trackClick("telefon")}>
                      {company.phone}
                    </a>
                  </div>
                </div>
              )}

              <div className="firm-contact__rows">
                {(company.address || mapsHref) && (
                  <div className="firm-contact__row">
                    <span className="firm-contact__icon" aria-hidden="true">
                      <MapPin size={16} strokeWidth={1.9} aria-hidden="true" />
                    </span>
                    <div>
                      <span className="firm-contact__label">
                        {company.address ? "Adres" : "Konum"}
                      </span>
                      <span className="firm-contact__value">
                        {company.address || "Haritada kayıtlı konum"}
                      </span>
                    </div>
                  </div>
                )}

                {company.email && (
                  <div className="firm-contact__row">
                    <span className="firm-contact__icon" aria-hidden="true">
                      <Mail size={16} strokeWidth={1.9} aria-hidden="true" />
                    </span>
                    <div>
                      <span className="firm-contact__label">E-posta</span>
                      <a className="firm-contact__value" href={`mailto:${company.email}`}>
                        {company.email}
                      </a>
                    </div>
                  </div>
                )}

                {siteHref && (
                  <div className="firm-contact__row">
                    <span className="firm-contact__icon" aria-hidden="true">
                      <Globe size={16} strokeWidth={1.9} aria-hidden="true" />
                    </span>
                    <div>
                      <span className="firm-contact__label">Web sitesi</span>
                      <a
                        className="firm-contact__value"
                        href={siteHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={() => trackClick("web")}
                      >
                        {cleanSite}
                      </a>
                    </div>
                  </div>
                )}
              </div>

              {hasSocials && (
                <div className="firm-socials">
                  {waHref && (
                    <a
                      className="firm-social firm-social--wa"
                      href={waHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`WhatsApp ile iletişim kur: ${company.name}`}
                      onClick={() => trackClick("whatsapp")}
                    >
                      <MessageCircle size={16} strokeWidth={1.9} aria-hidden="true" />
                      WhatsApp
                    </a>
                  )}
                  {instagramHref && (
                    <a
                      className="firm-social firm-social--ig"
                      href={instagramHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Instagram profili: ${company.name}`}
                      onClick={() => trackClick("instagram")}
                    >
                      {/* Lucide'da marka ikonu yok; fotoğraf/lens simgesi en uygun karşılık */}
                      <Camera size={16} strokeWidth={1.9} aria-hidden="true" />
                      Instagram
                    </a>
                  )}
                  {facebookHref && (
                    <a
                      className="firm-social firm-social--fb"
                      href={facebookHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={`Facebook profili: ${company.name}`}
                    >
                      {/* Lucide'da marka ikonu yok; beğen simgesi en uygun karşılık */}
                      <ThumbsUp size={16} strokeWidth={1.9} aria-hidden="true" />
                      Facebook
                    </a>
                  )}
                </div>
              )}
            </section>

            <section className="firm-card firm-share">
              <h2 className="firm-card__title">Paylaş</h2>
              <div className="firm-share__actions">
                <a
                  className="firm-share__btn"
                  href={`https://wa.me/?text=${encodeURIComponent(
                    `${company.name} | ${brand.name}\n${shareUrl}`,
                  )}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <MessageCircle size={16} strokeWidth={1.9} aria-hidden="true" />
                  WhatsApp
                </a>
                <button type="button" className="firm-share__btn" onClick={copyLink}>
                  {copied ? (
                    <Check size={16} strokeWidth={2} aria-hidden="true" />
                  ) : (
                    <Copy size={16} strokeWidth={1.9} aria-hidden="true" />
                  )}
                  {copied ? "Kopyalandı" : "Bağlantıyı kopyala"}
                </button>
                {typeof navigator.share === "function" && (
                  <button
                    type="button"
                    className="firm-share__btn"
                    onClick={() =>
                      navigator
                        .share({
                          title: company.name,
                          text: `${company.name} | ${brand.name}`,
                          url: shareUrl,
                        })
                        .catch(() => undefined)
                    }
                  >
                    <Share2 size={16} strokeWidth={1.9} aria-hidden="true" />
                    Paylaş
                  </button>
                )}
              </div>
            </section>

            {hasHours && (
              <p className="firm-aside__note">
                <CalendarClock size={15} strokeWidth={1.9} aria-hidden="true" />
                Çalışma saatleri işletme tarafından bildirilmiştir; tatil günlerinde
                değişebilir.
              </p>
            )}
          </aside>
        </div>

        {/* Mobil — yüzen kompakt alt çubuk (yalnızca eylem varsa) */}
        {(telHref || mapsHref) && (
          <div className="firm-mbar" role="navigation" aria-label="Hızlı iletişim">
            {telHref && (
              <a
                className="btn btn--primary"
                href={telHref}
                onClick={() => trackClick("telefon")}
              >
                <Phone size={17} strokeWidth={2} aria-hidden="true" />
                Ara
              </a>
            )}
            {mapsHref && (
              <a
                className="btn btn--secondary"
                href={mapsHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackClick("yol")}
              >
                <Navigation size={17} strokeWidth={2} aria-hidden="true" />
                Yol tarifi
              </a>
            )}
          </div>
        )}

        {/* BENZER FİRMALAR (tam genişlik, grid altında) */}
        {related.length > 0 && (
          <section className="firm-related" aria-labelledby="firm-related">
            <div className="section__head">
              <div className="section__intro">
                <span className="section__eyebrow">
                  {city ? `Bu şehirde · ${city.name}` : "Bu kategoride"}
                </span>
                <h2 className="section__title" id="firm-related">
                  Benzer firmalar
                </h2>
              </div>
              {category && (
                /* Liste de aynı şehirle açılır: "Tümünü gör" başka illere
                   taşımaz. Şehir çözülemezse kategori sayfasına düşer. */
                <Link
                  className="section__link"
                  to={
                    city
                      ? `/firmalar?kategori=${category.slug}&sehir=${city.slug}`
                      : `/kategori/${category.slug}`
                  }
                >
                  Tümünü gör
                  <Navigation size={14} strokeWidth={2} aria-hidden="true" />
                </Link>
              )}
            </div>
            <FirmGrid companies={related} />
          </section>
        )}
      </div>
    </SEO>
  );
}
