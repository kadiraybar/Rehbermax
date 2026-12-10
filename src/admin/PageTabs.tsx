import { useEffect, useRef } from "react";
import { NavLink, useLocation } from "react-router-dom";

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
  const navRef = useRef<HTMLElement>(null);
  const { pathname } = useLocation();

  // Dar ekranda sekme şeridi yatay kaydığı için aktif sekme görünür alana
  // getirilir; "Personel Ekle" gibi son sekmeler ekran dışında başlamaz.
  useEffect(() => {
    navRef.current
      ?.querySelector<HTMLElement>(".staff-tabs__link.is-active")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pathname]);

  return (
    <nav ref={navRef} className="staff-tabs" aria-label={label}>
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
