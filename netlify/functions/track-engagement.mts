/**
 * /api/track-engagement — firma ziyaret/tıklama sayımı (0033).
 *
 * Yol: tarayıcı → bu function → `track_company_engagement_v2` RPC
 * (service_role). Bu function tek başına sayaç yazamaz; `count` (eski
 * dönem) ile `filtered_count` (yeni dönem) RPC içinde AYNI UPDATE'te
 * birlikte artar.
 *
 * İSTEMCİ IP'Sİ (onaylı kural):
 *   YALNIZ Netlify'ın `x-nf-client-connection-ip` başlığı kullanılır.
 *   * Başlık yoksa → 503, HİÇ SAYMAZ (fail-closed).
 *   * Başlık var ama geçerli bir IPv4/IPv6 içermiyorsa → 503, HİÇ SAYMAZ.
 *   * `x-forwarded-for` YEDEK OLARAK KULLANILMAZ (istemci sahtelendirebilir;
 *     Netlify'ın resmi istemci IP başlığı da yalnızca bu başlıktır).
 *   * IPv4 olduğu gibi, IPv6 /64 blok normalize edilir (bkz. normalizeIp).
 *   * Yerel `netlify dev`: bu başlık genelde YOKTUR → her istek 503 olur.
 *     Yerel sayım testi için `netlify dev` yerine üretime yakın bir ortam
 *     kullanın ya da geçici olarak yalnız bu function'ı test edin; kural
 *     gevşetilmez (güvenlik > yerel kolaylık).
 *
 * BOT TESPİTİ: katmanlı (bkz. 0033 başlığı) — Google token'ı + FCrDNS,
 * AI/arama tarayıcıları UA ile, "google" kelimesi taşıyan normal UA yalnız
 * FCrDNS doğrularsa hariç. Referrer KULLANILMAZ.
 *
 * GİZLİLİK: ham IP/UA/kişisel veri saklanmaz ve log'a girmez; yalnız
 * HMAC(hex64), sayaç, dışlama nedeni ve başlık adı (`ip_source`) tutulur.
 * Eksik/kısa `ENGAGEMENT_HMAC_SECRET` → 503, sayım yok (fail-closed).
 */

import { createClient } from "@supabase/supabase-js";
import { createHmac } from "node:crypto";
import { promises as dns } from "node:dns";
import { isIP } from "node:net";

export const config = { path: "/api/track-engagement" };

const KINDS = ["profil", "telefon", "whatsapp", "yol", "instagram", "web"] as const;
type Kind = (typeof KINDS)[number];

/** RPC `p_excluded_reason` izinli değerleri (0033 G bloğu ile aynı). */
export type ExcludedReason = "verified" | "unverified" | "dns_timeout" | "known_crawler";
/** FCrDNS sonucu: üçü de L1-G'de dışlama nedenidir. */
export type GoogleFcrdns = "verified" | "unverified" | "dns_timeout";

/* =========================================================
   1) İSTEMCİ IP — yalnız x-nf-client-connection-ip
   ========================================================= */

/**
 * İstemci IP'sini tek kaynaktan çözümler.
 * `source`: başlık adı | "missing" | "invalid" — log'da yalnız bu yazılır.
 */
export function resolveClientIp(headers: Headers): { ip: string | null; source: string } {
  const raw = headers.get("x-nf-client-connection-ip");
  if (!raw) return { ip: null, source: "missing" };
  // Netlify tek IP yazar; yine de liste gelirse soldaki girdiler istemci
  // tarafından sahtelenebilir → SAĞDAN ilk geçerli IP alınır (MDN kuralı).
  const parts = raw.split(",");
  for (let i = parts.length - 1; i >= 0; i--) {
    const value = parts[i].trim();
    if (isIP(value)) return { ip: value, source: "x-nf-client-connection-ip" };
  }
  return { ip: null, source: "invalid" };
}

/**
 * Rate limit ve dedup anahtarı için IP normalizasyonu.
 * IPv4 olduğu gibi; IPv6 /64 blok — aksi halde tek bir /64 sahibi adres
 * döndürerek hem limiti hem dedup'u aşabilirdi (0033 başlığındaki kabul).
 */
export function normalizeIp(ip: string): string {
  if (!ip.includes(":")) return ip; // IPv4
  const bare = ip.split("%")[0]; // zone id (fe80::1%eth0) atılır
  const [head, tail = ""] = bare.split("::");
  const toGroups = (part: string): string[] => {
    if (part.includes(".")) {
      // Son 32 bit IPv4 biçimi (ör. ::ffff:1.2.3.4) → iki grup
      const [a, b, c, d] = part.split(".").map((n) => Number(n) & 0xff);
      return [(((a << 8) | b) >>> 0).toString(16), (((c << 8) | d) >>> 0).toString(16)];
    }
    return [part.padStart(4, "0")];
  };
  const groups: string[] = head ? head.split(":").flatMap(toGroups) : [];
  const tailGroups = tail ? tail.split(":").flatMap(toGroups) : [];
  // "::" kısaltması eksik grupları sıfırla doldurur.
  while (groups.length + tailGroups.length < 8) groups.push("0000");
  groups.push(...tailGroups);
  return `${groups.slice(0, 4).join(":")}::/64`;
}

