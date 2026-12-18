import { lazy, Suspense } from "react";
import type { ReactNode } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { useBrand } from "./brand/useBrand";
import { useTheme } from "./brand/useTheme";
import { SiteLayout } from "./components/SiteLayout";
import { ScrollToTop } from "./components/ScrollToTop";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { ErrorBanner } from "./components/ui";

/*
 * Kod-bölme stratejisi: halka açık ana sayfalar hariç tüm ağır bölümler
 * route-level lazy yüklenir — yönetim/temsilci paneli kodu halka açık
 * ilk yüke dahil edilmez (performans incelemesi: S1+S2+S3).
 */

// --- Halka açık sayfalar (lazy) ---
const HomePage = lazy(() => import("./pages/HomePage"));
const RehbermaxHomePage = lazy(() => import("./pages/RehbermaxHomePage"));
const FirmsPage = lazy(() => import("./pages/FirmsPage"));
const FirmDetailPage = lazy(() => import("./pages/FirmDetailPage"));
const ContactPage = lazy(() => import("./pages/ContactPage").then((m) => ({ default: m.ContactPage })));
const PricingPage = lazy(() => import("./pages/PricingPage").then((m) => ({ default: m.PricingPage })));
const BasvuruPage = lazy(() =>
  import("./pages/StaticPages").then((m) => ({ default: m.BasvuruPage })),
);
const HakkindaPage = lazy(() =>
  import("./pages/StaticPages").then((m) => ({ default: m.HakkindaPage })),
);
const KvkkPage = lazy(() =>
  import("./pages/StaticPages").then((m) => ({ default: m.KvkkPage })),
);
const TermsPage = lazy(() =>
  import("./pages/StaticPages").then((m) => ({ default: m.TermsPage })),
);
const LoginPage = lazy(() =>
  import("./pages/LoginPage").then((m) => ({ default: m.LoginPage })),
);
const ForgotPasswordPage = lazy(() =>
  import("./pages/PasswordResetPages").then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import("./pages/PasswordResetPages").then((m) => ({ default: m.ResetPasswordPage })),
);
const NotFoundPage = lazy(() =>
  import("./pages/StaticPages").then((m) => ({ default: m.NotFoundPage })),
);

// --- Yönetim paneli (lazy — yalnızca admin rolü erişir) ---
const AdminLayout = lazy(() =>
  import("./admin/AdminLayout").then((m) => ({ default: m.AdminLayout })),
);
const AdminDashboard = lazy(() => import("./admin/Dashboard"));
const AdminCompanyWorkflow = lazy(() => import("./admin/CompanyWorkflow"));
const AdminCompanies = lazy(() => import("./admin/Companies"));
const AdminContentStudio = lazy(() => import("./admin/ContentStudio"));
const AdminCategories = lazy(() => import("./admin/Categories"));
const AdminCities = lazy(() => import("./admin/Cities"));
const AdminReps = lazy(() => import("./admin/Reps"));
const AdminNewStaff = lazy(() => import("./admin/NewStaff"));
const AdminStaffPasswordReset = lazy(() => import("./admin/StaffPasswordReset"));
const AdminTeams = lazy(() => import("./admin/Teams"));
const AdminTeamDetail = lazy(() => import("./admin/TeamDetail"));
const AdminApplications = lazy(() => import("./admin/Applications"));
const AdminLeads = lazy(() => import("./admin/Leads"));
const AdminSales = lazy(() => import("./admin/Sales"));
const AdminPayments = lazy(() => import("./admin/Payments"));
const AdminMemberships = lazy(() => import("./admin/Memberships"));
const AdminCommissions = lazy(() => import("./admin/Commissions"));
const AdminReferrals = lazy(() => import("./admin/Referrals"));
const AdminReports = lazy(() => import("./admin/Reports"));
const AdminEngagement = lazy(() => import("./admin/Engagement"));
const AdminSettings = lazy(() => import("./admin/Settings"));
const AdminAudit = lazy(() => import("./admin/Audit"));
const AdminImport = lazy(() => import("./admin/Import"));
const AdminBulkScan = lazy(() => import("./admin/BulkScanPanel"));

// --- Temsilci paneli (lazy — yalnızca temsilci rolü erişir) ---
const RepLayout = lazy(() =>
  import("./rep/RepLayout").then((m) => ({ default: m.RepLayout })),
);
const RepDashboard = lazy(() => import("./rep/Dashboard"));
const RepNewCompany = lazy(() => import("./rep/NewCompany"));
const RepDrafts = lazy(() => import("./rep/Drafts"));
const RepDraftEdit = lazy(() => import("./rep/DraftEdit"));
const RepPayment = lazy(() => import("./rep/Payment"));
const RepMySales = lazy(() => import("./rep/MySales"));
const RepTeams = lazy(() => import("./rep/Teams"));
const RepDigitalVisibility = lazy(() => import("./rep/DigitalVisibility"));

