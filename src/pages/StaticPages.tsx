import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { CheckCircle2, Compass } from "lucide-react";
import { SEO } from "../components/SEO";
import { ErrorBanner, Field, InfoBanner } from "../components/ui";
import { createPublicApplication } from "../lib/repo";
import { useBrand } from "../brand/useBrand";
import { isSupabaseConfigured } from "../lib/supabase";
import { submitRepApplication } from "../lib/dataSource";
import { ABOUT_DESCRIPTION } from "../lib/seoBuild";

/* ============ PERSONEL BAŞVURUSU (referans bağlantısı) ============ */

/**
 * Halka açık personel başvuru formu (/basvuru?ref=AF-001).
 * Referans kimliği URL'den okunur ve formda değiştirilemez; sunucu kodu
 * yeniden çözerek personeli ve ekibini belirler (0012). Başvuru beklemede
 * kaydedilir — onay ve hesap oluşturma yalnız yöneticidedir (sonraki aşama).
 */
export function BasvuruPage() {
  const brand = useBrand();
  const [searchParams] = useSearchParams();
  const refCode = (searchParams.get("ref") ?? "").trim().toUpperCase();
  const [sent, setSent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  // Honeypot: bot doldurulursa başvuru YAPILMAYA ama başarı gibi görünür.
  const [honeypot, setHoneypot] = useState("");

  return (
    <SEO title={`Personel Başvurusu | ${brand.name}`} noindex>
      <div className="section container" style={{ maxWidth: 720 }}>
        <div className="page-head">
          <h2>Personel Başvurusu</h2>
          <p>
            Bir personelimizin referans bağlantısıyla geldiyseniz başvuru formunu doldurun.
            Başvurunuz değerlendirilmek üzere kaydedilir.
          </p>
        </div>

        <div className="card card__pad">
          {sent ? (
            <div>
              <p style={{ color: "var(--success)", margin: "10px 0 6px" }} aria-hidden="true">
                <CheckCircle2 size={30} strokeWidth={1.8} />
              </p>
              <p style={{ fontWeight: 600, marginBottom: 6 }}>Başvurunuz alındı.</p>
              <p className="text-muted small">
                Başvurunuz incelenmek üzere kaydedildi. Değerlendirme sonucu hakkında size
                dönüş yapılacaktır.
              </p>
            </div>
          ) : !refCode ? (
            <InfoBanner>
              Bu sayfa bir personel referans bağlantısıyla açılmalıdır. Başvurunuzu davet
              eden personele ulaşıp bağlantı isteyin.
            </InfoBanner>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError(null);
                if (honeypot) {
                  // Honeypot doldurdu → bot. Kayıt oluşturulmaz, başarı gibi görünür.
                  setSent(true);
                  return;
                }
                setSubmitting(true);
                try {
                  const data = { firstName, lastName, phone, email, refCode, honeypot };
                  if (isSupabaseConfigured) {
                    // Canlı mod: yazma yalnız 0012 submit_rep_application RPC'siyle —
                    // referans personeli ve ekip SUNUCUDA çözülür.
                    await submitRepApplication(data);
                  } else {
                    // Demo mod: aynı yerel doğrulama ve kayıt
                    createPublicApplication(data);
                  }
                  setSent(true);
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Başvuru kaydedilemedi.");
                } finally {
                  setSubmitting(false);
                }
              }}
            >
              {/* Referans personeli URL'den gelir; kullanıcı değiştiremez. */}
              <p className="text-muted small" style={{ margin: "0 0 12px" }}>
                Referans personel kodu: <strong>{refCode}</strong> — bağlantıyla
                geldiğiniz için bu alan değiştirilemez.
              </p>
              <div className="form-grid">
                <Field label="Ad" required>
                  <input
                    value={firstName}
                    onChange={(e) => setFirstName(e.target.value)}
                    required
                    maxLength={50}
                    placeholder="Adınız"
                    autoComplete="given-name"
                  />
                </Field>
                <Field label="Soyad" required>
                  <input
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    required
                    maxLength={50}
                    placeholder="Soyadınız"
                    autoComplete="family-name"
                  />
                </Field>
                <Field label="Telefon" required>
                  <input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    required
                    placeholder="0555 111 22 33"
                    inputMode="tel"
                    autoComplete="tel"
                  />
                </Field>
                <Field label="E-posta" required>
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                    placeholder="ornek@eposta.com"
                    autoComplete="email"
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
                style={{ position: "absolute", left: -9999, width: 1, height: 1 }}
              />
              {error && <ErrorBanner message={error} />}
              <button className="btn btn--primary" type="submit" disabled={submitting}>
                {submitting ? "Gönderiliyor…" : "Başvuruyu gönder"}
              </button>
              <p className="text-muted small" style={{ marginTop: 10 }}>
                Başvuru, yönetici onayına kadar beklemede tutulur; gönderim kişisel bir
                personel hesabı oluşturmaz.
              </p>
            </form>
          )}
        </div>
      </div>
    </SEO>
  );
}

/* ============ HAKKIMIZDA ============ */