/* =========================================================
   2) UA KATMANLARI (L1) — sabit listeler
   ========================================================= */

/** L1-G: bilinen Google tarayıcı token'ları → FCrDNS + her koşulda hariç. */
const GOOGLE_CRAWLER_TOKENS = [
  "googlebot",
  "adsbot",
  "mediapartners",
  "feedfetcher",
  "google-extended",
  "storebot",
  "inspectiontool",
  "chrome-lighthouse",
  "lighthouse",
  "pagespeed",
  "googleother",
  "google-favicon",
  "site-verification",
  "apis-google",
  "read-aloud",
  "google-safety",
];

/** L1-AI: bilinen AI tarayıcıları → UA ile hariç (FCrDNS uygulanmaz). */
const AI_CRAWLER_TOKENS = [
  "gptbot",
  "oai-searchbot",
  "chatgpt-user",
  "claudebot",
  "claude-web",
  "anthropic-ai",
  "perplexitybot",
  "bytespider",
  "amazonbot",
  "ccbot",
  "meta-externalagent",
  "youbot",
  "diffbot",
  "cohere-ai",
  "applebot-extended",
  "ia_archiver",
];

/** L1-S: arama motoru tarama istekleri → UA ile hariç. */
const SEARCH_CRAWLER_TOKENS = [
  "bingbot",
  "adidxbot",
  "yandexbot",
  "yandeximages",
  "duckduckbot",
  "applebot",
  "baiduspider",
  "petalbot",
  "sogou",
  "seznambot",
  "naverbot",
  "exabot",
  "slurp",
  "facebookexternalhit",
  "twitterbot",
];

export function classifyUserAgent(userAgent: string): "google" | "ai_bot" | "search_bot" | "human" {
  const ua = userAgent.toLowerCase();
  if (GOOGLE_CRAWLER_TOKENS.some((token) => ua.includes(token))) return "google";
  if (AI_CRAWLER_TOKENS.some((token) => ua.includes(token))) return "ai_bot";
  if (SEARCH_CRAWLER_TOKENS.some((token) => ua.includes(token))) return "search_bot";
  return "human";
}

/* =========================================================
   3) FCRDNS (yalnız Google) — PTR → forward doğrulaması
   ========================================================= */

const PTR_TIMEOUT_MS = 800;
const FORWARD_TIMEOUT_MS = 2000;
/** IP başına önbellek (0033 başlığı: 24 saat). */
const DNS_TTL_MS = 24 * 60 * 60 * 1000;
const DNS_CACHE_LIMIT = 500;

const dnsCache = new Map<string, { outcome: GoogleFcrdns; at: number }>();

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("dns_timeout")), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

/**
 * FCrDNS: PTR kaydı → aynı adın A/AAAA kaydı bu IP'ye dönüyor mu?
 * verified | unverified | dns_timeout — üçü de L1-G'de dışlama nedenidir.
 */
export async function verifyGoogleFcrdns(ip: string): Promise<GoogleFcrdns> {
  const cacheKey = normalizeIp(ip);
  const cached = dnsCache.get(cacheKey);
  if (cached && Date.now() - cached.at < DNS_TTL_MS) return cached.outcome;

  let outcome: GoogleFcrdns = "unverified";
  try {
    const names = await withTimeout(dns.reverse(ip), PTR_TIMEOUT_MS);
    if (names.length > 0) {
      let matched = false;
      try {
        await withTimeout(
          (async () => {
            for (const name of names) {
              try {
                const addresses = await dns.lookup(name, { all: true });
                if (addresses.some((entry) => entry.address === ip)) {
                  matched = true;
                  return;
                }
              } catch {
                // Bu ad çözülemedi → sıradaki aday denenir.
              }
            }
          })(),
          FORWARD_TIMEOUT_MS,
        );
      } catch {
        outcome = "dns_timeout";
      }
      if (outcome !== "dns_timeout") outcome = matched ? "verified" : "unverified";
    }
  } catch (error) {
    outcome = error instanceof Error && error.message === "dns_timeout" ? "dns_timeout" : "unverified";
  }

  if (dnsCache.size >= DNS_CACHE_LIMIT) {
    const oldest = dnsCache.keys().next().value;
    if (oldest !== undefined) dnsCache.delete(oldest);
  }
  dnsCache.set(cacheKey, { outcome, at: Date.now() });
  return outcome;
}

/* =========================================================
   4) KATMANLI KARAR (L1-G / L1-AI / L1-S / L2 / L3)
   ========================================================= */

export interface VisitDecision {
  /** null → normal sayım; değilse RPC'ye p_excluded_reason olarak gider. */
  excludedReason: ExcludedReason | null;
  /** HMAC mesajının ilk parçası (ip|ua); dışlanıyorsa null. company_id function'da eklenir. */
  dedupMessage: string | null;
}

