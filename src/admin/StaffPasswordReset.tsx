import { useEffect, useState, type FormEvent } from "react";
import { Navigate } from "react-router-dom";
import { Eye, EyeOff, KeyRound, Mail, Phone } from "lucide-react";
import { useBrand } from "../brand/useBrand";
import { ErrorBanner, EmptyState, Field } from "../components/ui";
import { useActor } from "../lib/auth";
import { useLiveDataRevision } from "../lib/liveData";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { listReps } from "../lib/repo";
import { PanelHead } from "./AdminLayout";
import { StaffTabs } from "./PageTabs";

export default function AdminStaffPasswordResetPage() {
  useLiveDataRevision();
  const brand = useBrand();
  const actor = useActor();
  const [emailsByRep, setEmailsByRep] = useState<Record<string, string>>({});
  const [emailError, setEmailError] = useState<string | null>(null);
  const [loadingEmails, setLoadingEmails] = useState(false);
  const reps = brand.id === "rehbermax"
    ? listReps(actor).slice().sort((a, b) => a.name.localeCompare(b.name, "tr"))
    : [];

  useEffect(() => {
    if (brand.id !== "rehbermax" || actor.role !== "admin" || !isSupabaseConfigured || !supabase) return;
    let active = true;
    setLoadingEmails(true);
    setEmailError(null);
    void (async () => {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error || !data.session?.access_token) {
          throw new Error("Yönetici oturumu bulunamadı. Yeniden giriş yapın.");
        }
        const response = await fetch("/api/admin-staff-emails", {
          headers: { Authorization: `Bearer ${data.session.access_token}` },
          cache: "no-store",
        });
        const result = (await response.json().catch(() => ({}))) as {
          message?: string;
          staff?: Array<{ repId?: unknown; email?: unknown }>;
        };
        if (!response.ok) throw new Error(result.message || "Personel e-posta adresleri alınamadı.");
        const rows = Array.isArray(result.staff) ? result.staff : [];
        const nextEmails = Object.fromEntries(
          rows.filter(
            (row): row is { repId: string; email: string } =>
              typeof row.repId === "string" && typeof row.email === "string",
          ).map((row) => [row.repId, row.email]),
        );
        if (active) setEmailsByRep(nextEmails);
      } catch (cause) {
        if (active) setEmailError(cause instanceof Error ? cause.message : "E-posta adresleri alınamadı.");
      } finally {
        if (active) setLoadingEmails(false);
      }
    })();
    return () => { active = false; };
  }, [actor.role, brand.id]);

  if (brand.id !== "rehbermax") return <Navigate to="/yonetim/temsilciler" replace />;

  return (
    <div className="panel-content staff-page">
      <PanelHead
        title="Şifre sıfırlama"
        desc="Personelin yeni giriş şifresini belirleyin. Her işlem sunucu tarafında yönetici yetkisiyle doğrulanır."
      />
      <StaffTabs />
      {emailError && <ErrorBanner message={emailError} />}
      {!isSupabaseConfigured || !supabase ? (
        <ErrorBanner message="Supabase Auth yapılandırılmadığı için şifre sıfırlama kullanılamıyor." />
      ) : reps.length === 0 ? (
        <EmptyState title="Personel bulunamadı" description="Şifresini sıfırlamak istediğiniz personel bu listede görünür." />
      ) : (
        <section className="staff-password-list" aria-label="Personel listesi">
          {reps.map((rep) => (
            <article className="card staff-password-card" key={rep.id}>
              <div className="staff-password-card__identity">
                <span className={`reps-tile__avatar is-${rep.status}`} aria-hidden="true">
                  {rep.name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase("tr")).join("")}
                </span>
                <div>
                  <div className="staff-password-card__name">
                    <h2>{rep.name}</h2>
                    <span className="staff-password-card__email">
                      <Mail size={13} aria-hidden="true" />
                      {emailsByRep[rep.id] ?? (loadingEmails ? "E-posta yükleniyor…" : "E-posta bulunamadı")}
                    </span>
                  </div>
                  <div className="staff-password-card__meta">
                    <span>{rep.code}</span>
                    <span><Phone size={13} aria-hidden="true" />{rep.phone || "Telefon yok"}</span>
                    <span className={`reps-tile__state is-${rep.status}`}>
                      {rep.status === "aktif" ? "Aktif" : "Pasif"}
                    </span>
                  </div>
                </div>
              </div>
              <StaffPasswordReset repId={rep.id} repName={rep.name} />
            </article>
          ))}
        </section>
      )}
    </div>
  );
}

