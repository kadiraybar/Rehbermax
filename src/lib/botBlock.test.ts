import { describe, expect, it } from "vitest";
import { shouldBlockBot } from "../../netlify/edge-functions/block-bots";

/**
 * P1 bot engeli — saf karar fonksiyonu testleri.
 * Örnek UA'lar Netlify Observability'deki GERÇEK kayıtlardan alınmıştır.
 */

describe("shouldBlockBot — engellenmesi gerekenler (doğrulanmış)", () => {
  it("meta-externalagent (paneldeki gerçek UA) engellenir", () => {
    expect(
      shouldBlockBot("(Windows NT 10; Win64; x64) Chrome/159 (meta-externalagent/1.1)"),
    ).toBe(true);
  });

  it("meta-externalagent resmi tam string engellenir", () => {
    expect(
      shouldBlockBot("meta-externalagent/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/crawler)"),
    ).toBe(true);
  });

  it("Reflectionbot (paneldeki gerçek UA) engellenir", () => {
    expect(shouldBlockBot("(Reflectionbot/1.0) Chrome/159")).toBe(true);
  });

  it("Reflectionbot resmi tam string engellenir", () => {
    expect(
      shouldBlockBot(
        "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Reflectionbot/1.0; +https://reflection.ai/bot) Chrome/151.0.0.0 Safari/537.36",
      ),
    ).toBe(true);
  });
});

describe("shouldBlockBot — korunması gerekenler", () => {
  it("Googlebot engellenmez", () => {
    expect(shouldBlockBot("(Linux; Android 6.0; Nexus 5X) Chrome/158 (Googlebot/2.1)")).toBe(false);
  });

  it("Googlebot-Image engellenmez", () => {
    expect(shouldBlockBot("Googlebot-Image/1.0")).toBe(false);
  });

  it("Bingbot engellenmez", () => {
    expect(shouldBlockBot("Mozilla/5.0 (compatible; bingbot/2.0; +http://www.bing.com/bingbot.htm)")).toBe(false);
  });

  it("normal tarayıcı engellenmez", () => {
    expect(
      shouldBlockBot("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36"),
    ).toBe(false);
  });

  it("Meta'nın diğer botları engellenmez (link preview, AI arama, fetcher)", () => {
    expect(shouldBlockBot("facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)")).toBe(false);
    expect(shouldBlockBot("meta-webindexer/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/web-crawlers)")).toBe(false);
    expect(shouldBlockBot("meta-externalfetcher/1.1 (+https://developers.facebook.com/docs/sharing/webmasters/web-crawlers)")).toBe(false);
    expect(shouldBlockBot("meta-externalads/1.1")).toBe(false);
  });

  it("meşru izleme/sağlık kontrolü (curl) engellenmez", () => {
    expect(shouldBlockBot("curl/8.7")).toBe(false);
  });

  it("UA'sız istek engellenmez (sağlık kontrolü riskine karşı)", () => {
    expect(shouldBlockBot(null)).toBe(false);
    expect(shouldBlockBot("")).toBe(false);
  });

  it("yalnızca iki hedef token eşleşir — toplu engel yok", () => {
    const herhangiBirBot = "SomeUnknownBot/1.0";
    expect(shouldBlockBot(herhangiBirBot)).toBe(false);
  });
});