/**
 * Ana sayfa yalnız marka kimliğine göre iki görünümden birini çizer.
 * Başka hiçbir rota markaya bağlı değildir: firma/listeleme sayfaları, giriş ve
 * paneller iki alan adında da aynı bileşenlerle çalışır.
 */
function HomeRoute() {
  const brand = useBrand();
  return brand.id === "rehbermax" ? <RehbermaxHomePage /> : <HomePage />;
}

/** Lazy bölüm yüklenirken gösterilen ortak bekleme görünümü */
function PageFallback() {
  return <BrandLoader />;
}

/** Marka logosuyla sessiz, erişilebilir yükleme görünümü. */
function BrandLoader() {
  const brand = useBrand();
  const { theme } = useTheme();
  const logo = brand.theme.logo;
  const darkBrandSurface = brand.id === "rehbermax" && theme === "dark";
  const logoSrc = logo
    ? darkBrandSurface
      ? logo.lockupDark ?? logo.lockup
      : logo.lockup
    : null;

  return (
    <div
      className={`brand-loader brand-loader--${brand.id}${darkBrandSurface ? " is-dark" : ""}`}
      role="status"
      aria-live="polite"
    >
      <span className="sr-only">Sayfa hazırlanıyor</span>
      <div className="brand-loader__content" aria-hidden="true">
        {logoSrc ? (
          <img
            className="brand-loader__logo"
            src={logoSrc}
            alt=""
            loading="eager"
            fetchPriority="high"
            decoding="async"
          />
        ) : (
          <span className="brand-loader__name">{brand.name}</span>
        )}
        <span className="brand-loader__track">
          <span className="brand-loader__bar" />
        </span>
      </div>
    </div>
  );
}

/** Kritik bağlantı hatası: yeniden dene kartı (kamu ve paneller ortak). */
function BootErrorCard({ message }: { message: string | null }) {
  return (
    <div style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: "var(--space-5, 24px)" }}>
      <div className="auth-card" style={{ maxWidth: 520 }}>
        <h1>Veri bağlantısı kurulamadı</h1>
        <p className="mb-14">
          Uygulama canlı veritabanına bağlanamadı. Migration'ların uygulandığından ve
          bağlantı bilgilerinin doğru olduğundan emin olun; internet bağlantınızı kontrol edin.
        </p>
        <ErrorBanner message={message ?? "Bilinmeyen hata"} />
        <button
          type="button"
          className="btn btn--primary btn--block"
          onClick={() => window.location.reload()}
        >
          Yeniden dene
        </button>
      </div>
    </div>
  );
}

/**
 * Kamu sayfası kapısı: yalnız KAMU (anon) görüntüsünü bekler — 5 tablo.
 * Panel verisi (satış/ödeme/komisyon/personel) burada BEKLENMEZ. Kamu
 * görüntüsü hiç gelmezse (ağ yok) "Yeniden dene" kartı görünür; sonsuz
 * bekleme ekranı olmaz.
 */
function PublicBoot({ children }: { children: ReactNode }) {
  const { publicReady, phase, bootError } = useAuth();
  if (publicReady) return <div className="brand-page-reveal">{children}</div>;
  if (phase === "error") return <BootErrorCard message={bootError} />;
  return <BrandLoader />;
}

/**
 * Supabase modunda panel açılış kapısı profil/rol doğrulamasını bekler.
 * Panel kabuğu bundan sonra görünür; RouteDataGate sayfa içeriğini gerekli
 * veriler gelene kadar kapalı tutar. Demo modda phase zaten "ready".
 */
function PanelBoot({ children }: { children: ReactNode }) {
  const { phase, bootError } = useAuth();
  if (phase === "booting") return <BrandLoader />;
  if (phase === "error") return <BootErrorCard message={bootError} />;
  return <>{children}</>;
}

/** Route-level role check, before either protected panel tree is rendered. */
function RequireRole({ role, children }: { role: "admin" | "temsilci"; children: ReactNode }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/giris" replace />;
  if (user.role !== role) {
    return <RoleError expected={role === "admin" ? "yönetici" : "satış temsilcisi"} />;
  }
  return <>{children}</>;
}

