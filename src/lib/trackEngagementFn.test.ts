import { createHmac } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * /api/track-engagement function — onaylı kuralların testi:
 *   1) İstemci IP'si YALNIZ `x-nf-client-connection-ip`; yok/geçersizse 503
 *      ve hiç sayım yok (`x-forwarded-for` kullanılmaz).
 *   2) IPv4/IPv6 doğrulaması + IPv6 /64 normalizasyonu.
 *   3) Katmanlı bot kararı (Google token/FCrDNS, AI, arama motoru, L2, L3).
 *   4) Eksik secret → 503 (fail-closed).
 *   5) RPC'ye yalnız HMAC(hex64) anahtarları gider; ham IP/UA gitmez.
 */
const m = vi.hoisted(() => ({
  rpc: vi.fn(),
  dnsReverse: vi.fn(),
  dnsLookup: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: vi.fn(() => ({ rpc: m.rpc })),
}));

vi.mock("node:dns", () => ({
  promises: { reverse: m.dnsReverse, lookup: m.dnsLookup },
}));

import handler, {
  classifyUserAgent,
  classifyVisit,
  normalizeIp,
  resolveClientIp,
  verifyGoogleFcrdns,
} from "../../netlify/functions/track-engagement.mts";

const SECRET = "a".repeat(48);
const COMPANY = "11111111-2222-3333-4444-555555555555";
const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";

