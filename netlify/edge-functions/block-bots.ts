/**
 * P1 — SEÇİCİ BOT TRAFİĞİ ENGELİ (Netlify Edge Function)
 *
 * Doğrulanmış hedefler (kaynak: resmi operatör dokümanları):
 *   - `meta-externalagent` → Meta'nın AI model eğitimi/indexing crawler'ı.
 *     Kaynak: developers.facebook.com/documentation/sharing/webmasters/web-crawlers
 *     ("training foundation AI models or improving products by indexing content").
 *     robots.txt token'ı: `meta-externalagent` — robots.txt'ye uyar.
 *     DİKKAT: Facebook/IG link preview (`facebookexternalhit`), Meta AI arama
 *     (`meta-webindexer`) ve kullanıcı tetikli fetcher (`meta-externalfetcher`)
 *     AYRI botlardır ve BU ENGELDEN ETKİLENMEZ.
 *   - `Reflectionbot` → Reflection AI'ın model eğitim crawler'ı.
 *     Kaynak: reflection.ai/legal/reflectionbot (token: `Reflectionbot`,
 *     IP listesi: reflection.ai/bot/ips.json, robots.txt'ye uyar).
 *
 * KORUNANLAR (engellenmez): Googlebot, Googlebot-Image, Bingbot, normal
 * tarayıcılar, meşru izleme/sağlık kontrolü (ör. curl/8.7 — UA'sız veya
 * tanımsız istekler dahil engellenmez), facebookexternalhit, meta-webindexer,
 * meta-externalfetcher. Engellenen yalnızca yukarıdaki iki doğrulanmış token.
 *
 * ÖNEMLİ SINIR — bu bir GÜVENLİK ÖNLEMİ DEĞİLDİR: User-Agent istemci
 * tarafından sahtelenebilir; bu kural yalnız maliyet/trafik kontrolüdür.
 * Güven doğrulaması istenirse operatör IP listeleri (ör. reflection.ai
 * ips.json + rDNS) eklenebilir — kapsam dışı.
 *
 * FATURALAMA NOTU (Netlify): engellenen istek edge'e ulaştığı için web
 * requests kredisini kesmez ("edge functions are measured through web
 * requests", docs); ancak 403 short-circuit içerik göndermediği için bant
 * genişliği kredisini ve botun function çağrısını (compute) keser.
 * Ayrıntı: reports/netlify-cost-audit-2026/P1-BOT-KONTROL.md
 */

/** Doğrulanmış, engellenecek UA token'ları (resmi yazım, büyük/küçük harf duyarsız). */
const BLOCKED_TOKENS: readonly RegExp[] = [
  /meta-externalagent/i,
  /reflectionbot/i,
];

/**
 * UA bu istekte engellenmeli mi? Karar saf fonksiyondur (test edilebilir).
 * UA yoksa ENGELLENMEZ — meşru izleme/sağlık kontrolü istekleri korunur.
 */
export function shouldBlockBot(userAgent: string | null): boolean {
  if (!userAgent) return false;
  return BLOCKED_TOKENS.some((token) => token.test(userAgent));
}

/** Edge handler: engelle → 403 (içerik gönderilmez); değilse akışa devam et. */
export default async function blockBots(
  request: Request,
  context: { next: () => Promise<Response> },
): Promise<Response> {
  if (shouldBlockBot(request.headers.get("user-agent"))) {
    return new Response("Forbidden", {
      status: 403,
      headers: {
        "content-type": "text/plain; charset=utf-8",
        "cache-control": "no-store",
      },
    });
  }
  return context.next();
}