export default function App() {
  return (
    <AuthProvider>
      <BrowserRouter>
        {/* Rota değişiminde sayfa başına dön (geri/ileri hariç) */}
        <ScrollToTop />
        {/* Hata sınırı Suspense'i dışında olmalı: chunk çözümlemesi sırasında
            firlayan hata Suspense'ten yukarı akar ve burada yakalanır. */}
        <ErrorBoundary>
            <Suspense fallback={<PageFallback />}>
            <Routes>
              {/* ===== Halke açık site (yalnız kamu görüntüsünü bekler) ===== */}
              <Route element={<PublicBoot><SiteLayout /></PublicBoot>}>
                <Route index element={<HomeRoute />} />
                <Route path="firmalar" element={<FirmsPage />} />
                <Route path="firma/:slug" element={<FirmDetailPage />} />
                <Route path="kategori/:catSlug" element={<FirmsPage />} />
                <Route path="sehir/:citySlug" element={<FirmsPage />} />
                <Route path="sehir/:citySlug/:district" element={<FirmsPage />} />
                <Route path="iletisim" element={<ContactPage />} />
                <Route path="fiyatlar" element={<PricingPage />} />
                <Route path="hakkimizda" element={<HakkindaPage />} />
                <Route path="kvkk" element={<KvkkPage />} />
                <Route path="kullanim-kosullari" element={<TermsPage />} />
                <Route path="basvuru" element={<BasvuruPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>

              {/* ===== Ortak giriş — snapshot'sız açılır ===== */}
              <Route path="giris" element={<LoginPage />} />
              {/* Şifre yenileme — oturum/panel verisi beklemez */}
              <Route path="sifremi-unuttum" element={<ForgotPasswordPage />} />
              <Route path="sifre-yenile" element={<ResetPasswordPage />} />

              {/* ===== Yönetim paneli (yalnızca admin rolü) ===== */}
              <Route path="yonetim" element={<PanelBoot><RequireRole role="admin"><AdminLayout /></RequireRole></PanelBoot>}>
                <Route index element={<AdminDashboard />} />
                <Route path="firma-akisi" element={<AdminCompanyWorkflow />} />
                <Route path="firmalar" element={<AdminCompanies />} />
                <Route path="icerik" element={<AdminContentStudio />} />
                <Route path="kategoriler" element={<AdminCategories />} />
                <Route path="sehirler" element={<AdminCities />} />
                <Route path="ice-aktar" element={<AdminImport />} />
                <Route path="toplu-tarama" element={<AdminBulkScan />} />
                <Route path="temsilciler" element={<AdminReps />} />
                <Route path="ekipler" element={<AdminTeams />} />
                <Route path="ekipler/:teamId" element={<AdminTeamDetail />} />
                <Route path="basvurular" element={<AdminApplications />} />
                <Route path="personel-ekle" element={<AdminNewStaff />} />
                <Route path="sifre-sifirlama" element={<AdminStaffPasswordReset />} />
                <Route path="adaylar" element={<AdminLeads />} />
                <Route path="satislar" element={<AdminSales />} />
                <Route path="odemeler" element={<AdminPayments />} />
                <Route path="uyelikler" element={<AdminMemberships />} />
                <Route path="komisyonlar" element={<AdminCommissions />} />
                <Route path="referanslar" element={<AdminReferrals />} />
                <Route path="raporlar" element={<AdminReports />} />
                <Route path="etkilesimler" element={<AdminEngagement />} />
                <Route path="ayarlar" element={<AdminSettings />} />
                <Route path="denetim" element={<AdminAudit />} />
              </Route>

              {/* ===== Satış temsilcisi paneli (yalnızca temsilci rolü) ===== */}
              <Route path="temsilci" element={<PanelBoot><RequireRole role="temsilci"><RepLayout /></RequireRole></PanelBoot>}>
                <Route index element={<RepDashboard />} />
                <Route path="yeni" element={<RepNewCompany />} />
                <Route path="taslaklar" element={<RepDrafts />} />
                <Route path="taslak/:id" element={<RepDraftEdit />} />
                <Route path="taslak/:id/odeme" element={<RepPayment />} />
                <Route path="satislarim" element={<RepMySales />} />
                <Route path="dijital-gorunurluk" element={<RepDigitalVisibility />} />
                <Route path="ekipler" element={<RepTeams />} />
                {/* Eski bağlantılar korunur: yer imleri kırılmaz */}
                <Route path="firmalar" element={<Navigate to="/temsilci/taslaklar" replace />} />
                <Route path="uyelik" element={<Navigate to="/temsilci/taslaklar" replace />} />
                <Route path="adaylar" element={<Navigate to="/temsilci/taslaklar" replace />} />
                <Route path="satislar" element={<Navigate to="/temsilci/satislarim" replace />} />
                <Route path="*" element={<Navigate to="/temsilci" replace />} />
              </Route>

              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
        </ErrorBoundary>
      </BrowserRouter>
    </AuthProvider>
  );
}

/** Yetki hatasında gösterilecek ortak görünüm */
export function RoleError({ expected }: { expected: string }) {
  return (
    <div className="auth-wrap">
      <div className="auth-card">
        <h1>Erişim engellendi</h1>
        <p className="mb-14">Bu bölüm yalnızca <strong>{expected}</strong> rolüne açık.</p>
        <a className="btn btn--primary btn--block" href="/giris">
          Giriş sayfasına dön
        </a>
      </div>
    </div>
  );
}
