import { useEffect, useLayoutEffect, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import {
  FileText,
  Home,
  LogOut,
  MapPin,
  PlusCircle,
  Receipt,
  TrendingUp,
  Users,
  type LucideIcon,
} from "lucide-react";
import { useActor, useAuth } from "../lib/auth";
import { useBrand } from "../brand/useBrand";
import { useTheme } from "../brand/useTheme";
import { SiteHeader } from "../components/SiteLayout";
import { SyncBanner } from "../components/SyncBanner";
import { RouteDataGate } from "../components/RouteDataGate";
import { getRepById } from "../lib/repo";
import "./rep.css";

/**
 * Temsilci paneli kabuğu.
 *
 * Mobil öncelikli: küçük ekranda üst çubuk + alt sekme çubuğu, masaüstünde
 * sol sabit menü. Menü yalnızca dört saha işine ayrılmıştır; yönetici
 * menüsünün küçültülmüş kopyası değildir.
 */
const NAV: Array<{ to: string; icon: LucideIcon; label: string; match: (path: string) => boolean }> = [
  { to: "/temsilci", icon: Home, label: "Ana Sayfa", match: (p) => p === "/temsilci" || p === "/temsilci/" },
  {
    to: "/temsilci/dijital-gorunurluk",
    icon: TrendingUp,
    label: "Dijital Görünürlük",
    match: (p) => p.startsWith("/temsilci/dijital-gorunurluk"),
  },
  { to: "/temsilci/yeni", icon: PlusCircle, label: "Yeni Firma", match: (p) => p.startsWith("/temsilci/yeni") },
  {
    to: "/temsilci/taslaklar",
    icon: FileText,
    label: "Taslaklar",
    match: (p) => p.startsWith("/temsilci/taslak"),
  },
  {
    to: "/temsilci/satislarim",
    icon: Receipt,
    label: "Satışlarım",
    match: (p) => p.startsWith("/temsilci/satislarim"),
  },
  {
    to: "/temsilci/ekipler",
    icon: Users,
    label: "Ekipler",
    match: (p) => p.startsWith("/temsilci/ekipler"),
  },
];

export function RepLayout() {
  const brand = useBrand();
  const { theme } = useTheme();
  const { user, logout } = useAuth();
  const actor = useActor();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const [tabbarCompact, setTabbarCompact] = useState(false);

  useEffect(() => {
    let lastY = window.scrollY;
    let movement = 0;

    const handleScroll = () => {
      const currentY = window.scrollY;
      const delta = currentY - lastY;
      lastY = currentY;

      if (currentY < 32) {
        movement = 0;
        setTabbarCompact(false);
        return;
      }

      movement = delta > 0 ? Math.max(0, movement) + delta : Math.min(0, movement) + delta;
      if (movement > 14) {
        setTabbarCompact(true);
        movement = 0;
      } else if (movement < -10) {
        setTabbarCompact(false);
        movement = 0;
      }
    };

    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useLayoutEffect(() => {
    if (brand.id !== "rehbermax") return;
    document.documentElement.dataset.surface = theme;
    return () => {
      delete document.documentElement.dataset.surface;
    };
  }, [brand.id, theme]);

  if (!user) {
    return (
      <div className="rep-shell" data-brand={brand.id} data-surface={theme}>
        <div className="rep-main" style={{ maxWidth: 460 }}>
          <div className="rep-card" style={{ marginTop: 40 }}>
            <h1 style={{ margin: 0, fontSize: 20 }}>Satış temsilcisi girişi</h1>
            <p style={{ color: "var(--rep-muted)", fontSize: 14, lineHeight: 1.5 }}>
              Devam etmek için giriş yapın.
            </p>
            <button className="rep-btn rep-btn--primary rep-btn--block" onClick={() => navigate("/giris")}>
              Giriş sayfasına git
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (user.role !== "temsilci") {
    return (
      <div className="rep-shell" data-brand={brand.id} data-surface={theme}>
        <div className="rep-main" style={{ maxWidth: 460 }}>
          <div className="rep-card" style={{ marginTop: 40 }}>
            <h1 style={{ margin: 0, fontSize: 20 }}>Yalnızca satış temsilcilerine açık</h1>
            <p style={{ color: "var(--rep-muted)", fontSize: 14, lineHeight: 1.5 }}>
              Bu alan satış temsilcisi hesapları içindir.
            </p>
            <a className="rep-btn rep-btn--primary rep-btn--block" href="/yonetim">
              Yönetim paneline git
            </a>
          </div>
        </div>
      </div>
    );
  }

  const repName = (actor.repId ? getRepById(actor.repId)?.name : undefined) || user.name;
  const initial = (repName || "T").slice(0, 1).toUpperCase();

  return (
    <div className="rep-shell" data-brand={brand.id} data-surface={theme}>
      <aside className="rep-side" aria-label="Temsilci menüsü">
        <Link className="rep-brand" to="/temsilci">
          {brand.theme.logo ? (
            <img
              className="rep-brand__logo"
              src={theme === "dark" ? brand.theme.logo.lockupDark ?? brand.theme.logo.lockup : brand.theme.logo.lockup}
              alt={brand.name}
            />
          ) : (
            <span className="rep-brand__mark" aria-hidden="true">
              <MapPin size={18} strokeWidth={2.2} />
            </span>
          )}
          <span className="rep-brand__text">
            {!brand.theme.logo && <strong>{brand.name}</strong>}
            <span>Temsilci paneli</span>
          </span>
        </Link>

        <nav className="rep-nav">
          {NAV.map(({ to, icon: Icon, label, match }) => (
            <NavLink
              key={to}
              to={to}
              className={`rep-navlink ${match(pathname) ? "is-active" : ""}`}
            >
              <Icon size={18} strokeWidth={1.9} aria-hidden="true" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="rep-side__foot">
          <div className="rep-who">
            <span className="rep-avatar" aria-hidden="true">
              {initial}
            </span>
            <span className="rep-who__text">
              <strong>{repName}</strong>
              <span>Satış temsilcisi</span>
            </span>
          </div>
          <button
            type="button"
            className="rep-btn rep-btn--ghost rep-btn--sm rep-btn--block"
            onClick={() => {
              logout();
              navigate("/", { replace: true });
            }}
          >
            <LogOut size={15} strokeWidth={2} aria-hidden="true" />
            Çıkış yap
          </button>
        </div>
      </aside>

      <div className="rep-body">
        <SiteHeader representative />

        <main className="rep-main">
          <SyncBanner />
          <RouteDataGate />
        </main>

        <nav className={`rep-tabbar${tabbarCompact ? " is-compact" : ""}`} aria-label="Alt menü">
          {NAV.map(({ to, icon: Icon, label, match }) => (
            <Link
              key={to}
              to={to}
              className={`rep-tab ${match(pathname) ? "is-active" : ""}`}
              aria-current={match(pathname) ? "page" : undefined}
              aria-label={label}
            >
              <Icon size={21} strokeWidth={1.9} aria-hidden="true" />
              <span className="rep-tab__label">{label}</span>
            </Link>
          ))}
        </nav>
      </div>
    </div>
  );
}
