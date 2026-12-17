import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { getActiveBrand, getActiveBrandId } from "./brand/useBrand";
import "./brand/theme-rehbermax.css";

/*
 * Marka sabittir (Rehbermax) ve html'e bir kez yazılır. Koyu tema bundan
 * ayrıca data-surface="dark" ister; o bayrağı yalnız halka açık SiteLayout
 * kurar. Böylece /giris, /yonetim ve /temsilci açık temada kalır.
 */
document.documentElement.dataset.brand = getActiveBrandId();

/*
 * Rehbermax favicon'ları sekme ve Search simgelerinde kullanılır.
 * `index.html` varsayılan olarak Rehbermax dosyalarını yazar; burada
 * `data-favicon` etiketine göre her bağlantı Rehbermax dosyasına çevrilir.
 */
const brandFavicons = getActiveBrand().theme.logo?.favicons;
if (brandFavicons) {
  const targets: Record<string, { href: string; type: string }> = {
    png: { href: brandFavicons.png, type: "image/png" },
    png192: { href: brandFavicons.png192, type: "image/png" },
    ico: { href: brandFavicons.ico, type: "image/x-icon" },
  };
  document.querySelectorAll<HTMLLinkElement>('link[rel="icon"][data-favicon]').forEach((link) => {
    const target = targets[link.dataset.favicon ?? ""];
    if (!target) return;
    link.type = target.type;
    link.href = target.href;
  });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
