import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { PanelHead } from "./AdminLayout";
import { StaffTabs } from "./PageTabs";
import { ErrorBanner, Field } from "../components/ui";
import { useActor } from "../lib/auth";
import { useLiveDataRevision } from "../lib/liveData";
import { isSupabaseConfigured, supabase } from "../lib/supabase";
import { loadSnapshot } from "../lib/dataSource";
import { applySnapshotPartial, createRep, updateRep } from "../lib/repo";

export default function AdminNewStaffPage() {
  return <AdminNewStaff />;
}

/**
 * Personel ekle — Temsilciler listesinden ayrılmış kendi sayfası.
 * Hesap açma akışı Supabase Auth üzerinden yürür; form gönderildikten sonra
 * sayfa boşaltılır ve yeni kayda bağlantı gösterilir.
 */
function AdminNewStaff() {
  useLiveDataRevision();
  const actor = useActor();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [commission, setCommission] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<string | null>(null);

  function clearNewStaff() {
    setName("");
    setPhone("");
    setEmail("");
    setPassword("");
    setCommission("");
  }

  async function createStaff(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setCreated(null);
    const fullName = name.trim();
    const parts = fullName.split(/\s+/);
    if (parts.length < 2) {
      setError("Ad ve soyadı birlikte girin.");
      return;
    }
    if (!isSupabaseConfigured || !supabase) {
      // Demo modda auth hesabı oluşturulamaz; yalnız yerel personel kaydı açılır.
      try {
        const rep = createRep(fullName, phone, actor);
        if (commission !== "") {
          updateRep(rep.id, { customCommissionRate: Number(commission) }, actor);
        }
        clearNewStaff();
        setCreated(fullName);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Personel oluşturulamadı.");
      }
      return;
    }
    setCreating(true);
    try {
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) throw new Error("Oturum bulunamadı; yeniden giriş yapın.");
      const res = await fetch("/api/admin-create-user", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          firstName: parts[0],
          lastName: parts.slice(1).join(" "),
          phone,
          email,
          password,
          customCommissionRate: commission === "" ? null : Number(commission),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      if (!res.ok) throw new Error(body.message || "Personel oluşturulamadı.");
      // Sunucu tarafında oluşan yeni personel satırı: yalnız temsilci
      // tablosu tazelenir (Aşama 3 — tam görüntü indirilmez).
      const { db, tables } = await loadSnapshot({ tables: ["sales_reps"] });
      applySnapshotPartial(db, tables);
      clearNewStaff();
      setCreated(fullName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Personel oluşturulamadı.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="panel-content staff-page">
      <PanelHead
        title="Personel ekle"
        desc="Yeni temsilci hesabı açın; giriş bilgileri ve komisyon oranı buradan tanımlanır."
      />
      <StaffTabs />
      {error && <ErrorBanner message={error} />}

      {created && (
        <div className="reps-created" role="status">
          <span>
            <strong>{created}</strong> için personel kaydı oluşturuldu.
          </span>
          <Link to="/yonetim/temsilciler">
            Temsilciler listesinde gör
            <ChevronRight size={14} strokeWidth={2.2} aria-hidden="true" />
          </Link>
        </div>
      )}

      <section className="card card__pad reps-create">
        <div className="reps-create__head">
          <h2 className="reps-create__title">Hesap bilgileri</h2>
          <p className="text-muted small reps-create__hint">
            {isSupabaseConfigured
              ? "Hesap Supabase Auth üzerinde açılır; personel e-posta veya telefonla giriş yapabilir."
              : "Demo mod: hesap yalnızca yerel olarak oluşturulur, giriş yapılamaz."}
          </p>
        </div>
        <form className="reps-form" onSubmit={createStaff}>
          <Field label="Ad soyad" required>
            <input value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
          <Field label="Telefon" required>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="0555 000 00 00"
              required
            />
          </Field>
          <Field label="E-posta" required>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="personel@ornek.com"
              autoComplete="off"
              required={isSupabaseConfigured}
            />
          </Field>
          <Field label="İlk giriş şifresi" required={isSupabaseConfigured} hint="En az 6 karakter.">
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              autoComplete="new-password"
              required={isSupabaseConfigured}
            />
          </Field>
          <Field label="Komisyon oranı (%)">
            <input
              type="number"
              min={0}
              max={100}
              step="0.01"
              inputMode="decimal"
              value={commission}
              onChange={(e) => setCommission(e.target.value)}
              placeholder="Genel"
            />
          </Field>
          <div className="reps-form__actions">
            <button className="btn btn--primary" type="submit" disabled={creating}>
              {creating ? "Oluşturuluyor…" : "Personel oluştur"}
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
