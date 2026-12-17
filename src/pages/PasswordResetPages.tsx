import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Eye, EyeOff } from "lucide-react";
import { SEO } from "../components/SEO";
import { ErrorBanner, InfoBanner } from "../components/ui";
import {
  RESET_SENT_MESSAGE,
  readRecoveryLink,
  requestPasswordReset,
  setNewPassword,
  waitForRecoverySession,
} from "../lib/passwordReset";
import { isSupabaseConfigured } from "../lib/supabase";
import { useBrand } from "../brand/useBrand";
import "./login.css";

/**
 * ŞİFRE YENİLEME EKRANLARI — /sifremi-unuttum ve /sifre-yenile.
 *
 * İş mantığı `lib/passwordReset.ts` içinde (React dışı, test edilebilir);
 * bu dosyalık yalnız arayüz durumlarıdır. Her iki ekran da giriş ekranının
 * (.lg-*) tasarım diliyle, noindex ile dizin dışında kalır.
 */

function ResetShell({ title, lead, children }: { title: string; lead: string; children: ReactNode }) {
  const brand = useBrand();
  return (
    <SEO title={`${title} | ${brand.name} Paneller`} noindex>
      <div className="lg-page lg-page--center">
        <section className="lg-panel" aria-labelledby="pr-title">
          <div className="lg-panel__inner">
            <span className="lg-eyebrow">
              <span className="lg-eyebrow__dot" aria-hidden="true" />
              ŞİFRE YENİLEME
            </span>
            <h1 className="lg-title" id="pr-title">
              {title}
            </h1>
            <p className="lg-sub">{lead}</p>
            {children}
            <p className="lg-trust">
              <Eye size={15} strokeWidth={2} aria-hidden="true" />
              Bağlantı yalnız sizin e-postanıza gönderilir
              <span aria-hidden="true">·</span>
              <Link to="/kvkk">KVKK aydınlatma metni</Link>
            </p>
          </div>
        </section>
      </div>
    </SEO>
  );
}

/* ============ 1) E-POSTA GİRİŞİ (/sifremi-unuttum) ============ */

export function ForgotPasswordPage() {
  const brand = useBrand();
  const [email, setEmail] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Başarıda genel mesaj saklanır — kayıt durumu asla gösterilmez. */
  const [sent, setSent] = useState(false);

  return (
    <ResetShell
      title="Şifrenizi yenileyin"
      lead="Kayıtlı e-posta adresinize, şifrenizi sıfırlamanız için güvenli bir bağlantı gönderelim."
    >
      {!isSupabaseConfigured && (
        <InfoBanner>
          <strong>Demo mod:</strong> Şifre yenileme yalnız gerçek Supabase modunda çalışır.
        </InfoBanner>
      )}

      {error && <ErrorBanner message={error} />}

      {sent ? (
        <>
          <InfoBanner>{RESET_SENT_MESSAGE}</InfoBanner>
          <button
            type="button"
            className="lg-submit"
            onClick={() => {
              setSent(false);
              setError(null);
            }}
          >
            Tekrar gönder
          </button>
          <Link className="lg-secondary" to="/giris">
            Giriş sayfasına dön
          </Link>
        </>
      ) : (
        <>
          <form
            className="lg-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setPending(true);
              setError(null);
              const res = await requestPasswordReset(email);
              setPending(false);
              if (res.ok) {
                setSent(true);
                setEmail("");
              } else {
                setError(res.error ?? "İşlem tamamlanamadı; tekrar deneyin.");
              }
            }}
          >
            <div className="lg-field">
              <label className="lg-label" htmlFor="pr-email">
                E-posta adresi
              </label>
              <input
                id="pr-email"
                className="lg-input"
                type="email"
                inputMode="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                placeholder={`info@${brand.domain}`}
              />
            </div>
            <button className="lg-submit" type="submit" disabled={pending}>
              {pending ? "Gönderiliyor…" : "Yenileme bağlantısı gönder"}
              {!pending && <ArrowRight size={18} strokeWidth={2.2} aria-hidden="true" />}
            </button>
          </form>

          <p className="lg-hint">
            Telefonla giriş yapıyorsanız, hesabınıza bağlı e-posta adresini girin — telefon
            numarasından e-posta tahmin edilmez. Hesabınıza bağlı bir e-posta yoksa veya
            adresinizi bilmiyorsanız yöneticinizle iletişime geçin.
          </p>

          <Link className="lg-secondary" to="/giris">
            Giriş sayfasına dön
          </Link>
        </>
      )}
    </ResetShell>
  );
}

