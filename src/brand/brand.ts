/*
 * Marka çekirdeği — görünen marka kimliğinin TEK kaynağı.
 *
 * Projede tek marka vardır: Rehbermax. Tek domain rehbermax.net'dir.
 * Veri, Supabase, iş kuralları, admin ve temsilci panelleri bu sabit
 * kimlikten beslenir. Alan adı, önizleme adresi veya ortam değişkeni
 * markayı değiştirmez.
 */

export type BrandId = "rehbermax";

export type Brand = {
  id: BrandId;
  /** Header/footer ve sayfa başlıklarında görünen ad. */
  name: string;
  /** Markanın ana sayfa yolu. */
  homePath: string;
  /** Markanın yayın alan adı — kullanıcıya gösterilen örnek adreslerde. */
  domain: string;
  /** Ana sayfa sekme/OG başlığı ve açıklaması (prerender dahil tek kaynak). */
  homeTitle: string;
  homeDescription: string;
  /**
   * Organization JSON-LD açıklaması — markanın gerçek hizmetini anlatan tek
   * cümle. Uydurma kuruluş bilgisi, sayı veya tarih yazılmaz.
   */
  orgDescription: string;
  /**
   * Paylaşım (OpenGraph) görseli. WhatsApp/X önizlemeleri JavaScript
   * çalıştırmaz; bu etiketler build sırasında statik HTML'e yazılır.
   * `path` public/ altından servis edilir; URL mutlak HTTPS'e çevrilir.
   */
  ogImage?: {
    path: string;
    width: number;
    height: number;
    alt: string;
    type?: string;
  };
  /**
   * Ortak navigasyonun markaya özel yüzü.
   */
  theme: {
    /** Aktif menü noktası ve odak halkası. */
    accent: string;
    /** Kapsülün buzlu cam zemini ve ince kenarlığı. */
    surface: string;
    border: string;
    /** Camın üst ışık çizgisi (aydınlık ve koyu temada farklı). */
    gloss: string;
    /** Kapsül içi metin tonları. */
    ink: string;
    inkSoft: string;
    /** Menü hover ve aktif zeminleri. */
    hoverBg: string;
    activeBg: string;
    /** Mobil açılır panel. */
    sheet: string;
    sheetBorder: string;
    /** Firma Ekle aksiyonu. */
    ctaBg: string;
    ctaHoverBg: string;
    ctaInk: string;
    /** Logo işaretinin gradyanı. */
    markFrom: string;
    markTo: string;
    /** Logo işareti. */
    glyph: "pin" | "compass";
    /**
     * Hazır logo dosyaları (public/). Tanımlıysa ortak bileşenler simge +
     * metin yerine görseli çizer; tanımsızsa marka adı ve glyph kullanılır.
     * `lockup` header ve alt bilgi, `mark` giriş ekranı ve küçük alanlar
     * içindir. `aspect`, kilidin genişlik/yükseklik oranıdır: görsel
     * yüklenmeden önce yer ayırmak için kullanılır.
     */
    logo?: {
      lockup: string;
      mark: string;
      /**
       * Koyu yüzeyler için ters sürümler: koyu temada kelime markası açık
       * renge döner (işaretin limonu aynı kalır). Tanımsızsa `lockup` /
       * `mark` kullanılır.
       */
      lockupDark?: string;
      markDark?: string;
      /**
       * Sekme ve Search simgeleri. `png` 128 px sekme simgesi, `png192`
       * Google'ın istediği büyük kare sürüm, `ico` tarayıcıların doğrudan
       * `/favicon.ico` isteği içindir.
       */
      favicons?: {
        png: string;
        png192: string;
        ico: string;
      };
      aspect: number;
    };
  };
};

/** Tek marka kimliği — tüm ortamlarda ve adreslerde sabittir. */
export const DEFAULT_BRAND_ID: BrandId = "rehbermax";

/**
 * Kanonik yayın adresi — SEO üretiminin (prerender canonical, sitemap,
 * robots.txt Sitemap satırı, og:url, JSON-LD) TEK kaynağı.
 *
 * Eski hostlar bu adrese 301 ile taşınır (netlify.toml); hangi host'ta
 * üretilirse üretilsin build çıktısı bu adresi canonical verir.
 */
