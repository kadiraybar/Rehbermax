import { Moon, Sun } from "lucide-react";
import { useTheme } from "../brand/useTheme";

/*
 * Açık/koyu tema düğmesi — üst menüde her genişlikte görünür.
 *
 * Tek düğme, iki ikon: aktif olan görünür, diğeri soluklaşır. Etiket
 * ekran okuyucuya "neye geçileceğini" söyler; aria-pressed durumu
 * ikonlarla aynı bilgiyi taşır (görsel kullanıcı için başlık ipucu).
 */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const { theme, toggle } = useTheme();
  const isDark = theme === "dark";

  return (
    <button
      type="button"
      className={`theme-toggle ${className}`.trim()}
      onClick={toggle}
      aria-label={isDark ? "Aydınlık temaya geç" : "Koyu temaya geç"}
      aria-pressed={isDark}
      title={isDark ? "Aydınlık tema" : "Koyu tema"}
    >
      <span className="theme-toggle__icons" aria-hidden="true">
        <Sun size={17} strokeWidth={2} className={`theme-toggle__icon${isDark ? "" : " is-active"}`} />
        <Moon size={16} strokeWidth={2} className={`theme-toggle__icon${isDark ? " is-active" : ""}`} />
      </span>
    </button>
  );
}
