import { isSupabaseConfigured, supabase } from "./supabase";

/**
 * ŞİFRE YENİLEME AKIŞLARI — React dışı çekirdek (sayfalar yalnız arayüzü kurar).
 *
 * Supabase Auth'ın kendi mekanizması kullanılır:
 *  1. `resetPasswordForEmail` → e-postadaki bağlantı `/sifre-yenile`'ye
 *     yönlendirir (`redirectTo`, mevcut origin ile localhost testini de kapsar).
 *  2. Sayfa, supabase-js'in URL oturumunu (implicit `#access_token` ya da
 *     PKCE `?code=`) takas etmesini `waitForRecoverySession` ile bekler.
 *  3. `updateUser({ password })` yeni şifreyi uygular.
 *
 * GÜVENLİK:
 *  - Yalnız ANON/PUBLISHABLE anahtar kullanılır; service_role istemcide yoktur.
 *  - İstek sonucu hesap varlığını ele vermez: kayıtlı olmayan e-posta da dahil
 *    her yol aynı genel mesaja bağlanır (hesap enumeration'ı yok).
 *  - Telefonla giriş yapan personel aynı akıştadır: telefon–e-posta
 *    eşleştirmesi sunucuda (phone-login) yapılır, tahmin yürütülmez; bu
 *    dosyada rol veya telefon bilgisine hiç bakılmaz.
 */

/** Başarı mesajı — kayıt durumundan bağımsız olarak HER ZAMAN aynı gösterilir. */
export const RESET_SENT_MESSAGE =
  "Eğer bu e-posta kayıtlıysa, şifre yenileme bağlantısı gönderildi. " +
  "Bağlantı birkaç dakika içinde ulaşmazsa spam kutunuzu kontrol edin veya " +
  "bir süre sonra tekrar deneyin.";

export interface RequestResetResult {
  ok: boolean;
  /** Yalnız `ok: true` — genel bilgilendirme metni. */
  message?: string;
  /** Yalnız `ok: false` — gösterilebilir, hesap varlığını ele vermeyen hata. */
  error?: string;
}

export interface SetPasswordResult {
  ok: boolean;
  error?: string;
  /** true → bağlantı geçersiz/süresi dolmuş; kullanıcıya yeniden iste seçeneği sun. */
  invalidLink?: boolean;
}

/** Şifre yenileme bağlantısının dönmesi gereken yol (localhost dahil canlı origin). */
export function recoveryRedirectUrl(): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return `${origin}/sifre-yenile`;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Şifre yenileme e-postası iste — sonuç hesap varlığını ASLA açığa vurmaz.
 * Bilinmeyen e-posta dahil sunucu başarı döner (GoTrue davranışı); hata
 * yolları da yalnız genel/teknik mesaja bağlanır.
 */
export async function requestPasswordReset(email: string): Promise<RequestResetResult> {
  const value = email.trim();
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: "Demo modda şifre yenileme yoktur; demo şifresi: demo." };
  }
  // Sözdizimi denetimi hesap hakkında bilgi vermez — istemcide yapılır.
  if (!EMAIL_RE.test(value)) {
    return { ok: false, error: "Geçerli bir e-posta adresi girin." };
  }
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(value, {
      redirectTo: recoveryRedirectUrl(),
    });
    if (!error) return { ok: true, message: RESET_SENT_MESSAGE };
    const m = error.message.toLowerCase();
    // Hız sınırı: hesap varlığını ele vermez, gösterilebilir.
    if (m.includes("rate") || m.includes("too many") || m.includes("second") || m.includes("over_")) {
      return { ok: false, error: "Çok sık istek gönderdiniz; lütfen bir süre sonra tekrar deneyin." };
    }
    // Diğer sunucu hataları: dürüst ama genel.
    return { ok: false, error: "E-posta gönderilemedi; lütfen tekrar deneyin." };
  } catch {
    return { ok: false, error: "Bağlantı hatası; bağlantınızı kontrol edip tekrar deneyin." };
  }
}

/**
 * Yeni şifreyi uygula (recovery oturumu açıkken `updateUser`).
 * Eşleşme/boşluk denetimi çağrı ÖNCESİ yapılır; uzunluk/güç politikası
 * Supabase tarafında uygulanır, hatası dostça metne çevrilir.
 */
export async function setNewPassword(password: string, confirm: string): Promise<SetPasswordResult> {
  if (!password || password !== confirm) {
    return { ok: false, error: password ? "Şifreler eşleşmiyor." : "Yeni şifre boş olamaz." };
  }
  if (!isSupabaseConfigured || !supabase) {
    return { ok: false, error: "Demo modda şifre yenileme yoktur; demo şifresi: demo." };
  }
  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (!error) return { ok: true };
    const m = error.message.toLowerCase();
    if (m.includes("session missing") || m.includes("no session")) {
      return {
        ok: false,
        error: "Oturum doğrulaması bulunamadı; bağlantı geçersiz veya süresi dolmuş olabilir.",
        invalidLink: true,
      };
    }
    if (m.includes("password should be at least")) {
      const n = error.message.match(/\d+/)?.[0] ?? "6";
      return { ok: false, error: `Şifre en az ${n} karakter olmalı.` };
    }
    if (m.includes("different from the old")) {
      return { ok: false, error: "Yeni şifre mevcut şifreden farklı olmalı." };
    }
    if (m.includes("weak") || m.includes("breached")) {
      return { ok: false, error: "Şifre çok kolay tahmin edilebilir; daha güçlü bir şifre seçin." };
    }
    return { ok: false, error: "Şifre güncellenemedi; lütfen tekrar deneyin." };
  } catch {
    return { ok: false, error: "Bağlantı hatası; bağlantınızı kontrol edip tekrar deneyin." };
  }
}

/**
 * Bağlantı belirteçlerini sınıflandır (search + hash birlikte verilir).
 *  - "recovery": oturum takası için yeterli belirteç var (implicit veya PKCE).
 *  - "expired":  GoTrue hata yönlendirmesi (ör. `error=access_denied&error_code=otp_expired`).
 *  - "none":     belirteç yok — geçersiz/açık ziyaret.
 */
export type RecoveryLinkState = "recovery" | "expired" | "none";

export function readRecoveryLink(indicators: string): RecoveryLinkState {
  if (!indicators) return "none";
  if (/(?:[?&#])error=/.test(indicators)) return "expired";
  if (
    indicators.includes("type=recovery") ||
    indicators.includes("access_token=") ||
   /(?:[?&#])code=/.test(indicators)
  ) {
    return "recovery";
  }
  return "none";
}

/**
 * supabase-js'in URL oturum takasını bekle. recovery belirteci varken takas
 * sayfa açılırken sürüyor olabilir; oturum gelene kadar kısaca yoklar.
 */
export async function waitForRecoverySession(timeoutMs = 5000): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return false;
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { data } = await supabase.auth.getSession();
    if (data.session) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
}
