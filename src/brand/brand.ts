/*
 * Marka çekirdeği — görünen marka kimliğinin TEK kaynağı.
 *
 * Aynı uygulama iki alan adından yayınlanır (rehberix.net, rehbermax.net).
 * Veri, Supabase, iş kuralları, admin ve temsilci panelleri markadan
 * bağımsızdır; burada yalnızca "ziyaretçi hangi markayı görüyor" sorusu
 * yanıtlanır. Yeni bir marka eklemek için BRANDS + HOST_BRANDS yeterlidir.
 */

export type BrandId = "rehberix" | "rehbermax";

export type Brand = {
  id: BrandId;
  /** Header/footer ve sayfa başlıklarında görünen ad. */
  name: string;
  /** Markanın kendi ana sayfa yolu (şimdilik her ikisi de kök). */
  homePath: string;
  /** Markanın yayın alan adı — kullanıcıya gösterilen örnek adreslerde. */
  domain: string;
  /** Ana sayfa sekme/OG başlığı ve açıklaması (prerender dahil tek kaynak). */
  homeTitle: string;
  homeDescription: string;
  /**
   * Paylaşım (OpenGraph) görseli. WhatsApp/X önizlemeleri JavaScript
   * çalıştırmadığı için etiketler build sırasında statik HTML'e yazılır.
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
   * Ortak navigasyonun markaya özel yüzü. Yapı ve yerleşim iki markada aynı
   * kalır; yalnızca renkler ve logo işareti buradan değişir.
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
    /** Logo işareti: iki marka aynı harf yerine kendi simgesini taşır. */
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
      favicon?: string;
      aspect: number;
    };
  };
};

/** Bilinmeyen host'ların düştüğü marka — mevcut canlı site. */
export const DEFAULT_BRAND_ID: BrandId = "rehberix";

/**
 * Kanonik yayın adresi — SEO üretiminin (prerender canonical, sitemap,
 * robots.txt Sitemap satırı, og:url, JSON-LD) TEK kaynağı.
 *
 * Host bazlı marka çözümünden bağımsızdır: eski hostlar bu adrese 301 ile
 * taşınır (netlify.toml), bu yüzden hangi host'ta üretilirse üretilsin
 * build çıktısı bu adresi canonical verir. Domain değişirse yalnız bu sabit
 * güncellenir; robots.txt elle düzenlenmez (build'de üretilir).
 */
export const CANONICAL_SITE_URL = "https://rehbermax.net";

const BRANDS: Record<BrandId, Brand> = {
  rehberix: {
    id: "rehberix",
    name: "Rehberix",
    homePath: "/",
    domain: "rehberix.net",
    homeTitle: "Rehberix — Türkiye'nin Yerel Firma Rehberi",
    homeDescription:
      "Türkiye genelindeki firmaları Rehberix’te şehir, ilçe ve kategoriye göre bulun. Telefon, adres, çalışma saatleri ve yol tarifi bilgileriyle işletmelere ulaşın.",
    theme: {
      accent: "#2563eb",
      surface: "rgba(255, 255, 255, 0.74)",
      border: "rgba(13, 27, 46, 0.07)",
      gloss: "rgba(255, 255, 255, 0.55)",
      ink: "#0d1b2e",
      inkSoft: "#5a6678",
      hoverBg: "rgba(13, 27, 46, 0.05)",
      activeBg: "#eaf1fe",
      sheet: "rgba(255, 255, 255, 0.94)",
      sheetBorder: "rgba(13, 27, 46, 0.07)",
      ctaBg: "#0d1b2e",
      ctaHoverBg: "#14283f",
      ctaInk: "#ffffff",
      markFrom: "#3b82f6",
      markTo: "#1d4ed8",
      glyph: "pin",
      logo: {
        lockup: "/brand/rehberix-logo.webp",
        mark: "/brand/rehberix-mark.png",
        favicon: "/favicon-rehberix.png",
        aspect: 4.902,
      },
    },
  },
  rehbermax: {
    id: "rehbermax",
    name: "Rehbermax",
    homePath: "/",
    domain: "rehbermax.net",
    homeTitle: "Rehbermax — Yakınındaki firmayı tek dokunuşta bul",
    homeDescription:
      "Türkiye genelindeki firmaları Rehbermax’te şehir, ilçe ve kategoriye göre bulun. Telefon, adres, çalışma saatleri ve yol tarifi bilgileriyle işletmelere ulaşın.",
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
        favicon: "/favicon-rehbermax-v3.png",
        aspect: 5.862,
      },
    },
  },
};

/*
 * Alan adı → marka. Yalnız listelenen host'lar Rehbermax olur; rehberix.net,
 * localhost, netlify preview ve özel alan adlarının tamamı varsayılana düşer.
 * Liste dışı bir host'un yanlışlıkla Rehbermax'e kayması bu kurala bağlıdır.
 */
const HOST_BRANDS: Record<string, BrandId> = {
  "rehbermax.net": "rehbermax",
  "www.rehbermax.net": "rehbermax",
};

export function isBrandId(value: unknown): value is BrandId {
  return value === "rehberix" || value === "rehbermax";
}

/** Host'u normalize eder: boşluk/küçük harf, son nokta ve port atılır. */
export function normalizeHost(hostname: string | null | undefined): string {
  if (!hostname) return "";
  return hostname.trim().toLowerCase().replace(/\.$/, "").replace(/:\d+$/, "");
}

/** Host'tan marka kimliği; tanınmayan her host varsayılan markaya düşer. */
export function brandIdFromHost(hostname: string | null | undefined): BrandId {
  return HOST_BRANDS[normalizeHost(hostname)] ?? DEFAULT_BRAND_ID;
}

/**
 * Marka çözümü: geçerli bir `override` (yalnız yerel geliştirmede kullanılır)
 * varsa o kazanır, yoksa host belirler. Geçersiz override sessizce yok sayılır.
 */
export function resolveBrandId(
  input: { hostname?: string | null; override?: string | null } = {},
): BrandId {
  const override = typeof input.override === "string" ? input.override.trim().toLowerCase() : "";
  if (isBrandId(override)) return override;
  return brandIdFromHost(input.hostname);
}

export function getBrand(id: BrandId): Brand {
  return BRANDS[id];
}

/**
 * Build tarafı (sitemap/prerender) için marka: site adresinin host'u belirler.
 * URL yoksa/geçersizse varsayılan marka döner — böylece mevcut RehberiX
 * çıktısı birebir korunur.
 */
export function brandFromSiteUrl(siteUrl: string): Brand {
  try {
    return getBrand(brandIdFromHost(new URL(siteUrl).hostname));
  } catch {
    return getBrand(DEFAULT_BRAND_ID);
  }
}
