import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  RESET_SENT_MESSAGE,
  readRecoveryLink,
  recoveryRedirectUrl,
  requestPasswordReset,
  setNewPassword,
  waitForRecoverySession,
} from "./passwordReset";

/**
 * ŞİFRE YENİLEME SENARYOLARI.
 *
 * Supabase istemcisi SAHTE kurulur; canlı Auth'a asla dokunulmaz.
 * Doğrulanananlar:
 *  - istek sonucu hesap varlığını ele vermez (bilinen/bilinmeyen e-posta
 *    aynı genel mesajı alır — enumeration yok),
 *  - şifre eşleşmeden `updateUser` hiç çağrılmaz,
 *  - Supabase politika/oturum hataları dostça metne çevrilir,
 *  - bağlantı belirteçleri (implicit, PKCE, süresi dolmuş) doğru sınıflanır.
 *
 * Kapsanan görev senaryoları: 1-2 (istek), 3-4 (geçerli/bilinmeyen e-posta),
 * 5-6 (güncelleme/eşleşme), 7 (süresi dolmuş bağlantı), 9 (telefon-personel
 * aynı akış — rol/telefon alanı yoktur). 8 (yeniden giriş) ve 10 (oturum
 * kontrolleri) authFlow.test kapsamındadır; manuyel doğrulama raporda.
 */

const mock = vi.hoisted(() => ({
  resetError: null as string | null,
  resetThrow: false,
  resetCalls: [] as Array<{ email: string; opts?: { redirectTo?: string } }>,
  updateError: null as string | null,
  updateCalls: [] as Array<{ password?: string }>,
  session: null as { access_token: string } | null,
}));

vi.mock("./supabase", () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      resetPasswordForEmail: vi.fn(async (email: string, opts?: { redirectTo?: string }) => {
        mock.resetCalls.push({ email, opts });
        if (mock.resetThrow) throw new Error("fetch failed");
        return mock.resetError ? { error: { message: mock.resetError } } : { error: null };
      }),
      updateUser: vi.fn(async (attrs: { password?: string }) => {
        mock.updateCalls.push(attrs);
        return mock.updateError ? { error: { message: mock.updateError } } : { error: null };
      }),
      getSession: vi.fn(async () => ({ data: { session: mock.session }, error: null })),
    },
  },
}));

beforeEach(() => {
  mock.resetError = null;
  mock.resetThrow = false;
  mock.resetCalls = [];
  mock.updateError = null;
  mock.updateCalls = [];
  mock.session = null;
});

describe("şifre yenileme isteği — yönetici ve personel ortak akışı", () => {
  it("geçerli e-posta → genel başarı mesajı; istek /sifre-yenile'ye redirectTo ile gider", async () => {
    const res = await requestPasswordReset("  admin@rehbermax.net  ");
    expect(res.ok).toBe(true);
    expect(res.message).toBe(RESET_SENT_MESSAGE);
    expect(mock.resetCalls).toHaveLength(1);
    expect(mock.resetCalls[0].email).toBe("admin@rehbermax.net"); // trim
    expect(mock.resetCalls[0].opts?.redirectTo?.endsWith("/sifre-yenile")).toBe(true);
  });

  it("bilinmeyen e-posta da aynı genel mesajı alır (hesap enumeration'ı yok)", async () => {
    // GoTrue kayıtlı olmayan e-postada da başarı döner; yanıt yine aynıdır.
    const known = await requestPasswordReset("kayitli@ornek.com");
    const unknown = await requestPasswordReset("hic-kimse@ornek.com");
    expect(known).toEqual(unknown);
    expect(unknown.message).toBe(RESET_SENT_MESSAGE);
  });

  it("geçersiz e-posta biçimi → istek gönderilmez, istemci hatası döner", async () => {
    const res = await requestPasswordReset("eposta-yok");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Geçerli bir e-posta/);
    expect(mock.resetCalls).toHaveLength(0);
  });

  it("hız sınırı → gösterilebilir genel hata (hesap bilgisi sızmaz)", async () => {
    mock.resetError = "For security purposes, you can only request this after 60 seconds.";
    const res = await requestPasswordReset("admin@rehbermax.net");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Çok sık istek/);
  });

  it("diğer sunucu hatası → dürüst genel hata", async () => {
    mock.resetError = "Database error";
    const res = await requestPasswordReset("admin@rehbermax.net");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/gönderilemedi/);
  });

  it("ağ hatası → bağlantı hatası", async () => {
    mock.resetThrow = true;
    const res = await requestPasswordReset("admin@rehbermax.net");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Bağlantı hatası/);
  });
});

