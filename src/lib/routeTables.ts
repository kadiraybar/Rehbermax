import { COMPANY_SUMMARY_TABLE, PANEL_CORE_TABLES } from "./dataSource";

/**
 * Panel çekirdeği ve rota verileri ilk görünüm için birlikte yüklenir.
 *
 * Profil doğrulanınca panel kabuğu hemen açılır. Aktif rota, çekirdek ve
 * kendisine özel tabloları `ensureTables` ile aynı istek turunda yükler;
 * RouteDataGate veri gelmeden sayfa içeriğini çizmez.
 *
 * Kurallar:
 *  - Panel rotaları `PANEL_CORE_TABLES` + rota tablolarını taşır.
 *  - Kamu ve giriş rotaları [] döner.
 *  - Tablolar bir kez yüklendikten sonra ROTA DEĞİŞİMİNDE BOŞALTILMAZ;
 *    yalnız oturum/rol değişiminde çekirdek dışı her şey sıfırlanır
 *    (bkz. applyCoreSnapshot).
 *  - Sayfa düzeyi ihtiyaçlar kaynak kodundan çıkarıldı (repo içeren
 *    fonksiyonların okuduğu tablolar): publish guard → satış+ödeme,
 *    silme etkisi → denetim+etkileşim, EarningsInfo → komisyon özetleri vb.
 */

const PIPELINE = [
  "sales",
  "payments",
  "memberships",
  "commissions",
  "commission_payouts",
  "referrals",
  "team_commissions",
  "team_commission_payouts",
] as const;

const TEAM = ["teams", "teams_overview", "team_join_applications"] as const;

const ENGAGE = [
  "company_engagement_counters",
  "company_engagement_notifications",
] as const;

const CORE_ONLY_RULES: ReadonlyArray<{ pattern: string; tables: readonly string[] }> = [
  { pattern: "/yonetim/personel-ekle", tables: [] },
  { pattern: "/yonetim/sifre-sifirlama", tables: [] },
  { pattern: "/temsilci/taslaklar", tables: [] },
  { pattern: "/temsilci/taslak/:id/odeme", tables: [] },
];

/**
 * AŞAMA 4: `companies` panel çekirdeğinden çıkarıldı — firma listesi sayfalı
 * ve sunucu taraflı iner. Ancak TAM firma listesine ihtiyaç duyan rotalar
 * burada açıkça ister (`ensureTables` → tam indirme). Listeyi yalnız sayfa
 * üzerinden okuyan `/yonetim/firmalar` BİLEREK yazılmaz.
 */
const FULL_COMPANIES = ["companies"] as const;

/**
 * ÖZET firma listesi: ad, durum, kategori/şehir/ilçe, telefon ve temsilci.
 * Panel sayaçları, ad eşlemesi ve listeleri için yeterli; tam satır ~1 KB,
 * özet ~200 bayt. Bir kez iner, oturum boyunca bellekte kalır.
 */
const SUMMARY_COMPANIES = [COMPANY_SUMMARY_TABLE] as const;

