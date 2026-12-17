import { DEFAULT_BRAND_ID, getBrand, type Brand, type BrandId } from "./brand";

/*
 * Tek marka: Rehbermax. Marka; alan adı, önizleme adresi veya ortam
 * değişkeni ile değişmez. Oturum boyunca sabittir.
 */
const activeBrandId: BrandId = DEFAULT_BRAND_ID;

/** React dışından (ör. yardımcı fonksiyonlar) okumak için. */
export function getActiveBrand(): Brand {
  return getBrand(activeBrandId);
}

export function getActiveBrandId(): BrandId {
  return activeBrandId;
}

/** Bileşenlerde görünen marka kimliği. */
export function useBrand(): Brand {
  return getActiveBrand();
}