describe("yeni şifre belirleme", () => {
  it("şifreler eşleşmiyorsa updateUser hiç çağrılmaz", async () => {
    const res = await setNewPassword("YeniSifre123", "YeniSifre456");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/eşleşmiyor/);
    expect(mock.updateCalls).toHaveLength(0);
  });

  it("boş şifre kabul edilmez", async () => {
    const res = await setNewPassword("", "");
    expect(res.ok).toBe(false);
    expect(mock.updateCalls).toHaveLength(0);
  });

  it("eşleşen şifre → updateUser yalnız password alanını çağırır", async () => {
    const res = await setNewPassword("YeniSifre123", "YeniSifre123");
    expect(res.ok).toBe(true);
    expect(mock.updateCalls).toEqual([{ password: "YeniSifre123" }]);
  });

  it("Supabase uzunluk politikası ihlali → gerçek sınır mesajda görünür", async () => {
    mock.updateError = "Password should be at least 12 characters.";
    const res = await setNewPassword("abc", "abc");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/en az 12 karakter/);
  });

  it("aynı şifre → mevcut şifreden farklı olmalı", async () => {
    mock.updateError = "New password should be different from the old password.";
    const res = await setNewPassword("EskiSifre123", "EskiSifre123");
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/farklı olmalı/);
  });

  it("oturum yok (geçersiz bağlantı) → invalidLink işaretlenir", async () => {
    mock.updateError = "Auth session missing!";
    const res = await setNewPassword("YeniSifre123", "YeniSifre123");
    expect(res.ok).toBe(false);
    expect(res.invalidLink).toBe(true);
  });
});

describe("bağlantı belirteçleri (readRecoveryLink)", () => {
  it("implicit recovery (#access_token + type=recovery) → recovery", () => {
    expect(
      readRecoveryLink("#access_token=abc&refresh_token=def&type=recovery"),
    ).toBe("recovery");
  });

  it("PKCE (?code=) → recovery", () => {
    expect(readRecoveryLink("?code=pkce-bagitreci")).toBe("recovery");
  });

  it("süresi dolmuş bağlantı (error=otp_expired) → expired", () => {
    expect(
      readRecoveryLink("?error=access_denied&error_code=otp_expired&error_description=expired"),
    ).toBe("expired");
  });

  it("error, recovery belirteçlerinden önce kontrol edilir", () => {
    expect(readRecoveryLink("?error=access_denied&code=abc")).toBe("expired");
  });

  it("belirteç yok → none", () => {
    expect(readRecoveryLink("")).toBe("none");
    expect(readRecoveryLink("?utm=abc")).toBe("none");
  });
});

describe("waitForRecoverySession", () => {
  it("oturum hazır → true", async () => {
    mock.session = { access_token: "tok" };
    await expect(waitForRecoverySession(0)).resolves.toBe(true);
  });

  it("oturum yok → zaman aşımında false", async () => {
    await expect(waitForRecoverySession(0)).resolves.toBe(false);
  });
});

describe("recoveryRedirectUrl", () => {
  it("canlı origin yoksa (node/test) bile /sifre-yenile yolunu verir", () => {
    expect(recoveryRedirectUrl().endsWith("/sifre-yenile")).toBe(true);
  });
});
