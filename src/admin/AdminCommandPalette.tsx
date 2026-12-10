import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowRight, Search } from "lucide-react";

export interface PaletteItem {
  to: string;
  label: string;
  section: string;
}

/**
 * Panel içi komut paleti (⌘K / Ctrl+K).
 *
 * Yalnızca mevcut rotalara bağlantı verir; yeni bir sayfa veya veri yolu
 * açmaz. Menüde grup altında kalan sayfalar da buradan tek aramayla
 * erişilebilir kalır.
 */
export function AdminCommandPalette({
  open,
  items,
  onClose,
}: {
  open: boolean;
  items: readonly PaletteItem[];
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);

  const results = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("tr-TR");
    if (!needle) return items;
    return items.filter((item) =>
      `${item.label} ${item.section}`.toLocaleLowerCase("tr-TR").includes(needle),
    );
  }, [items, query]);

  // Açılışta sorgu sıfırlanır, arama alanı odaklanır ve kapanışta odak
  // paleti açan öğeye geri döner.
  useEffect(() => {
    if (!open) return;
    restoreFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setQuery("");
    setActive(0);
    const timer = window.setTimeout(() => inputRef.current?.focus(), 20);
    return () => {
      window.clearTimeout(timer);
      const target = restoreFocusRef.current;
      if (target?.isConnected) target.focus();
    };
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  // Palet açıkken sayfa kaymaz.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowDown") {
        event.preventDefault();
        setActive((current) => Math.min(current + 1, results.length - 1));
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setActive((current) => Math.max(current - 1, 0));
      } else if (event.key === "Enter") {
        const target = results[active];
        if (!target) return;
        event.preventDefault();
        onClose();
        navigate(target.to);
      } else if (event.key === "Tab") {
        // Odak tuzağı: Tab/Shift+Tab yalnız palet içindeki öğeler arasında döner.
        const panel = panelRef.current;
        if (!panel) return;
        const focusables = [
          ...panel.querySelectorAll<HTMLElement>(
            'input, button:not([disabled]), [tabindex]:not([tabindex="-1"])',
          ),
        ].filter((element) => element.getClientRects().length > 0);
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const current = document.activeElement;
        const inside = current instanceof HTMLElement && panel.contains(current);
        if (event.shiftKey && (!inside || current === first)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (!inside || current === last)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, results, active, onClose, navigate]);

  if (!open) return null;

  const go = (to: string) => {
    onClose();
    navigate(to);
  };

  return (
    <div
      className="adm-cmdk"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className="adm-cmdk__panel"
        role="dialog"
        aria-modal="true"
        aria-label="Panelde ara"
      >
        <div className="adm-cmdk__search">
          <Search size={17} strokeWidth={2} aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Sayfa, araç veya işlem ara…"
            aria-label="Panelde ara"
            autoComplete="off"
          />
          <kbd>Esc</kbd>
        </div>

        <div className="adm-cmdk__list" role="listbox" aria-label="Sayfalar">
          {results.length === 0 ? (
            <p className="adm-cmdk__empty">“{query}” için bir sayfa bulunamadı.</p>
          ) : (
            results.map((item, index) => (
              <button
                key={item.to}
                type="button"
                role="option"
                aria-selected={index === active}
                className={`adm-cmdk__item${index === active ? " is-active" : ""}`}
                onMouseEnter={() => setActive(index)}
                onClick={() => go(item.to)}
              >
                <span className="adm-cmdk__label">{item.label}</span>
                <span className="adm-cmdk__section">{item.section}</span>
                <ArrowRight size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            ))
          )}
        </div>

        <div className="adm-cmdk__foot">
          <span>
            <kbd>↑</kbd>
            <kbd>↓</kbd> gez
          </span>
          <span>
            <kbd>↵</kbd> aç
          </span>
          <span>
            <kbd>Esc</kbd> kapat
          </span>
        </div>
      </div>
    </div>
  );
}