/** Tam yol deseni (`:x` her segmenti karşılar) → o rotada eklenen tablolar. */
const RULES: ReadonlyArray<{ pattern: string; tables: readonly string[] }> = [
  /* ===== Yönetim paneli ===== */
  // Dashboard: satış zinciri + ekip + firma indeksi. Etkileşim sayaçları
  // BİLEREK yok (A): ~20 bin satırlık sayaç ilk ekranı bekletmesin —
  // DigitalVisibility panel açıldıktan sonra arka planda `ensureTables` ile
  // ister (tek-uçuş paylaşımı korunur; bkz. ENGAGEMENT_KEY).
  { pattern: "/yonetim", tables: [...PIPELINE, "teams", ...SUMMARY_COMPANIES] },
  // Yayın guard'ı (satış+ödeme), dönüşüm (satış/üyelik/komisyon), ödeme onayı
  { pattern: "/yonetim/firma-akisi", tables: [...PIPELINE, ...SUMMARY_COMPANIES] },
  // Silme etkisi (denetim+etkileşim+parasal sayaçlar) + yayın guard'ı.
  // `companies` YOK: liste satırı sayfa penceresinden gelir.
  {
    pattern: "/yonetim/firmalar",
    tables: [
      "sales",
      "payments",
      "memberships",
      "commissions",
      "team_commissions",
      "audit_log",
      ...ENGAGE,
    ],
  },
  { pattern: "/yonetim/icerik", tables: [...FULL_COMPANIES] }, // içerik motoru açıklama/saat/hizmet okur
  { pattern: "/yonetim/kategoriler", tables: [...SUMMARY_COMPANIES] }, // kategori başına firma sayısı
  { pattern: "/yonetim/sehirler", tables: [...SUMMARY_COMPANIES] }, // ilçe başına firma sayısı
  { pattern: "/yonetim/ice-aktar", tables: [...FULL_COMPANIES] }, // duplicate denetimi adres/telefon okur
  { pattern: "/yonetim/toplu-tarama", tables: ["sales", "payments", ...FULL_COMPANIES] }, // tarama + yayın guard'ı
  { pattern: "/yonetim/temsilciler", tables: ["teams", "referrals", "sales", ...SUMMARY_COMPANIES] },
  {
    pattern: "/yonetim/ekipler",
    tables: [...TEAM, "sales", "commissions", "commission_payouts", "team_commissions", "team_commission_payouts"],
  },
  { pattern: "/yonetim/ekipler/:teamId", tables: ["teams", "sales"] },
  { pattern: "/yonetim/basvurular", tables: ["rep_applications", "teams"] },
  {
    pattern: "/yonetim/adaylar",
    tables: ["lead_visits", "sales", "memberships", ...SUMMARY_COMPANIES],
  },
  {
    pattern: "/yonetim/satislar",
    tables: ["sales", "payments", "memberships", "teams", "team_commissions", ...SUMMARY_COMPANIES],
  },
  { pattern: "/yonetim/odemeler", tables: ["payments", "sales", "audit_log", ...SUMMARY_COMPANIES] },
  { pattern: "/yonetim/uyelikler", tables: ["memberships", "sales", ...SUMMARY_COMPANIES] },
  {
    pattern: "/yonetim/komisyonlar",
    tables: ["commissions", "commission_payouts", "team_commissions", "team_commission_payouts"],
  },
  { pattern: "/yonetim/referanslar", tables: ["referrals"] },
  {
    pattern: "/yonetim/raporlar",
    tables: ["sales", "payments", "commissions", "commission_payouts", ...SUMMARY_COMPANIES],
  },
  // Etkileşim sayfası özeti ve firma bazlı listeyi sunucu RPC'sinden
  // (0034) sayfalı okur; tam sayaç tablosu rota kapısında BEKLENMEZ.
  { pattern: "/yonetim/etkilesimler", tables: [] },
  // Ayarlar sayfası sayaç/bildirim/firma özetlerini rota kapısında BEKLEMEZ:
  // diğer ayarlar hemen açılır; sayaç bölümü görünüme girince kendi sunucu
  // taraflı sayfalı sorgularıyla (50/100 firma) ayrı chunk'ta yüklenir.
  { pattern: "/yonetim/ayarlar", tables: [] },
  { pattern: "/yonetim/denetim", tables: ["audit_log"] },
  // personel-ekle → çekirdek yeter

  /* ===== Temsilci paneli ===== */
  {
    pattern: "/temsilci",
    tables: ["sales", "payments", "commissions", "commission_payouts", "teams", ...SUMMARY_COMPANIES],
  },
  { pattern: "/temsilci/satislarim", tables: [...PIPELINE, "teams", ...SUMMARY_COMPANIES] },
  { pattern: "/temsilci/ekipler", tables: [...TEAM] },
  // Dijital Görünürlük yalnız sunucu özet RPC'sini okur (genel toplamlar).
  { pattern: "/temsilci/dijital-gorunurluk", tables: [] },
  // duplicate.ts yerel firma taraması
  { pattern: "/temsilci/yeni", tables: [...FULL_COMPANIES] },
  { pattern: "/temsilci/taslak/:id", tables: [...FULL_COMPANIES] },
  // taslaklar / taslak/:id/odeme → çekirdek yeter
];

/** Rota için ek tablolar; eşleşmeyen rota → [] (çekirdek zaten yüklü). */
export function routeTables(pathname: string): readonly string[] {
  const segs = pathname.split("/").filter(Boolean);
  for (const rule of [...RULES, ...CORE_ONLY_RULES]) {
    const pat = rule.pattern.split("/").filter(Boolean);
    if (pat.length !== segs.length) continue;
    if (pat.every((s, i) => s.startsWith(":") || s === segs[i])) {
      const panelPath = segs[0] === "yonetim" || segs[0] === "temsilci";
      return panelPath ? [...new Set([...PANEL_CORE_TABLES, ...rule.tables])] : rule.tables;
    }
  }
  return [];
}
