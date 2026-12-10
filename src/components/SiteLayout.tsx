import { useEffect, useLayoutEffect, useState } from "react";
import type { CSSProperties } from "react";
import { NavLink, Outlet, Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowUpRight, Compass, Eye, LogOut, MapPin, Menu, Search, X } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useBrand } from "../brand/useBrand";
import { useTheme } from "../brand/useTheme";
import { ThemeToggle } from "./ThemeToggle";
import { listCities } from "../lib/repo";

/** Menüdeki bağlantılar: kategoriler ana sayfada keşfedilir. */
const NAV_ITEMS = [
  { to: "/firmalar", label: "Firmalar", end: true },
  { to: "/fiyatlar", label: "Fiyatlar", end: false },
  { to: "/iletisim", label: "Neden Buradayız?", end: false },
] as const;

export function SiteLayout() {
  const brand = useBrand();
  const { theme } = useTheme();

  /*
   * Tema katmanı yalnızca halka açık kabuk monte ediliyken etkin. Yönetim,
   * temsilci ve giriş rotaları bu bileşeni çizmediği için tema onlara
   * sızmaz; sayfa değişiminde temizlenir. useLayoutEffect: ilk boyamadan
   * önce uygulanır, renk parlaması olmaz. data-surface seçili temayı taşır
   * (açık/koyu); data-theme ise kullanıcının kalıcı tercihidir.
   */
  useLayoutEffect(() => {
    if (brand.id !== "rehbermax") return;
    const root = document.documentElement;
    root.dataset.surface = theme;
    return () => {
      delete root.dataset.surface;
    };
  }, [brand.id, theme]);

  return (
    <div style={{ display: "flex", flexDirection: "column", minHeight: "100vh" }}>
      <a className="skip-link" href="#main">
        İçeriğe geç
      </a>
      <SiteHeader />
      <main id="main" style={{ flex: 1 }}>
        <Outlet />
      </main>
      <SiteFooter />
    </div>
  );
}

/** Ortak marka işareti — üst menü ve alt bilgi aynı işareti kullanır. */
function BrandMark() {
  return (
    <span className="brand__mark" aria-hidden="true">
      <MapPin size={17} strokeWidth={2} />
    </span>
  );
}

/**
 * Ortak üst navigasyon — iki marka aynı kapsülü kullanır.
 *
 * Yerleşim: solda logo + marka adı, ortada bağlantılar, sağda giriş ve
 * firma ekleme. Kapsül sayfanın üstünde ortalanır, etrafında boşluk kalır
 * ve sticky olduğu akış alanı kadar yer kaplar (içeriğin üzerine binmez).
 * Renkler markadan gelir (bkz. brand.ts), bağlantılar ortaktır.
 */
