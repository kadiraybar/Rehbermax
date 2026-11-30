import { useState } from "react";
import { CheckCircle2, MapPinned } from "lucide-react";
import { ErrorBanner, Field } from "./ui";
import { createPublicLead } from "../lib/repo";
import { submitWebLead } from "../lib/dataSource";
import { isSupabaseConfigured } from "../lib/supabase";

/**
 * Boş şehir/ilçe sonucu için talep formu.
 *
 * Amaç: rehberde kaydı olmayan bir ile gelen ziyaretçiyi boş "sonuç yok"
 * ekranıyla göndermek yerine firma başvurusuna çevirmek. Kayıt mevcut web
 * adayı altyapısını kullanır (demo: createPublicLead, canlı: submit_web_lead
 * RPC); şehir kaydı olmayan illerde cityId gönderilmez, il adı notta taşınır.
 */
export function CityLeadForm({
  placeName,
  district,
  cityId,
}: {
  placeName: string;
  district?: string;
  cityId?: string;
}) {
  const [companyName, setCompanyName] = useState("");
  const [phone, setPhone] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const where = district ? `${placeName} / ${district}` : placeName;

  return (
    <section className="city-lead" aria-labelledby="city-lead-title">
      <span className="city-lead__icon" aria-hidden="true">
        <MapPinned size={24} strokeWidth={1.8} />
      </span>
      <div className="city-lead__body">
        <h3 id="city-lead-title">{where} için henüz kayıtlı firma yok</h3>
        {sent ? (
          <div className="city-lead__sent">
            <p>
              <CheckCircle2 size={18} strokeWidth={2} aria-hidden="true" />
              Başvurunuz alındı.
            </p>
            <p className="text-muted small">
              Ekibimiz verdiğiniz numaradan sizi arayıp kaydı tamamlayacak.
            </p>
          </div>
        ) : (
          <>
            <p className="city-lead__desc">
              Bu bölgede ilk firma siz olun. Firma adı ve telefonunuzu bırakın; ekibimiz
              sizi arayıp kaydı tamamlasın.
            </p>
            <form
              className="city-lead__form"
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                if (honeypot) {
                  // Bot: kayıt oluşturulmaz, başarı gibi görünür.
                  setSent(true);
                  return;
                }
                setSubmitting(true);
                try {
                  const data = {
                    companyName,
                    phone,
                    cityId,
                    district,
                    note: `${where} — boş şehir sayfasından başvuru`,
                    honeypot,
                  };
                  if (isSupabaseConfigured) {
                    await submitWebLead(data);
                  } else {
                    createPublicLead(data);
                  }
                  setSent(true);
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Başvuru kaydedilemedi.");
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              <div className="city-lead__fields">
                <Field label="Firma adı" required>
                  <input
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    required
                    maxLength={80}
                    placeholder={`${placeName} için firma adı`}
                  />
                </Field>
                <Field label="Telefon" required>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                    maxLength={30}
                    inputMode="tel"
                    placeholder="0555 111 22 33"
                  />
                </Field>
              </div>
              {/* Honeypot — görsel olarak gizli, sekme akışı dışı */}
              <input
                type="text"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
                aria-hidden="true"
                tabIndex={-1}
                autoComplete="off"
                style={{ position: "absolute", left: "-9999px", width: 1, height: 1 }}
              />
              {error && <ErrorBanner message={error} />}
              <button className="btn btn--primary" type="submit" disabled={submitting}>
                {submitting ? "Gönderiliyor…" : "Firmamı ekletin"}
              </button>
              <p className="text-muted small city-lead__note">
                Form yalnızca başvuru içindir, ödeme almaz.
              </p>
            </form>
          </>
        )}
      </div>
    </section>
  );
}
