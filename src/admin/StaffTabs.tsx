import { NavLink } from "react-router-dom";

/**
 * Personel alanının iki alt görünümü. Mevcut rotalar korunur:
 * /yonetim/temsilciler ve /yonetim/ekipler (+ ekip detayı).
 */
export function StaffTabs() {
  return (
    <nav className="staff-tabs" aria-label="Personel görünümleri">
      <NavLink
        to="/yonetim/temsilciler"
        className={({ isActive }) => `staff-tabs__link${isActive ? " is-active" : ""}`}
      >
        Temsilciler
      </NavLink>
      <NavLink
        to="/yonetim/ekipler"
        className={({ isActive }) => `staff-tabs__link${isActive ? " is-active" : ""}`}
      >
        Ekipler
      </NavLink>
    </nav>
  );
}