export function SiteHeader({ representative = false }: { representative?: boolean }) {
  const { user, logout } = useAuth();
  const brand = useBrand();
  const { theme } = useTheme();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const isRehbermax = brand.id === "rehbermax";

  // Rota değişince mobil panel kapanır; klavye ile de Esc yakalar.
  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  /*
   * Rehbermax başlığı renklerini CSS token'larından alır (theme-rehbermax.css),
   * çünkü aynı bileşen iki temada iki farklı yüz kullanır. Diğer markalarda
   * marka sabitleri satır içi değişken olarak yazılmaya devam eder.
   */
  const brandStyle = isRehbermax
    ? undefined
    : ({
        "--hx-accent": brand.theme.accent,
        "--hx-surface": brand.theme.surface,
        "--hx-border": brand.theme.border,
        "--hx-gloss": brand.theme.gloss,
        "--hx-ink": brand.theme.ink,
        "--hx-ink-2": brand.theme.inkSoft,
        "--hx-hover": brand.theme.hoverBg,
        "--hx-active-bg": brand.theme.activeBg,
        "--hx-sheet": brand.theme.sheet,
        "--hx-sheet-border": brand.theme.sheetBorder,
        "--hx-cta-bg": brand.theme.ctaBg,
        "--hx-cta-hover": brand.theme.ctaHoverBg,
        "--hx-cta-ink": brand.theme.ctaInk,
        "--hx-mark-from": brand.theme.markFrom,
        "--hx-mark-to": brand.theme.markTo,
      } as CSSProperties);

  const authPath = user ? (user.role === "temsilci" ? "/temsilci" : "/yonetim") : "/giris";
  const authLabel = user
    ? user.role === "temsilci"
      ? "Temsilci Paneli"
      : "Yönetim Paneli"
    : "Giriş Yap";

  return (
    <header className={`site-header${representative ? " site-header--representative" : ""}`} style={brandStyle}>
      <div className="site-header__shell">
        <Link
          className="site-header__brand"
          to={representative ? "/temsilci" : brand.homePath}
          aria-label={representative ? "Temsilci ana sayfa" : `${brand.name} ana sayfa`}
        >
          {brand.theme.logo ? (
            /* Tek kilit: lacivert yazı açık yüzeyde, açık ton koyu yüzeyde;
               işaretin limonu iki temada da aynı kalır. */
            <img
              className="site-header__logo"
              src={
                isRehbermax && theme === "dark"
                  ? brand.theme.logo.lockupDark ?? brand.theme.logo.lockup
                  : brand.theme.logo.lockup
              }
              alt=""
              width={Math.round(30 * brand.theme.logo.aspect)}
              height={30}
            />
          ) : (
            <>
              <span className="site-header__mark" aria-hidden="true">
                {brand.theme.glyph === "compass" ? (
                  <Compass size={18} strokeWidth={2} />
                ) : (
                  <MapPin size={18} strokeWidth={2} />
                )}
              </span>
              <span className="site-header__wordmark">{brand.name}</span>
            </>
          )}
        </Link>

        {!representative && (
          <>
            <nav className="site-header__nav" aria-label="Ana menü">
              {NAV_ITEMS.map((item) => (
                <NavLink key={item.to} className="site-header__link" to={item.to} end={item.end}>
                  {item.label}
                </NavLink>
              ))}
            </nav>

            <div className="site-header__actions">
              <Link className="site-header__icon" to="/firmalar" aria-label="Firma arama">
                <Search size={17} strokeWidth={2} aria-hidden="true" />
              </Link>
              <Link className="site-header__signin" to={authPath}>
                {authLabel}
              </Link>
              <Link className="site-header__cta" to="/iletisim">
                Firma Ekle
                <ArrowUpRight size={15} strokeWidth={2.2} aria-hidden="true" />
              </Link>
            </div>
          </>
        )}

        <ThemeToggle className="site-header__theme" />

        {user?.role === "temsilci" && (
          <button
            type="button"
            className="site-header__icon site-header__rep-action site-header__rep-logout"
            aria-label="Çıkış yap"
            title="Çıkış yap"
            onClick={() => {
              logout();
              navigate("/", { replace: true });
            }}
          >
            <LogOut size={17} strokeWidth={1.9} aria-hidden="true" />
          </button>
        )}

        {representative && (
          <Link
            className="site-header__icon site-header__rep-action site-header__rep-site"
            to="/"
            aria-label="Siteyi gör"
            title="Siteyi gör"
          >
            <Eye size={18} strokeWidth={1.9} aria-hidden="true" />
          </Link>
        )}

        {!representative && (
          <button
            type="button"
            className="site-header__toggle"
            aria-expanded={menuOpen}
            aria-controls="site-menu"
            aria-label={menuOpen ? "Menüyü kapat" : "Menüyü aç"}
            onClick={() => setMenuOpen((open) => !open)}
          >
            {menuOpen ? (
              <X size={20} strokeWidth={2} aria-hidden="true" />
            ) : (
              <Menu size={20} strokeWidth={2} aria-hidden="true" />
            )}
          </button>
        )}

        {!representative && menuOpen && (
          <div className="site-header__sheet" id="site-menu">
            <nav className="site-header__sheet-nav" aria-label="Ana menü">
              {NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  className="site-header__sheet-link"
                  to={item.to}
                  end={item.end}
                  onClick={() => setMenuOpen(false)}
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
            <div className="site-header__sheet-actions">
              <Link className="site-header__signin" to={authPath} onClick={() => setMenuOpen(false)}>
                {authLabel}
              </Link>
              <Link className="site-header__cta" to="/iletisim" onClick={() => setMenuOpen(false)}>
                Firma Ekle
                <ArrowUpRight size={15} strokeWidth={2.2} aria-hidden="true" />
              </Link>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}

function SiteFooter() {
  // Site geneli iç bağlantı: kayıtlı şehir sayfaları alt bilgiden taranır.
  // Şehir genişledikçe yeni sayfalar otomatik olarak buraya girer.
  const brand = useBrand();
  const { theme } = useTheme();
  const logo = brand.theme.logo;
  const footerLogo =
    brand.id === "rehbermax" && theme === "dark" ? logo?.lockupDark ?? logo?.lockup : logo?.lockup;
  const cities = listCities().slice(0, 8);
  return (
    <footer className="site-footer">
      <div className="container site-footer__inner">
        <div className="site-footer__brand">
          <div className="brand brand--static">
            {logo && footerLogo ? (
              <img
                className="brand__logo"
                src={footerLogo}
                alt={brand.name}
                width={Math.round(28 * logo.aspect)}
                height={28}
              />
            ) : (
              <>
                <BrandMark />
                <span className="brand__name">{brand.name}</span>
              </>
            )}
          </div>
          <p className="site-footer__about">
            Yerel işletmelerin internette bulunabilirliğini artıran firma rehberi.
          </p>
        </div>
        <nav className="site-footer__col" aria-label="Keşfet">
          <div className="site-footer__title">Keşfet</div>
          <div className="site-footer__links">
            <Link to="/firmalar">Tüm firmalar</Link>
            {cities.map((city) => (
              <Link key={city.id} to={`/sehir/${city.slug}`}>
                {city.name}
              </Link>
            ))}
            <Link to="/hakkimizda">Hakkımızda</Link>
            <Link to="/fiyatlar">Fiyatlar</Link>
            <Link to="/iletisim">İletişim</Link>
          </div>
        </nav>
        <nav className="site-footer__col" aria-label="Kurumsal">
          <div className="site-footer__title">Kurumsal</div>
          <div className="site-footer__links">
            <Link to="/kvkk">KVKK Aydınlatma Metni</Link>
            <Link to="/kullanim-kosullari">Kullanım Koşulları</Link>
            <a href="/yonetim">Yönetim girişi</a>
          </div>
        </nav>
      </div>
      <div className="container site-footer__note">
        <span>© {new Date().getFullYear()} {brand.name}</span>
      </div>
    </footer>
  );
}
