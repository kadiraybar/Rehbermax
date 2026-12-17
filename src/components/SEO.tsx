import { useLayoutEffect } from "react";
import type { ReactNode } from "react";
import { locationOriginSafe, serializeJsonLd, type OgImage } from "../lib/seo";
import { brandOgImage } from "../lib/seoBuild";
import { getActiveBrand } from "../brand/useBrand";

/*
 * SEO bileşeni: başlık, açıklama, canonical, OpenGraph, Twitter Card ve
 * JSON-LD yönetimi. Tüm yönetilen düğümler `data-seo` imzalıdır — her effect
 * çalışmasında önce imzalı düğümler silinir, sonra yeniden yazılır
 * (React 19 StrictMode ve çoklu mount güvenli). Yalnız kendi eklediği
 * düğümlere dokunulur; site harici head içeriği korunur.
 *
 * PAYLAŞIM NOTU: WhatsApp crawler'ı JavaScript çalıştırmaz; asıl önizleme
 * etiketleri build sırasında prerender edilen statik <head>'e yazılır
 * (vite.config.ts → injectSeoHead). Buradaki üretim aynı alanlardan aynı
 * etiketleri yazar (runtime tutarlılığı ve istemci tarafı gezinme için).
 */

/** index.html'in ilk yükteki varsayılan açıklaması — unmount'ta geri dönüş değeri */
const fallbackDescription =
  typeof document !== "undefined"
    ? document.querySelector<HTMLMetaElement>('meta[name="description"]')?.getAttribute("content") ?? ""
    : "";

export type SeoOptions = {
  title: string;
  description?: string;
  /** Sosyal paylaşım başlığı — verilmezse `title`. */
  ogTitle?: string;
  /** Sosyal paylaşım açıklaması — verilmezse `description`. */
  ogDescription?: string;
  /** "/firma/x" gibi site-içi yol; mutlak URL location.origin'den üretilir. */
  canonicalPath?: string;
  /**
   * Mutlak HTTPS paylaşım görseli (boyut ve alt metinle birlikte).
   * Verilmezse markanın kendi OG görseli kullanılır — prerender edilen statik
   * <head> ile hydration sonrası etiketler aynı kalır, og:image kaybolmaz.
   */
  ogImage?: OgImage;
  ogType?: "website" | "article";
  /** Yapılandırılmış veri düğümleri — her biri ayrı ld+json script'i olur. */
  jsonLd?: Array<Record<string, unknown>>;
  /** Utility sayfaları için arama motoru indeksi iptali. */
  noindex?: boolean;
};

/** Yolu mutlak adrese çevirir; site-içi / ile başlamayan veya origin kaçışı riskli değer reddedilir. */
function absoluteUrl(path?: string): string | null {
  const clean = path && path.startsWith("/") && !path.startsWith("//") ? path : null;
  if (!clean) return null;
  try {
    const u = new URL(clean, location.origin);
    if (u.origin !== location.origin) return null;
    // Faz 4E-2: kök hariç URL'ler tek trailing slash ile biter — prerendered
    // head ile hydration sonraki head aynı canonical'ı yazsın.
    return u.pathname.endsWith("/") ? u.href : `${u.origin}${u.pathname}/`;
  } catch {
    return null;
  }
}

