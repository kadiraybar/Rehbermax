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
};

/** Bilinmeyen host'ların düştüğü marka — mevcut canlı site. */
export const DEFAULT_BRAND_ID: BrandId = "rehberix";

const BRANDS: Record<BrandId, Brand> = {
  rehberix: { id: "rehberix", name: "RehberiX", homePath: "/" },
  rehbermax: { id: "rehbermax", name: "Rehbermax", homePath: "/" },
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