export function HakkindaPage() {
  const brand = useBrand();
  return (
    <SEO title={`Hakkımızda | ${brand.name}`} description={ABOUT_DESCRIPTION}>
      <div className="section container" style={{ maxWidth: 760 }}>
        <div className="page-head">
          <h2>Hakkımızda</h2>
        </div>
        <div className="card card__pad">
          <p style={{ lineHeight: 1.7 }}>
            <strong>{brand.name}</strong>; Türkiye genelindeki firma, işletme, kategori ve
            yerel hizmetleri tek bir çevrim içi rehberde toplayan bağımsız bir platformdur.
            Yayın adresi <strong>{brand.domain}</strong> adresidir. {brand.name} bağımsız bir
            markadır; benzer ad taşıyan başka sitelerle ortaklığı veya bağlantısı yoktur.
          </p>
          <h3 style={{ fontWeight: 800, margin: "18px 0 6px" }}>Ne yapar?</h3>
          <p className="text-muted" style={{ lineHeight: 1.7 }}>
            Amaç basittir: kullanıcı doğru işletmeyi hızlı bulsun. Arama; il, ilçe, kategori ve
            firma adıyla yapılır. Her işletmenin kendi sayfası vardır ve bu sayfa telefon, adres,
            çalışma saatleri ile yol tarifi bilgisini tek yerde sunar. Ziyaretçi aracıya gerek
            kalmadan doğrudan işletmeye ulaşır.
          </p>
          <h3 style={{ fontWeight: 800, margin: "18px 0 6px" }}>Nasıl çalışır?</h3>
          <p className="text-muted" style={{ lineHeight: 1.7 }}>
            Kayıtlar açık kaynaklardan ve işletmelerin kendi başvurularından toplanır; yönetici
            onayından sonra yayına alınır. İşletme sahipleri bilgilerinin güncellenmesini veya
            kaldırılmasını talep edebilir. Rehberi keşfetmek ve işletmelere ulaşmak ücretsizdir.
          </p>
          <h3 style={{ fontWeight: 800, margin: "18px 0 6px" }}>Kapsam</h3>
          <p className="text-muted" style={{ lineHeight: 1.7 }}>
            Rehber illere, ilçelere ve hizmet kategorilerine göre büyür. Hedef, Türkiye'nin her
            ilinde yerel işletmelerin iletişim bilgisine ulaşılan güvenilir bir kaynak olmaktır.
          </p>
        </div>
      </div>
    </SEO>
  );
}

/* ============ KVKK ============ */

export function KvkkPage() {
  const brand = useBrand();
  return (
    <SEO title={`KVKK Aydınlatma Metni | ${brand.name}`}>
      <div className="section container" style={{ maxWidth: 760 }}>
        <div className="page-head">
          <h2>KVKK Aydınlatma Metni</h2>
          <p>6698 sayılı KVKK kapsamında özet bilgilendirme.</p>
        </div>
        <div className="card card__pad">
          <h3 style={{ fontWeight: 800, marginBottom: 6 }}>1. Veri Sorumlusu</h3>
          <p className="text-muted" style={{ lineHeight: 1.65 }}>
            Afyon Reklam, Kurtuluş Caddesi No:45/3, Merkez / Afyon. Veri sorumlusuna
            <a href="mailto:kadirayb@icloud.com">kadirayb@icloud.com</a> adresinden ulaşılabilir.
          </p>
          <h3 style={{ fontWeight: 800, margin: "16px 0 6px" }}>2. İşlenen Veriler</h3>
          <p className="text-muted" style={{ lineHeight: 1.65 }}>
            Halka açık sayfalarda gerçek kişisel veri işlenmez; işletmelere ait ticari iletişim
            bilgileri (unvan, telefon, adres) açık kaynak olarak sunulur. Yönetim ve temsilci
            panellerindeki geçici oturum bilgileri yalnızca erişim denetimi amacıyla işlenir ve
            kısıtlı tutulur.
          </p>
          <h3 style={{ fontWeight: 800, margin: "16px 0 6px" }}>3. Kişisel Veri Talepleri</h3>
          <p className="text-muted" style={{ lineHeight: 1.65 }}>
            KVKK m.11 kapsamındaki taleplerinizi <a href="mailto:kadirayb@icloud.com">kadirayb@icloud.com</a>
            adresine iletebilirsiniz; talepler 30 gün içinde yanıtlanır.
          </p>
        </div>
      </div>
    </SEO>
  );
}

/* ============ KULLANIM KOŞULLARI ============ */

export function TermsPage() {
  const brand = useBrand();
  return (
    <SEO title={`Kullanım Koşulları | ${brand.name}`}>
      <div className="section container" style={{ maxWidth: 760 }}>
        <div className="page-head">
          <h2>Kullanım Koşulları</h2>
        </div>
        <div className="card card__pad">
          <p className="text-muted" style={{ lineHeight: 1.7 }}>
            Sitedeki firma bilgileri işletmeler tarafından sağlanır; doğruluk çalışılsa da güncelliği
            taahhüt edilemez. Yanlış veya yanıltıcı içerik tespit edilen kayıtlar platform
            tarafından yayından kaldırılabilir. Yönetim ve temsilci panelleri yalnızca yetkili
            hesaplara açıktır; yetkisiz erişim girişimleri kayıt altına alınır.
          </p>
        </div>
      </div>
    </SEO>
  );
}

/* ============ 404 ============ */

export function NotFoundPage() {
  const brand = useBrand();
  return (
    <SEO title={`Sayfa bulunamadı | ${brand.name}`} noindex>
      <div className="section container" style={{ padding: "48px 16px" }}>
        <div className="empty-state">
          <span className="empty-state__icon" aria-hidden="true">
            <Compass size={34} strokeWidth={1.5} />
          </span>
          <h3>Sayfa bulunamadı</h3>
          <p>Aradığınız sayfa taşınmış ya da hiç var olmamış olabilir.</p>
          <Link className="btn btn--primary" to="/">
            Ana sayfaya dön
          </Link>
        </div>
      </div>
    </SEO>
  );
}