function post(headers: Record<string, string>, body: unknown = { companyId: COMPANY, kind: "profil" }) {
  return new Request("https://example.com/api/track-engagement", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

function rpcOk() {
  m.rpc.mockResolvedValue({ data: [{ count: 1 }], error: null });
}

beforeEach(() => {
  m.rpc.mockReset();
  m.dnsReverse.mockReset();
  m.dnsLookup.mockReset();
  vi.stubEnv("ENGAGEMENT_HMAC_SECRET", SECRET);
  vi.stubEnv("SUPABASE_URL", "https://example.supabase.co");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-key");
  m.dnsReverse.mockRejectedValue(Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }));
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

/* ========================================================= 1) IP */

describe("resolveClientIp — yalnız x-nf-client-connection-ip", () => {
  it("başlık geçerli IPv4 ise onu döndürür", () => {
    const ip = "203.0.113.9";
    expect(resolveClientIp(new Headers({ "x-nf-client-connection-ip": ip }))).toEqual({
      ip,
      source: "x-nf-client-connection-ip",
    });
  });

  it("IPv6 da kabul edilir", () => {
    const ip = "2a02:8108:1111:2222:3333:4444:5555:6666";
    expect(resolveClientIp(new Headers({ "x-nf-client-connection-ip": ip })).ip).toBe(ip);
  });

  it("başlık yoksa → missing (503'e giden yol)", () => {
    // x-forwarded-for bilerek YOK: yedek kaynak kullanılmaz.
    expect(resolveClientIp(new Headers({ "x-forwarded-for": "198.51.100.7" }))).toEqual({
      ip: null,
      source: "missing",
    });
  });

  it("geçersiz değer (port/hostname) → invalid", () => {
    expect(resolveClientIp(new Headers({ "x-nf-client-connection-ip": "198.51.100.7:443" })).ip).toBeNull();
    expect(resolveClientIp(new Headers({ "x-nf-client-connection-ip": "not-an-ip" })).source).toBe("invalid");
  });

  it("liste gelirse SAĞDAN ilk geçerli IP alınır (sol taraf istemcinin)", () => {
    const ip = resolveClientIp(
      new Headers({ "x-nf-client-connection-ip": "1.2.3.4, 198.51.100.7" }),
    ).ip;
    expect(ip).toBe("198.51.100.7");
  });
});

/* ========================================================= 2) IPv6 /64 */

describe("normalizeIp", () => {
  it("IPv4 olduğu gibi kalır", () => {
    expect(normalizeIp("203.0.113.9")).toBe("203.0.113.9");
  });

  it("IPv6 /64 bloğuna indirgenir", () => {
    expect(normalizeIp("2a02:8108:1111:2222:3333:4444:5555:6666")).toBe("2a02:8108:1111:2222::/64");
  });

  it("kısa yazım (::1) de /64'e iner", () => {
    expect(normalizeIp("::1")).toBe("0000:0000:0000:0000::/64");
  });

  it("aynı /64 bloğundaki iki adres tek anahtar üretir", () => {
    const a = normalizeIp("2a02:8108:1111:2222:aaaa::1");
    const b = normalizeIp("2a02:8108:1111:2222:bbbb::2");
    expect(a).toBe(b);
  });
});

/* ========================================================= 3) UA katmanları */

describe("classifyUserAgent", () => {
  it("bilinen Google token'ı → google", () => {
    expect(classifyUserAgent("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)")).toBe("google");
    expect(classifyUserAgent("Mozilla/5.0 (compatible; adsbot-Google/1.0)")).toBe("google");
  });

  it("AI tarayıcıları → ai_bot", () => {
    expect(classifyUserAgent("Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.2)")).toBe("ai_bot");
    expect(classifyUserAgent("ClaudeBot/1.0")).toBe("ai_bot");
  });

  it("arama motoru taraması → search_bot", () => {
    expect(classifyUserAgent("Mozilla/5.0 (compatible; bingbot/2.0)")).toBe("search_bot");
    expect(classifyUserAgent("Mozilla/5.0 (compatible; YandexBot/3.0)")).toBe("search_bot");
    expect(classifyUserAgent("Mozilla/5.0 (compatible; DuckDuckBot/1.0)")).toBe("search_bot");
  });

  it("gerçek kullanıcı UA'sı → human ('google' kelimesi geçse bile)", () => {
    expect(classifyUserAgent(UA)).toBe("human");
    expect(classifyUserAgent("Mozilla/5.0 (Linux; Android 13) GSA/123.0 mobile Safari")).toBe("human");
  });
});

/* ========================================================= 4) Katmanlı karar */

describe("classifyVisit", () => {
  it("L1-G: Google token'ı FCrDNS 'unverified' bile olsa hariç tutar", async () => {
    const verify = vi.fn(async () => "unverified" as const);
    const d = await classifyVisit("Mozilla/5.0 (compatible; Googlebot/2.1)", "66.249.66.1", verify);
    expect(d.excludedReason).toBe("unverified");
    expect(d.dedupMessage).toBeNull();
    expect(verify).toHaveBeenCalledWith("66.249.66.1");
  });

  it("L1-G: FCrDNS 'verified' → neden verified", async () => {
    const d = await classifyVisit(
      "Mozilla/5.0 (compatible; Googlebot/2.1)",
      "66.249.66.2",
      async () => "verified",
    );
    expect(d.excludedReason).toBe("verified");
  });

  it("L1-AI: FCrDNS beklemez, UA ile hariç", async () => {
    const verify = vi.fn(async () => "verified" as const);
    const d = await classifyVisit("GPTBot/1.2", "198.51.100.20", verify);
    expect(d.excludedReason).toBe("known_crawler");
    expect(verify).not.toHaveBeenCalled();
  });

  it("L1-S: arama motoru taraması hariç; ondan gelen GERÇEK kullanıcı sayılır", async () => {
    const verify = vi.fn(async () => "unverified" as const);
    const bot = await classifyVisit("Mozilla/5.0 (compatible; bingbot/2.0)", "198.51.100.21", verify);
    expect(bot.excludedReason).toBe("known_crawler");

    // Arama sonucundan gelen insan: normal UA, referrer'a bakılmaz.
    const human = await classifyVisit(UA, "198.51.100.22", verify);
    expect(human.excludedReason).toBeNull();
    expect(human.dedupMessage).toBe(`198.51.100.22|${UA}`);
  });

  it("L2: 'google' kelimesi olan normal UA — doğrulanırsa hariç, doğrulanamazsa SAYILIR", async () => {
    // Google token'ı İÇERMEYEN ama 'google' kelimesi geçen gerçek kullanıcı UA'sı.
    const gsa = "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 Chrome/120.0.0.0 Mobile Safari/537.36 google-app/15.0";
    const verified = await classifyVisit(gsa, "198.51.100.23", async () => "verified");
    expect(verified.excludedReason).toBe("verified");

    const counted = await classifyVisit(gsa, "198.51.100.24", async () => "unverified");
    expect(counted.excludedReason).toBeNull();
    expect(counted.dedupMessage).toBe(`198.51.100.24|${gsa}`);
  });

  it("L2: DNS zaman aşımında SAYILIR (gerçek kullanıcı engellenmez)", async () => {
    const d = await classifyVisit(
      "Mozilla/5.0 (Linux; Android 13) google-app/15.0",
      "198.51.100.25",
      async () => "dns_timeout",
    );
    expect(d.excludedReason).toBeNull();
  });

  it("L3: aday yok → DNS sorgusu yok, normal sayım", async () => {
    const verify = vi.fn(async () => "verified" as const);
    const d = await classifyVisit(UA, "198.51.100.26", verify);
    expect(d.excludedReason).toBeNull();
    expect(verify).not.toHaveBeenCalled();
  });
});

/* ========================================================= 5) FCrDNS */

describe("verifyGoogleFcrdns", () => {
  it("PTR → aynı IP'ye dönen A kaydı → verified", async () => {
    const ip = "66.249.66.101";
    m.dnsReverse.mockResolvedValue(["crawl-66-249-66-101.googlebot.com"]);
    m.dnsLookup.mockResolvedValue([{ address: ip, family: 4 }]);

    await expect(verifyGoogleFcrdns(ip)).resolves.toBe("verified");
    expect(m.dnsLookup).toHaveBeenCalledWith("crawl-66-249-66-101.googlebot.com", { all: true });
  });

  it("PTR var ama forward kaydı farklı IP → unverified", async () => {
    const ip = "66.249.66.102";
    m.dnsReverse.mockResolvedValue(["host.other.example"]);
    m.dnsLookup.mockResolvedValue([{ address: "66.249.66.99", family: 4 }]);

    await expect(verifyGoogleFcrdns(ip)).resolves.toBe("unverified");
  });

  it("PTR yok → unverified", async () => {
    const ip = "66.249.66.103";
    m.dnsReverse.mockRejectedValue(Object.assign(new Error("ENOTFOUND"), { code: "ENOTFOUND" }));
    await expect(verifyGoogleFcrdns(ip)).resolves.toBe("unverified");
  });

  it("sorgu zaman aşımı → dns_timeout (L1-G'de yine de hariç)", async () => {
    const ip = "66.249.66.104";
    m.dnsReverse.mockRejectedValue(new Error("dns_timeout"));
    await expect(verifyGoogleFcrdns(ip)).resolves.toBe("dns_timeout");
  });

  it("sonuç IP başına önbelleğe alınır (tekrar sorgulanmaz)", async () => {
    const ip = "66.249.66.105";
    m.dnsReverse.mockResolvedValue(["crawl.googlebot.com"]);
    m.dnsLookup.mockResolvedValue([{ address: ip, family: 4 }]);

    await verifyGoogleFcrdns(ip);
    await verifyGoogleFcrdns(ip);
    expect(m.dnsReverse).toHaveBeenCalledTimes(1);
  });
});

/* ========================================================= 6) Handler */

describe("handler", () => {
  it("POST olmayan istek → 405", async () => {
    const res = await handler(new Request("https://example.com/api/track-engagement", { method: "GET" }));
    expect(res.status).toBe(405);
  });

  it("IP başlığı yoksa → 503 ve RPC hiç çağrılmaz", async () => {
    const res = await handler(post({ "user-agent": UA }));
    expect(res.status).toBe(503);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("geçersiz IP başlığı → 503 ve RPC hiç çağrılmaz", async () => {
    const res = await handler(post({ "x-nf-client-connection-ip": "unknown", "user-agent": UA }));
    expect(res.status).toBe(503);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("ENGAGEMENT_HMAC_SECRET yok/kısa → 503 (fail-closed), sayım yok", async () => {
    vi.stubEnv("ENGAGEMENT_HMAC_SECRET", "kisa");
    const res = await handler(post({ "x-nf-client-connection-ip": "203.0.113.9", "user-agent": UA }));
    expect(res.status).toBe(503);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("geçerli istek → v2 RPC çağrılır, anahtarlar HMAC(hex64), ham IP/UA gitmez", async () => {
    rpcOk();
    const ip = "203.0.113.10";
    const res = await handler(post({ "x-nf-client-connection-ip": ip, "user-agent": UA }));

    expect(res.status).toBe(200);
    expect(m.rpc).toHaveBeenCalledTimes(1);
    const [fn, args] = m.rpc.mock.calls[0] as [string, Record<string, unknown>];
    expect(fn).toBe("track_company_engagement_v2");
    expect(args.p_company_id).toBe(COMPANY);
    expect(args.p_kind).toBe("profil");
    expect(args.p_excluded_reason).toBeNull();
    expect(args.p_rate_key).toBe(
      createHmac("sha256", SECRET).update(normalizeIp(ip)).digest("hex"),
    );
    expect(args.p_dedup_key).toBe(
      createHmac("sha256", SECRET).update(`${ip}|${UA}|${COMPANY}`).digest("hex"),
    );
    expect(String(args.p_rate_key)).toHaveLength(64);
    expect(JSON.stringify(args)).not.toContain(ip);
    expect(JSON.stringify(args)).not.toContain("Mozilla");
  });

  it("IPv6 istekte rate anahtarı /64 normalize edilir", async () => {
    rpcOk();
    const ip = "2a02:8108:1111:2222:aaaa:bbbb:cccc:dddd";
    await handler(post({ "x-nf-client-connection-ip": ip, "user-agent": UA }));
    const [, args] = m.rpc.mock.calls[0] as [string, Record<string, unknown>];
    expect(args.p_rate_key).toBe(
      createHmac("sha256", SECRET).update(normalizeIp(ip)).digest("hex"),
    );
    expect(String(args.p_rate_key)).not.toContain("aaaa");
  });

  it("bot UA'sı → p_excluded_reason taşınır, dedup anahtarı üretilmez", async () => {
    rpcOk();
    const res = await handler(
      post({
        "x-nf-client-connection-ip": "203.0.113.11",
        "user-agent": "Mozilla/5.0 (compatible; bingbot/2.0)",
      }),
    );
    expect(res.status).toBe(200);
    const [, args] = m.rpc.mock.calls[0] as [string, Record<string, unknown>];
    expect(args.p_excluded_reason).toBe("known_crawler");
    expect(args.p_dedup_key).toBeNull();
    expect(typeof args.p_rate_key).toBe("string");
  });

  it("RPC hatası → 503 (kapsamlı sayım yok)", async () => {
    m.rpc.mockResolvedValue({ data: null, error: { message: "boom" } });
    const res = await handler(post({ "x-nf-client-connection-ip": "203.0.113.12", "user-agent": UA }));
    expect(res.status).toBe(503);
  });

  it("geçersiz tür → 400 ve RPC çağrılmaz", async () => {
    const res = await handler(
      post({ "x-nf-client-connection-ip": "203.0.113.13" }, { companyId: COMPANY, kind: "fotograf" }),
    );
    expect(res.status).toBe(400);
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it("log'a IP veya UA girmez (yalnız ip_source başlık adı)", async () => {
    rpcOk();
    await handler(post({ "x-nf-client-connection-ip": "203.0.113.14", "user-agent": UA }));
    const logged = vi
      .mocked(console.log)
      .mock.calls.map((call) => String(call[0]))
      .join("\n");
    expect(logged).not.toContain("203.0.113.14");
    expect(logged).not.toContain("Mozilla");
    expect(logged).toContain("x-nf-client-connection-ip");
  });
});
