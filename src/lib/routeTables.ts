import { PANEL_CORE_TABLES } from "./dataSource";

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
  { pattern: "/yonetim/icerik", tables: [] },
  { pattern: "/yonetim/kategoriler", tables: [] },
  { pattern: "/yonetim/sehirler", tables: [] },
  { pattern: "/yonetim/ice-aktar", tables: [] },
  { pattern: "/yonetim/personel-ekle", tables: [] },
  { pattern: "/temsilci/yeni", tables: [] },
  { pattern: "/temsilci/taslaklar", tables: [] },
  { pattern: "/temsilci/taslak/:id", tables: [] },
  { pattern: "/temsilci/taslak/:id/odeme", tables: [] },
];

/** Tam yol deseni (`:x` her segmenti karşılar) → o rotada eklenen tablolar. */
const RULES: ReadonlyArray<{ pattern: string; tables: readonly string[] }> = [
  /* ===== Yönetim paneli ===== */
  // Dashboard: satış zinciri + ekip + dijital görünürlük sayaçları
  { pattern: "/yonetim", tables: [...PIPELINE, "teams", ...ENGAGE] },
  // Yayın guard'ı (satış+ödeme), dönüşüm (satış/üyelik/komisyon), ödeme onayı
  { pattern: "/yonetim/firma-akisi", tables: [...PIPELINE] },
  // Silme etkisi (denetim+etkileşim+parasal sayaçlar) + yayın guard'ı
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
  { pattern: "/yonetim/toplu-tarama", tables: ["sales", "payments"] }, // yayın guard'ı
  { pattern: "/yonetim/temsilciler", tables: ["teams", "referrals", "sales"] },
  {
    pattern: "/yonetim/ekipler",
    tables: [...TEAM, "sales", "commissions", "commission_payouts", "team_commissions", "team_commission_payouts"],
  },
  { pattern: "/yonetim/ekipler/:teamId", tables: ["teams", "sales"] },
  { pattern: "/yonetim/basvurular", tables: ["rep_applications", "teams"] },
  { pattern: "/yonetim/adaylar", tables: ["lead_visits", "sales", "memberships"] },
  {
    pattern: "/yonetim/satislar",
    tables: ["sales", "payments", "memberships", "teams", "team_commissions"],
  },
  { pattern: "/yonetim/odemeler", tables: ["payments", "sales", "audit_log"] },
  { pattern: "/yonetim/uyelikler", tables: ["memberships", "sales"] },
  {
    pattern: "/yonetim/komisyonlar",
    tables: ["commissions", "commission_payouts", "team_commissions", "team_commission_payouts"],
  },
  { pattern: "/yonetim/referanslar", tables: ["referrals"] },
  {
    pattern: "/yonetim/raporlar",
    tables: ["sales", "payments", "commissions", "commission_payouts"],
  },
  { pattern: "/yonetim/etkilesimler", tables: [...ENGAGE] },
  { pattern: "/yonetim/ayarlar", tables: [...ENGAGE] },
  { pattern: "/yonetim/denetim", tables: ["audit_log"] },
  // icerik / kategoriler / sehirler / ice-aktar / personel-ekle → çekirdek yeter

  /* ===== Temsilci paneli ===== */
  { pattern: "/temsilci", tables: ["sales", "payments", "commissions", "commission_payouts", "teams"] },
  { pattern: "/temsilci/satislarim", tables: [...PIPELINE, "teams"] },
  { pattern: "/temsilci/ekipler", tables: [...TEAM] },
  // yeni / taslaklar / taslak/:id / taslak/:id/odeme → çekirdek yeter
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
