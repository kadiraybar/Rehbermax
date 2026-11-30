import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { getActiveBrand, getActiveBrandId } from "./brand/useBrand";
import "./brand/theme-rehbermax.css";

/*
 * Marka, html'e bir kez yazılır (host bir kez çözülür). Koyu tema bundan
 * ayrıca data-surface="dark" ister; o bayrağı yalnız halka açık SiteLayout
 * kurar. Böylece /giris, /yonetim ve /temsilci açık temada kalır.
 */
document.documentElement.dataset.brand = getActiveBrandId();

/* Markanın kendi favicon'u varsa sekme simgesi de onu kullanır. */
const brandFavicon = getActiveBrand().theme.logo?.favicon;
if (brandFavicon) {
  const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (icon) {
    icon.type = "image/png";
    icon.href = brandFavicon;
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
