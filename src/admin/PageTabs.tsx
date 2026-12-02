import { NavLink } from "react-router-dom";

export interface PageTab {
  to: string;
  label: string;
}

/**
 * Sayfa alt görünümleri. Mevcut rotalar değişmez; yalnız aynı üst başlık
 * altında sekmeli erişim sağlanır (Temsilciler/Ekipler, Adaylar/Firmalar/
 * Firma Akışı).
 */
export function PageTabs({ label, items }: { label: string; items: readonly PageTab[] }) {
  return (
    <nav className="staff-tabs" aria-label={label}>
      {items.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          className={({ isActive }) => `staff-tabs__link${isActive ? " is-active" : ""}`}
        >
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}

export const STAFF_TABS: readonly PageTab[] = [
  { to: "/yonetim/temsilciler", label: "Temsilciler" },
  { to: "/yonetim/ekipler", label: "Ekipler" },
  { to: "/yonetim/basvurular", label: "Başvurular" },
  { to: "/yonetim/personel-ekle", label: "Personel Ekle" },
];

export const FIRM_TABS: readonly PageTab[] = [
  { to: "/yonetim/adaylar", label: "Adaylar" },
  { to: "/yonetim/firmalar", label: "Firmalar" },
  { to: "/yonetim/firma-akisi", label: "Firma Akışı" },
  { to: "/yonetim/icerik", label: "İçerik Stüdyosu" },
];

export function StaffTabs() {
  return <PageTabs label="Personel görünümleri" items={STAFF_TABS} />;
}

export function FirmTabs() {
  return <PageTabs label="Firma görünümleri" items={FIRM_TABS} />;
}
