import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Compass,
  Eye,
  EyeOff,
  MapPin,
  ShieldCheck,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { SEO } from "../components/SEO";
import { ErrorBanner, InfoBanner } from "../components/ui";
import { useAuth } from "../lib/auth";
import { isSupabaseConfigured } from "../lib/supabase";
import { useBrand } from "../brand/useBrand";
import "./login.css";

/**
 * Panellere giriş (/giris).
 * Oturum mantığı lib/auth'ta: demo modda örnek hesaplar, Supabase modunda
 * signInWithPassword + profiles rolü. Bu sayfa yalnızca arayüzü yeniler.
 */
export function LoginPage() {
  const brand = useBrand();
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (user) {
    // Zaten giriş yapılmışsa rol sayfasına yönlendir
    return <RoleRedirect role={user.role} />;
  }

  return (
    <SEO title={`Giriş | ${brand.name} Paneller`} noindex>
      <div className="lg-page">
        <header className="lg-top">
          <Link className="lg-brandmark" to="/" aria-label={`${brand.name} ana sayfa`}>
            {brand.theme.logo ? (
              /* Site başlığıyla aynı kilit: işaret + kelime markası tek dosyada. */
              <img
                className="lg-brandmark__logo"
                src={brand.theme.logo.lockup}
                alt={brand.name}
                width={Math.round(30 * brand.theme.logo.aspect)}
                height={30}
              />
            ) : (
              <span className="lg-brandmark__mark" aria-hidden="true">
                {brand.theme.glyph === "compass" ? (
                  <Compass size={17} strokeWidth={2} />
                ) : (
                  <MapPin size={17} strokeWidth={2} />
                )}
              </span>
            )}
          </Link>
          <Link className="lg-top__back" to="/">
            Siteye dön
          </Link>
        </header>

        <main className="lg-main">
          <div className="lg-shell">
            {/* ——— Sol: marka anlatısı ——— */}
            <aside className="lg-brand" aria-label={`${brand.name} temsilci portalı`}>
              <span className="lg-eyebrow">
                <span className="lg-eyebrow__dot" aria-hidden="true" />
                {brand.name.toLocaleUpperCase("tr-TR")} TEMSİLCİ PORTALI
              </span>
              <h2 className="lg-brand__title">
                Her bağlantı yeni bir fırsat.
                <br />
                <span className="lg-brand__accent">Her işletme yeni bir başarı.</span>
              </h2>
              <p className="lg-brand__lead">
                İşletmeleri {brand.name} ile buluşturun, yeni müşteriler kazandırın ve emeğinizin
                karşılığını büyütün. Tüm temsilcilik süreciniz tek noktada.
              </p>

              <ul className="lg-features">
                <li>
                  <span className="lg-features__icon" aria-hidden="true">
                    <Compass size={17} strokeWidth={1.9} />
                  </span>
                  <span>
                    <strong>Yeni Fırsatlar</strong>
                    <span>İşletmeleri keşfedin, yeni müşteri bağlantıları kurun.</span>
                  </span>
                </li>
                <li>
                  <span className="lg-features__icon" aria-hidden="true">
                    <TrendingUp size={17} strokeWidth={1.9} />
                  </span>
                  <span>
                    <strong>Satışlarınız</strong>
                    <span>Görüşmelerinizi ve satış süreçlerinizi kolayca takip edin.</span>
                  </span>
                </li>
                <li>
                  <span className="lg-features__icon" aria-hidden="true">
                    <Wallet size={17} strokeWidth={1.9} />
                  </span>
                  <span>
                    <strong>Kazancınız</strong>
                    <span>Komisyonlarınızı ve hak edişlerinizi görüntüleyin.</span>
                  </span>
                </li>
              </ul>
            </aside>

            {/* ——— Sağ: giriş formu ——— */}
            <section className="lg-panel" aria-labelledby="lg-title">
              <div className="lg-panel__inner">
                <span className="lg-eyebrow">
                  <span className="lg-eyebrow__dot" aria-hidden="true" />
                  HOŞ GELDİNİZ
                </span>
                <h1 id="lg-title" className="lg-title">
                  Hesabınıza giriş yapın
                </h1>
                <p className="lg-sub">Bilgilerinizi girip devam edin.</p>

                {!isSupabaseConfigured && (
                  <div className="lg-demo">
                    <InfoBanner>
                      <strong>Demo mod:</strong> Örnek hesaplar <code>admin@demo.com</code>{" "}
                      (yönetici), <code>ayse@demo.com</code>, <code>mehmet@demo.com</code> — şifre:{" "}
                      <code>demo</code>.
                    </InfoBanner>
                  </div>
                )}

                {error && <ErrorBanner message={error} />}

                <form
                  className="lg-form"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    setPending(true);
                    setError(null);
                    const res = await login(identifier, password);
                    setPending(false);
                    if (res.ok) {
                      navigate(res.role === "admin" ? "/yonetim" : "/temsilci", { replace: true });
                    } else {
                      setError(res.error ?? "Giriş başarısız.");
                    }
                  }}
                >
                  <div className="lg-field">
                    <label className="lg-label" htmlFor="lg-identifier">
                      E-posta veya telefon
                    </label>
                    <input
                      id="lg-identifier"
                      className="lg-input"
                      type="text"
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      autoComplete="username"
                      required
                      placeholder={`info@${brand.domain}`}
                    />
                  </div>

                  <div className="lg-field">
                    <label className="lg-label" htmlFor="lg-password">
                      Şifre
                    </label>
                    <div className="lg-password">
                      <input
                        id="lg-password"
                        className="lg-input"
                        type={showPassword ? "text" : "password"}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        autoComplete="current-password"
                        required
                        placeholder="••••••••"
                      />
                      <button
                        type="button"
                        className="lg-eye"
                        onClick={() => setShowPassword((v) => !v)}
                        aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
                        aria-pressed={showPassword}
                      >
                        {showPassword ? (
                          <EyeOff size={18} strokeWidth={1.9} aria-hidden="true" />
                        ) : (
                          <Eye size={18} strokeWidth={1.9} aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  <Link className="lg-forgot" to="/sifremi-unuttum">
                    Şifremi unuttum?
                  </Link>

                  <button className="lg-submit" type="submit" disabled={pending}>
                    {pending ? "Giriş yapılıyor…" : "Giriş yap"}
                    {!pending && <ArrowRight size={18} strokeWidth={2.2} aria-hidden="true" />}
                  </button>
                </form>

                <div className="lg-divider">
                  <span>Hesabınız yok mu?</span>
                </div>

                <Link className="lg-secondary" to="/basvuru">
                  Temsilci başvurusu yapın
                </Link>
                <p className="lg-hint">Hesaplar başvuru sonrası ekibimiz tarafından açılır.</p>

                <p className="lg-trust">
                  <ShieldCheck size={15} strokeWidth={2} aria-hidden="true" />
                  Güvenli bağlantı
                  <span aria-hidden="true">·</span>
                  <Link to="/kvkk">KVKK aydınlatma metni</Link>
                </p>
                <p className="lg-legal">
                  Giriş yaparak <Link to="/kullanim-kosullari">Kullanım Koşulları</Link>'nı kabul
                  etmiş olursunuz.
                </p>
              </div>
            </section>
          </div>
        </main>

        <footer className="lg-footer">
          <span>© {new Date().getFullYear()} {brand.name}</span>
        </footer>
      </div>
    </SEO>
  );
}

function RoleRedirect({ role }: { role: string }) {
  const navigate = useNavigate();
  useEffect(() => {
    navigate(role === "admin" ? "/yonetim" : "/temsilci", { replace: true });
  }, [navigate, role]);
  return (
    <div className="lg-page lg-page--center">
      <p className="lg-redirect">Giriş yapılmış, yönlendiriliyorsunuz…</p>
    </div>
  );
}
