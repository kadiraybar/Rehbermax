import { useCallback, useSyncExternalStore } from "react";

/*
 * Açık/koyu tema — tek modül düzeyinde kaynak.
 *
 * Tema iki yerde okunur: SiteLayout (html[data-surface] bayrağı) ve
 * ThemeToggle. Ayrı useState kopyaları olsaydı biri değişince diğeri
 * bayat kalırdı; bu yüzden küçük bir store + useSyncExternalStore
 * kullanılır. Kalıcı seçim localStorage'da tutulur ("rehbermax-theme");
 * seçim yoksa site standart olarak açık temayla açılır.
 *
 * İlk boyamadan önce index.html'deki satır içi betik data-theme'yi yazar,
 * böylece açık temadan koyuya parlama (FOUC) olmaz.
 */

export type ThemeMode = "light" | "dark";

const STORAGE_KEY = "rehbermax-theme";

function isThemeMode(value: unknown): value is ThemeMode {
  return value === "light" || value === "dark";
}

function readStoredTheme(): ThemeMode | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return isThemeMode(value) ? value : null;
  } catch {
    return null;
  }
}

function resolveInitialTheme(): ThemeMode {
  if (typeof document !== "undefined") {
    const attr = document.documentElement.getAttribute("data-theme");
    if (isThemeMode(attr)) return attr;
  }
  return readStoredTheme() ?? "light";
}

let currentTheme: ThemeMode = resolveInitialTheme();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function applyToDocument(theme: ThemeMode): void {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.theme = theme;
  }
}

/** Tema değişimi — DOM'a yazılır, seçim kalıcılaştırılır. */
export function setTheme(theme: ThemeMode): void {
  if (theme === currentTheme) return;
  currentTheme = theme;
  applyToDocument(theme);
  try {
    window.localStorage.setItem(STORAGE_KEY, theme);
  } catch {
    /* Gizli sekme / kapalı depolama: yalnız bu oturum için geçerli. */
  }
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot(): ThemeMode {
  return currentTheme;
}

/** Sunucu (prerender) anlık görüntüsü: açık tema. */
function getServerSnapshot(): ThemeMode {
  return "light";
}

export function useTheme() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const toggle = useCallback(() => {
    setTheme(currentTheme === "dark" ? "light" : "dark");
  }, []);

  return { theme, setTheme, toggle };
}