export const CANONICAL_SITE_URL = "https://rehbermax.net";

const REHBERMAX_BRAND: Brand = {
  id: "rehbermax",
  name: "Rehbermax",
  homePath: "/",
  domain: "rehbermax.net",
  homeTitle: "Rehbermax | Türkiye'nin Dijital Firma Rehberi",
  homeDescription:
    "Şehir, ilçe ve kategori seçerek Türkiye'nin her yerindeki işletmeleri bulun. Rehbermax her firma için telefon, adres, çalışma saatleri ve yol tarifini tek sayfada toplar; aracıya gerek kalmadan doğrudan iletişim kurarsınız.",
  orgDescription:
    "Rehbermax, Türkiye genelindeki firma, işletme, kategori ve yerel hizmetleri tek bir çevrim içi rehberde toplayan bağımsız bir platformdur.",
  // Bütün firma sayfaları aynı marka görselini paylaşır (Faz C).
  ogImage: {
    path: "/og/rehbermax-og-v2.jpg",
    width: 1200,
    height: 630,
    alt: "Rehbermax — yerel firmaları keşfet, telefon ve yol tarifiyle ulaş",
    type: "image/jpeg",
  },
  theme: {
    // Koyu cam kapsül: siyah tuvalin üstünde kesintisiz durur, aksan mavi kalır.
    accent: "#60a5fa",
    surface: "rgba(12, 12, 18, 0.72)",
    border: "rgba(255, 255, 255, 0.14)",
    gloss: "rgba(255, 255, 255, 0.1)",
    ink: "#ffffff",
    inkSoft: "rgba(255, 255, 255, 0.68)",
    hoverBg: "rgba(255, 255, 255, 0.08)",
    activeBg: "rgba(59, 130, 246, 0.22)",
    sheet: "rgba(12, 12, 18, 0.95)",
    sheetBorder: "rgba(255, 255, 255, 0.14)",
    ctaBg: "#2563eb",
    ctaHoverBg: "#3b82f6",
    ctaInk: "#ffffff",
    markFrom: "#60a5fa",
    markTo: "#1d4ed8",
    glyph: "compass",
    // Lacivert kelime markası + sayfa limonu işaret; şeffaf zeminli dosyalar.
    // Koyu yüzeyde kelime markası açık tona döner (bkz. -lockup-v3-dark).
    logo: {
      lockup: "/brand/rehbermax-lockup-v3-light.webp",
      lockupDark: "/brand/rehbermax-lockup-v3-dark.webp",
      mark: "/brand/rehbermax-mark-v3-light.png",
      markDark: "/brand/rehbermax-mark-v3-dark.png",
      favicons: {
        png: "/favicon-rehbermax-v3.png",
        png192: "/favicon-rehbermax-v3-192.png",
        ico: "/favicon.ico",
      },
      aspect: 5.862,
    },
  },
};

export function isBrandId(value: unknown): value is BrandId {
  return value === "rehbermax";
}

/** Host'u normalize eder (boşluk/küçük harf, son nokta ve port atılır). */
export function normalizeHost(hostname: string | null | undefined): string {
  if (!hostname) return "";
  return hostname.trim().toLowerCase().replace(/\.$/, "").replace(/:\d+$/, "");
}

/** Tek marka: hangi host olursa olsun sonuç Rehbermax'tır. */
export function brandIdFromHost(_hostname?: string | null): BrandId {
  return DEFAULT_BRAND_ID;
}

/** Tek marka: override veya host kimliği değiştirmez. */
export function resolveBrandId(
  _input: { hostname?: string | null; override?: string | null } = {},
): BrandId {
  return DEFAULT_BRAND_ID;
}

export function getBrand(_id?: BrandId): Brand {
  return REHBERMAX_BRAND;
}

/** Build tarafı (sitemap/prerender) için marka: her zaman Rehbermax. */
export function brandFromSiteUrl(_siteUrl: string): Brand {
  return REHBERMAX_BRAND;
}