function StaffPasswordReset({ repId, repName }: { repId: string; repName: string }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  function clearForm() {
    setPassword("");
    setConfirmPassword("");
    setRevealed(false);
    setConfirmed(false);
  }

  function closeForm() {
    setOpen(false);
    clearForm();
    setError(null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSuccess(null);
    const nextPassword = password.trim();
    const nextConfirmPassword = confirmPassword.trim();
    if (nextPassword.length < 10 || nextPassword.length > 128) {
      setError("Yeni şifre 10–128 karakter arasında olmalıdır.");
      return;
    }
    if (nextPassword !== nextConfirmPassword) {
      setError("Şifre alanları eşleşmiyor.");
      return;
    }
    if (!confirmed) {
      setError("Şifre sıfırlama işlemini onaylayın.");
      return;
    }
    if (!supabase) {
      setError("Supabase oturumu bulunamadı.");
      return;
    }

    setSaving(true);
    try {
      const { data, error: sessionError } = await supabase.auth.getSession();
      if (sessionError || !data.session?.access_token) {
        throw new Error("Yönetici oturumu bulunamadı. Yeniden giriş yapın.");
      }
      const response = await fetch("/api/admin-reset-staff-password", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${data.session.access_token}`,
        },
        body: JSON.stringify({ repId, newPassword: nextPassword, confirmPassword: nextConfirmPassword }),
      });
      const result = (await response.json().catch(() => ({}))) as { message?: string };
      if (!response.ok) throw new Error(result.message || "Şifre sıfırlanamadı.");
      clearForm();
      setOpen(false);
      setSuccess(`${repName} için şifre başarıyla sıfırlandı.`);
    } catch (cause) {
      clearForm();
      setError(cause instanceof Error ? cause.message : "Şifre sıfırlanamadı.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="reps-password-reset" aria-label={`${repName} şifre işlemi`}>
      {!open ? (
        <button
          className="btn btn--sm btn--ghost"
          type="button"
          onClick={() => { setSuccess(null); setOpen(true); }}
        >
          <KeyRound size={15} aria-hidden="true" />
          Şifreyi Sıfırla
        </button>
      ) : (
        <form className="reps-password-reset__form" onSubmit={submit}>
          <div className="reps-password-reset__fields">
            <Field label="Yeni şifre" required hint="10–128 karakter.">
              <input
                type={revealed ? "text" : "password"}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                minLength={10}
                maxLength={128}
                autoComplete="new-password"
                required
              />
            </Field>
            <Field label="Yeni şifreyi tekrar gir" required>
              <input
                type={revealed ? "text" : "password"}
                value={confirmPassword}
                onChange={(event) => setConfirmPassword(event.target.value)}
                minLength={10}
                maxLength={128}
                autoComplete="new-password"
                required
              />
            </Field>
          </div>
          <label className="reps-password-reset__confirm">
            <input
              type="checkbox"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            <span>{repName} hesabının şifresini değiştirmeyi onaylıyorum.</span>
          </label>
          <div className="reps-password-reset__actions">
            <button className="btn btn--sm btn--ghost" type="button" onClick={() => setRevealed(!revealed)}>
              {revealed ? <EyeOff size={15} aria-hidden="true" /> : <Eye size={15} aria-hidden="true" />}
              {revealed ? "Gizle" : "Göster"}
            </button>
            <button className="btn btn--primary btn--sm" type="submit" disabled={saving || !confirmed}>
              {saving ? "Sıfırlanıyor…" : "Şifreyi Sıfırla"}
            </button>
            <button className="btn btn--sm btn--ghost" type="button" disabled={saving} onClick={closeForm}>
              İptal
            </button>
          </div>
        </form>
      )}
      {success && <p className="reps-password-reset__success" role="status">{success}</p>}
      {error && <p className="reps-password-reset__error" role="alert">{error}</p>}
    </section>
  );
}