/**
 * UA + IP üzerinden karar.
 *   * Google token'ı → FCrDNS sonucu ne olursa olsun hariç (L1-G).
 *   * AI/arama tarayıcısı → UA ile hariç (L1-AI / L1-S).
 *   * "google" kelimesi ama token yok (L2) → yalnız FCrDNS "verified"
 *     derse hariç; unverified/dns_timeout ise SAYILIR (gerçek kullanıcı
 *     engellenmez).
 *   * Aday yok (L3) → DNS sorgusu yok, normal sayım.
 * `verifyGoogle` enjekte edilebilir (test); varsayılan gerçek FCrDNS.
 */
export async function classifyVisit(
  userAgent: string,
  ip: string,
  verifyGoogle: (ip: string) => Promise<GoogleFcrdns> = verifyGoogleFcrdns,
): Promise<VisitDecision> {
  const kind = classifyUserAgent(userAgent);
  const dedupMessage = `${ip}|${userAgent}`;

  if (kind === "google") {
    return { excludedReason: await verifyGoogle(ip), dedupMessage: null };
  }
  if (kind === "ai_bot" || kind === "search_bot") {
    return { excludedReason: "known_crawler", dedupMessage: null };
  }
  if (/google/i.test(userAgent)) {
    const outcome = await verifyGoogle(ip);
    if (outcome === "verified") return { excludedReason: "verified", dedupMessage: null };
    return { excludedReason: null, dedupMessage };
  }
  return { excludedReason: null, dedupMessage };
}

/* =========================================================
   5) HMAC + LOG
   ========================================================= */

/** HMAC-SHA256 → 64 hex (0033 C/D kısıtları bunu bekler). */
export function hmacHex(secret: string, message: string): string {
  return createHmac("sha256", secret).update(message, "utf8").digest("hex");
}

/** Yalnız yapısal alanlar loglanır: IP, UA ve kişisel veri ASLA. */
function log(event: string, fields: Record<string, unknown>): void {
  console.log(JSON.stringify({ event, ...fields }));
}

const unavailable = (status = 503): Response =>
  new Response(JSON.stringify({ error: "Sayaç kısa süreliğine kullanılamıyor." }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

const badRequest = (message: string): Response =>
  new Response(JSON.stringify({ error: message }), {
    status: 400,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });

/* =========================================================
   6) HANDLER
   ========================================================= */

export default async function handler(request: Request): Promise<Response> {
  if (request.method !== "POST") return unavailable(405);

  let body: { companyId?: unknown; kind?: unknown };
  try {
    body = (await request.json()) as { companyId?: unknown; kind?: unknown };
  } catch {
    return badRequest("Geçersiz istek gövdesi.");
  }
  const companyId = typeof body.companyId === "string" ? body.companyId : "";
  const kind = typeof body.kind === "string" ? body.kind : "";
  if (!companyId || companyId.length > 64) return badRequest("Geçersiz firma kimliği.");
  if (!(KINDS as readonly string[]).includes(kind)) return badRequest("Geçersiz etkileşim türü.");

  // Fail-closed: gizli anahtar yoksa korumasız sayım YOK.
  const secret = process.env.ENGAGEMENT_HMAC_SECRET;
  if (!secret || secret.length < 32) {
    log("reject", { reason: "missing_secret", company_id: companyId, kind });
    return unavailable();
  }

  const { ip, source } = resolveClientIp(request.headers);
  if (!ip) {
    log("reject", { reason: `ip_${source}`, company_id: companyId, kind, ip_source: source });
    return unavailable();
  }

  const userAgent = request.headers.get("user-agent") ?? "";
  const decision = await classifyVisit(userAgent, ip);

  const fingerprint = decision.dedupMessage
    ? hmacHex(secret, `${decision.dedupMessage}|${companyId}`)
    : null;
  const rateKey = hmacHex(secret, normalizeIp(ip));

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL)?.replace(/\/+$/, "");
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceKey) {
    log("reject", { reason: "missing_service_key", company_id: companyId, kind, ip_source: source });
    return unavailable();
  }

  const admin = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { error } = await admin.rpc("track_company_engagement_v2", {
    p_company_id: companyId,
    p_kind: kind as Kind,
    p_rate_key: rateKey,
    p_dedup_key: fingerprint,
    p_excluded_reason: decision.excludedReason,
  });

  if (error) {
    // RPC hatası transaction'ı geri alır → kısmi sayım olmaz; istek 503.
    log("reject", {
      reason: "rpc_error",
      company_id: companyId,
      kind,
      ip_source: source,
      bot_reason: decision.excludedReason,
    });
    return unavailable();
  }

  log("track", {
    company_id: companyId,
    kind,
    ip_source: source,
    bot_reason: decision.excludedReason,
  });
  return new Response(JSON.stringify({ ok: true }), {
    status: 200,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