/* ============ 2) YENİ ŞİFRE (/sifre-yenile) ============ */

type ResetView = "checking" | "form" | "invalid" | "done";

export function ResetPasswordPage() {
  const navigate = useNavigate();
  const [view, setView] = useState<ResetView>("checking");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /*
   * Açılışta bağlantı doğrulanır: expired belirteç anında görünür; recovery
   * belirteci varsa supabase-js oturum takası tamamlanana kadar bekle.
   * Oturum yoksa (geçersiz/süresi dolmuş/açık ziyaret) yeniden iste seçeneği.
   */
  useEffect(() => {
    let alive = true;
    const link = readRecoveryLink(window.location.search + window.location.hash);
    if (link === "expired") {
      setView("invalid");
    } else {
      void waitForRecoverySession(link === "recovery" ? 8000 : 2000).then((ok) => {
        if (alive) setView(ok ? "form" : "invalid");
      });
    }
    return () => {
      alive = false;
    };
  }, []);

  if (view === "checking") {
    return (
      <ResetShell title="Şifre yenileme" lead="Bağlantı doğrulanıyor…">
        <p className="lg-hint" role="status" aria-busy="true">
          Lütfen bekleyin.
        </p>
      </ResetShell>
    );
  }

  if (view === "invalid") {
    return (
      <ResetShell
        title="Bağlantı geçersiz"
        lead="Şifre yenileme bağlantısı geçersiz veya süresi dolmuş olabilir."
      >
        <ErrorBanner message="Yeni bir bağlantı isteyerek tekrar deneyin." />
        <Link className="lg-submit" to="/sifremi-unuttum">
          Yeni bağlantı iste
          <ArrowRight size={18} strokeWidth={2.2} aria-hidden="true" />
        </Link>
        <Link className="lg-secondary" to="/giris">
          Giriş sayfasına dön
        </Link>
      </ResetShell>
    );
  }

  if (view === "done") {
    return (
      <ResetShell
        title="Şifreniz güncellendi"
        lead="Artık yeni şifrenizle giriş yapabilirsiniz."
      >
        <InfoBanner>Şifre başarıyla güncellendi.</InfoBanner>
        <button type="button" className="lg-submit" onClick={() => navigate("/giris", { replace: true })}>
          Giriş sayfasına git
          <ArrowRight size={18} strokeWidth={2.2} aria-hidden="true" />
        </button>
      </ResetShell>
    );
  }

  return (
    <ResetShell title="Yeni şifre belirleyin" lead="Yeni şifrenizi iki alana da girin.">
      {error && <ErrorBanner message={error} />}

      <form
        className="lg-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setPending(true);
          setError(null);
          const res = await setNewPassword(password, confirm);
          setPending(false);
          if (res.ok) {
            setView("done");
          } else if (res.invalidLink) {
            setView("invalid");
          } else {
            setError(res.error ?? "Şifre güncellenemedi; tekrar deneyin.");
          }
        }}
      >
        <div className="lg-field">
          <label className="lg-label" htmlFor="pr-password">
            Yeni şifre
          </label>
          <div className="lg-password">
            <input
              id="pr-password"
              className="lg-input"
              type={showPassword ? "text" : "password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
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

        <div className="lg-field">
          <label className="lg-label" htmlFor="pr-confirm">
            Yeni şifreyi tekrar gir
          </label>
          <div className="lg-password">
            <input
              id="pr-confirm"
              className="lg-input"
              type={showConfirm ? "text" : "password"}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              required
              placeholder="••••••••"
            />
            <button
              type="button"
              className="lg-eye"
              onClick={() => setShowConfirm((v) => !v)}
              aria-label={showConfirm ? "Şifreyi gizle" : "Şifreyi göster"}
              aria-pressed={showConfirm}
            >
              {showConfirm ? (
                <EyeOff size={18} strokeWidth={1.9} aria-hidden="true" />
              ) : (
                <Eye size={18} strokeWidth={1.9} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <button className="lg-submit" type="submit" disabled={pending}>
          {pending ? "Güncelleniyor…" : "Şifreyi güncelle"}
          {!pending && <ArrowRight size={18} strokeWidth={2.2} aria-hidden="true" />}
        </button>
      </form>

      <p className="lg-hint">Şifre en az 6 karakter olmalıdır.</p>
    </ResetShell>
  );
}
