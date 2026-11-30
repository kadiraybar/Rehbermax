import { NavLink, Outlet, Link, useLocation } from "react-router-dom";
import { MapPin, Search } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useBrand } from "../brand/useBrand";

export function SiteLayout() {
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

function SiteHeader() {
  const { user } = useAuth();
  const brand = useBrand();
  const { pathname } = useLocation();
  // Firma detayında mobil başlık sadeleşir: yalnız logo kalır.
  const isFirmPage = pathname.startsWith("/firma/");

  return (
    <header className={isFirmPage ? "site-header site-header--firm" : "site-header"}>
      <div className="container site-header__inner">
        <Link className="brand" to={brand.homePath} aria-label={`${brand.name} ana sayfa`}>
          <BrandMark />
          <span className="brand__name">{brand.name}</span>
        </Link>

        {/* Menüde yalnız iki bağlantı: kategoriler ana sayfada keşfedilir. */}
        <nav className="site-header__nav" aria-label="Ana menü">
          <NavLink className="site-header__link" to="/firmalar" end>
            Firmalar
          </NavLink>
          <NavLink className="site-header__link" to="/iletisim">
            İletişim
          </NavLink>
        </nav>

        <div className="site-header__side">
          <Link className="site-header__icon-btn" to="/firmalar" aria-label="Firma arama">
            <Search size={18} strokeWidth={1.9} aria-hidden="true" />
          </Link>
          <Link className="btn btn--secondary btn--sm site-header__auth" to="/giris">
            {user ? "Paneller" : "Giriş"}
          </Link>
          <Link className="btn btn--primary btn--sm site-header__cta" to="/iletisim">
            Hemen Başla!
          </Link>
        </div>
      </div>
    </header>
  );
}

function SiteFooter() {
  const brand = useBrand();
  return (
    <footer className="site-footer">
      <div className="container site-footer__inner">
        <div className="site-footer__brand">
          <div className="brand brand--static">
            <BrandMark />
            <span className="brand__name">{brand.name}</span>
          </div>
          <p className="site-footer__about">
            Yerel işletmelerin internette bulunabilirliğini artıran firma rehberi.
          </p>
        </div>
        <nav className="site-footer__col" aria-label="Keşfet">
          <div className="site-footer__title">Keşfet</div>
          <div className="site-footer__links">
            <Link to="/firmalar">Tüm firmalar</Link>
            <Link to="/sehir/afyonkarahisar">Afyonkarahisar</Link>
            <Link to="/hakkimizda">Hakkımızda</Link>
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
