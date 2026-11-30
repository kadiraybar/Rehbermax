import { getBrand, resolveBrandId, type Brand, type BrandId } from "./brand";

/*
 * Yerel geliştirmede markayı elle seçmek için: VITE_BRAND=rehbermax.
 * Yalnız geliştirme derlemesinde okunur — canlıda markayı sadece host belirler,
 * böylece yanlış bir ortam değişkeni yayındaki kimliği değiştiremez.
 */
const devOverride: string | null =
  import.meta.env.DEV && typeof import.meta.env.VITE_BRAND === "string"
    ? import.meta.env.VITE_BRAND
    : null;

/*
 * Host ve derleme sabitlerine bağlı olduğu için oturum boyunca değişmez;
 * modül yüklenirken bir kez çözülür (her render'da yeniden hesaplanmaz).
 */
const activeBrandId: BrandId = resolveBrandId({
  hostname: typeof location !== "undefined" ? location.hostname : "",
  override: devOverride,
});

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
