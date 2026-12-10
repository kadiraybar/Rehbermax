import type { Settings } from "./types";

export type PackageKey = "normal" | "featured" | "web";

export interface MembershipPackage {
  key: PackageKey;
  label: string;
  amount: number;
  /** Fiyatlar sayfasında ve paket kartlarında listelenen özellikler. */
  features: string[];
}

/** Paket adları — tek kaynak (Fiyatlar, İletişim ve panel rozeti bundan okur). */
export const PACKAGE_LABELS: Record<PackageKey, string> = {
  normal: "Normal Paket",
  featured: "Öne Çıkan Paket",
  web: "Web Sitesi Paketi",
};

/**
 * Üç paket de ayar fiyatına bağlıdır; temsilci fiyat giremez/değiştiremez.
 * Fiyatlar tek kaynaktan gelir: app_settings → Settings → bu liste.
 */
export function membershipPackages(settings: Settings): MembershipPackage[] {
  return [
    {
      key: "normal",
      label: PACKAGE_LABELS.normal,
      amount: settings.membershipPrice,
      features: [
        "Rehberde kalıcı firma kaydı",
        "Firma profil sayfası: adres, telefon ve çalışma saatleri",
        "Telefon, WhatsApp ve yol tarifi butonlarıyla tek dokunuşta ulaşım",
        "Kategori ve ilçe listelerinde yer alma",
      ],
    },
    {
      key: "featured",
      label: PACKAGE_LABELS.featured,
      amount: settings.featuredPrice,
      features: [
        "Normal Paket'in tüm özellikleri",
        "Ana sayfadaki Öne Çıkanlar bölümünde gösterim",
        "Firma kartında öne çıkan vurgusu",
        "12 ay boyunca ek görünürlük",
      ],
    },
    {
      key: "web",
      label: PACKAGE_LABELS.web,
      amount: settings.webPrice,
      features: [
        "Öne Çıkan Paket'in tüm özellikleri",
        "İşletmenize özel bireysel web sitesi",
        "Kendi dijital web vitrininiz",
        "Rehberden bağımsız web sitesi sunumu",
      ],
    },
  ];
}

export function packageAmount(settings: Settings, key: PackageKey): number {
  const hit = membershipPackages(settings).find((p) => p.key === key);
  if (!hit) throw new Error("Geçersiz paket seçimi.");
  return hit.amount;
}

export function isValidPackageAmount(amount: number, settings: Settings): boolean {
  return membershipPackages(settings).some((p) => p.amount === amount);
}