export function useSEO(options: SeoOptions): void {
  const {
    title,
    description,
    ogTitle,
    ogDescription,
    canonicalPath,
    ogImage,
    ogType = "website",
    jsonLd,
    noindex,
  } = options;
  // Marka sabittir (Rehbermax); tüm meta etiketleri tek kaynaktan beslenir.
  const brand = getActiveBrand();

  // Sayfa kendi görselini vermediyse markanın paylaşım görseli kullanılır —
  // build-time prerender da marka görselini yazdığı için iki katman aynı kalır.
  const image = ogImage ?? brandOgImage(locationOriginSafe(), brand);

  // Görsel nesnesi her render'da yeniden üretilebilir; effect bağımlılıkları
  // tek tek alanlardan kurulur ki gereksiz temizlik/yeniden yazım olmasın.
  const imageUrl = image?.url ?? "";
  const imageWidth = image?.width ?? 0;
  const imageHeight = image?.height ?? 0;
  const imageAlt = image?.alt ?? "";
  const imageType = image?.type ?? "";

  // useLayoutEffect: sekme başlığı/meta ilk boyamadan ÖNCE düzeltilir. Pre-render
  // edilmiş HTML ve istemci aynı tek markayı (Rehbermax) kullanır.
  useLayoutEffect(() => {
    // 1) Önceki yönetilen düğümleri kaldır (idempotent upsert)
    document.head.querySelectorAll("[data-seo]").forEach((n) => n.remove());

    // 2) Başlık ve açıklama
    document.title = title;
    const descriptionMeta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    descriptionMeta?.setAttribute("content", description ?? fallbackDescription);

    // 3) Canonical — noindex istenmişse canonical/og:url BASILMAZ:
    //    noindex + canonical çelişkili indeksleme sinyalidir (Tur 4 kuralı:
    //    noindex sayfalarda Google canonical görmemeli).
    const canonical = noindex ? null : absoluteUrl(canonicalPath ?? location.pathname);
    if (canonical) {
      const link = document.createElement("link");
      link.rel = "canonical";
      link.href = canonical;
      link.setAttribute("data-seo", "1");
      document.head.appendChild(link);
      const ogUrl = document.createElement("meta");
      ogUrl.setAttribute("property", "og:url");
      ogUrl.setAttribute("content", canonical);
      ogUrl.setAttribute("data-seo", "1");
      document.head.appendChild(ogUrl);
    }

    // 4) OpenGraph
    const socialTitle = ogTitle ?? title;
    const socialDescription = ogDescription ?? description ?? fallbackDescription;
    const ogEntries: Array<[string, string]> = [
      ["og:title", socialTitle],
      ["og:description", socialDescription],
      ["og:type", ogType],
      ["og:site_name", brand.name],
      ["og:locale", "tr_TR"],
    ];
    if (imageUrl) ogEntries.push(["og:image", imageUrl]);
    for (const [property, content] of ogEntries) {
      const meta = document.createElement("meta");
      meta.setAttribute("property", property);
      meta.setAttribute("content", content);
      meta.setAttribute("data-seo", "1");
      document.head.appendChild(meta);
    }
    if (imageUrl) {
      const imageEntries: Array<[string, string]> = [];
      if (imageWidth) imageEntries.push(["og:image:width", String(imageWidth)]);
      if (imageHeight) imageEntries.push(["og:image:height", String(imageHeight)]);
      if (imageAlt) imageEntries.push(["og:image:alt", imageAlt]);
      if (imageType) imageEntries.push(["og:image:type", imageType]);
      for (const [property, content] of imageEntries) {
        const meta = document.createElement("meta");
        meta.setAttribute("property", property);
        meta.setAttribute("content", content);
        meta.setAttribute("data-seo", "1");
        document.head.appendChild(meta);
      }
    }

    // 5) Twitter Card
    const twitterEntries: Array<[string, string]> = [
      ["twitter:card", imageUrl ? "summary_large_image" : "summary"],
      ["twitter:title", socialTitle],
      ["twitter:description", socialDescription],
    ];
    for (const [name, content] of twitterEntries) {
      const meta = document.createElement("meta");
      meta.setAttribute("name", name);
      meta.setAttribute("content", content);
      meta.setAttribute("data-seo", "1");
      document.head.appendChild(meta);
    }

    // 6) İndeks iptali (utility sayfaları)
    if (noindex) {
      const meta = document.createElement("meta");
      meta.setAttribute("name", "robots");
      meta.setAttribute("content", "noindex,follow");
      meta.setAttribute("data-seo", "1");
      document.head.appendChild(meta);
    }

    // 7) JSON-LD
    for (const node of jsonLd ?? []) {
      const script = document.createElement("script");
      script.type = "application/ld+json";
      script.text = serializeJsonLd(node);
      script.setAttribute("data-seo", "1");
      document.head.appendChild(script);
    }

    // Temizlik: yalnızca kendi imzaladığımız düğümleri kaldır; açıklamayı varsayılana döndür
    return () => {
      document.head.querySelectorAll("[data-seo]").forEach((n) => n.remove());
      document
        .querySelector<HTMLMetaElement>('meta[name="description"]')
        ?.setAttribute("content", fallbackDescription);
    };
  }, [
    title,
    description,
    ogTitle,
    ogDescription,
    canonicalPath,
    imageUrl,
    imageWidth,
    imageHeight,
    imageAlt,
    imageType,
    ogType,
    noindex,
    jsonLd,
    brand.name,
  ]);
}

export function SEO(props: SeoOptions & { children?: ReactNode }) {
  useSEO(props);
  return <>{props.children}</>;
}
