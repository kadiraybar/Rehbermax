import type { AuthChangeEvent } from "@supabase/supabase-js";
import { DEMO_PASSWORD, demoUsers } from "../data/seed";
import type { AppUser, Role } from "./types";
import { isSupabaseConfigured, supabase } from "./supabase";
import { loadSnapshot, flushNow } from "./dataSource";
import { applySnapshot } from "./repo";

/**
 * OTURUM AKIŞLARI — React dışı çekirdek (auth.tsx yalnızca bağlantı elemanı).
 *
 * Bootstrap, giriş, çıkış ve supabase auth olayları burada yaşar; durum
 * `AuthSink` yazıcılarıyla aktarılır. Böylece akışlar renderer'sız
 * (node/vitest) senaryo testleriyle doğrulanabilir.
 *
 * GÜVENLİK NOTU: yetkilendirme sunucuda RLS ile tasdiklenir; istemcideki rol
 * yalnızca arayüz yönlendirmesi içindir. service_role anahtarı asla istemcide
 * bulunmaz.
 */

const SESSION_KEY = "firma-rehberi.session.v1";
export { SESSION_KEY };

interface Session {
  userId: string;
}

/**
 * Panel açılış fazı. Supabase modunda oturum + panel görüntüsü tamamlanana
 * kadar "booting"; yalnız paneller bu fazi bekler (kamu sayfaları
 * `publicReady`'ye bakar).
 */
export type AuthPhase = "booting" | "ready" | "error";

/** AuthProvider'ın durum yazıcıları — akışlar React'ten bağımsızdır. */
export interface AuthSink {
  setUser: (u: AppUser | null) => void;
  setPhase: (p: AuthPhase) => void;
  setBootError: (m: string | null) => void;
  setPublicReady: (v: boolean) => void;
  /** Son yansıtılan değer (setState beklemeksizin). */
  getUser: () => AppUser | null;
  getPhase: () => AuthPhase;
}

export interface LoginResult {
  ok: boolean;
  error?: string;
  role?: Role;
}

/* ---------- Supabase yardımcıları ---------- */

type ProfileRow = { full_name: string; role: string; sales_rep_id: string | null };

const PROFILE_COLS = "full_name, role, sales_rep_id";

function friendlyAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes("invalid login credentials")) return "E-posta veya şifre hatalı.";
  if (m.includes("email not confirmed")) return "E-posta adresi henüz doğrulanmamış.";
  if (m.includes("too many requests") || m.includes("rate limit"))
    return "Çok fazla deneme; lütfen bir süre sonra tekrar deneyin.";
  if (m.includes("fetch") || m.includes("network")) return "Ağ hatası; bağlantınızı kontrol edin.";
  return message;
}

/** Telefonu karşılaştırma anahtarına indirger; importLib phoneKey ile aynı. */
function phoneKey(raw: string): string {
  let digits = (raw ?? "").replace(/\D/g, "");
  if (digits.startsWith("00")) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith("90")) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith("0")) digits = digits.slice(1);
  return digits;
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/**
 * auth.users oturumunu profiles satırına haritalar. Profil yoksa (ilk giriş)
 * RLS "self insert temsilci" politikasıyla kendi satırını açar; admin daha
 * sonra SQL ile role='admin' yapar ve rep bağlar.
 */
async function profileToUser(): Promise<AppUser | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getUser();
  if (error || !data?.user) return null;
  const u = data.user;

  const got = await supabase.from("profiles").select(PROFILE_COLS).eq("id", u.id).maybeSingle();
  if (got.error) throw new Error(`Profil okunamadı: ${got.error.message}`);
  let prof = (got.data as ProfileRow | null) ?? null;

  if (!prof) {
    const ins = await supabase
      .from("profiles")
      .insert({
        id: u.id,
        full_name: (u.email ?? "").split("@")[0],
        role: "temsilci",
        sales_rep_id: null,
      })
      .select(PROFILE_COLS)
      .single();
    if (ins.error) throw new Error(`Profil oluşturulamadı: ${ins.error.message}`);
    prof = ins.data as ProfileRow;
  }

  const role: Role = prof.role === "admin" ? "admin" : "temsilci";
  return {
    id: u.id,
    name: prof.full_name?.trim() || (u.email ?? "").split("@")[0],
    email: u.email ?? "",
    role,
    repId: prof.sales_rep_id ?? undefined,
  };
}

/**
 * Kamu (anon) görüntü: yalnız yayımlanmış firmalar, kategoriler, şehirler ve
 * sayfa ayarları. Kişisel/parasal tablolar hiç sorgulanmaz (bkz.
 * ANON_PUBLIC_TABLES). Bu görüntü HİÇBİR panel verisini beklemez; toplu
 * bağlantı hatasında fırlatır (BootGate "Yeniden dene"), kısmi hatada
 * `loadSnapshot` yutar.
 */
async function hydratePublic(): Promise<void> {
  const { db } = await loadSnapshot({ scope: "anon" });
  applySnapshot(db);
}

/**
 * Oturumun RLS yetkisine göre tüm tabloları okuyup repo'ya devreder.
 *
 * 0018 sayaç tablolarına yalnız `authenticated` rolünün SELECT hakkı vardır
 * (anon/public tamamen revoke). Anon görüntüde bu iki tablo SORULMAZ; aksi
 * halde `permission denied for table company_engagement_counters` (42501)
 * tek hatası tüm görüntüyü düşürür ve kamu sitesi açılamaz.
 */
async function hydrateFromSupabase(user: AppUser | null): Promise<void> {
  const { db } = await loadSnapshot({ includeEngagement: user?.role === "admin" });
  applySnapshot(db);
}

/**
 * Giriş/başarı geçişi: kapılar (panel `phase`, kamu `publicReady`) yenilemesiz
 * açılır. Boot hatasından sonra yapılan giriş böylece sayfayı kurtarır.
 */
function markSessionReady(sink: AuthSink, u: AppUser): void {
  sink.setUser(u);
  sink.setBootError(null);
  sink.setPhase("ready");
  sink.setPublicReady(true);
}

/**
 * Callback DIŞINA ertelenen iş. supabase-js auth olayı callback'i kilitliyken
 * aynı istemciden sorgu (getUser/from/rpc) DEADLOCK üretir — ağ işi her zaman
 * setTimeout ile sonraki makara/oturuma bırakılır.
 */
function defer(task: () => void): void {
  setTimeout(task, 0);
}

/* ---------- Bootstrap (iki adım, ayrı kapılar) ---------- */

/**
 * Supabase modunda açılış:
 *  1. Kamu görüntüsü (5 tablo): kamu sayfaları yalnız bunu bekler.
 *     Kısmi hata yutulur, toplu hata fırlatılır → kritik: boot hatası.
 *  2. Oturum + panel görüntüsü: yalnız paneller `phase`'i bekler.
 *     Kritik hata → "Yeniden dene" ekranı (kamu sitesi etkilenmez).
 *
 * `isAlive`: provider unmount olduğunda geç yazım engellenir.
 */
export async function runBootstrap(sink: AuthSink, isAlive: () => boolean): Promise<void> {
  try {
    await hydratePublic();
    if (!isAlive()) return;
    sink.setPublicReady(true);
  } catch (e) {
    if (!isAlive()) return;
    // Bu sırada giriş tamamlanmışsa boot hatası başarı durumunu ezmesin.
    if (sink.getPhase() === "ready") return;
    sink.setBootError(errText(e));
    sink.setPhase("error");
    return;
  }

  try {
    const u = await profileToUser();
    if (u) await hydrateFromSupabase(u);
    if (!isAlive()) return;
    sink.setUser(u);
    sink.setPhase("ready");
  } catch (e) {
    if (!isAlive()) return;
    if (sink.getPhase() === "ready") return;
    sink.setBootError(errText(e));
    sink.setPhase("error");
  }
}

/* ---------- Giriş ---------- */

export async function runLogin(
  sink: AuthSink,
  identifier: string,
  password: string,
): Promise<LoginResult> {
  const value = identifier.trim();
  const isEmail = value.includes("@");
  if (!isEmail && phoneKey(value).length < 10) {
    return { ok: false, error: "Geçerli bir e-posta veya telefon numarası girin." };
  }
  if (!isSupabaseConfigured || !supabase) {
    if (!isEmail) return { ok: false, error: "Demo modda telefonla giriş yoktur; e-posta kullanın." };
    const found = demoUsers().find((u) => u.email.toLowerCase() === value.toLowerCase());
    if (!found) return { ok: false, error: "Bu e-posta kayıtlı değil. Demo hesapları deneyin." };
    if (password !== DEMO_PASSWORD) return { ok: false, error: "Şifre hatalı (demo şifresi: demo)" };
    localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: found.id } satisfies Session));
    sink.setUser(found);
    return { ok: true, role: found.role };
  }
  try {
    if (isEmail) {
      const { error } = await supabase.auth.signInWithPassword({ email: value, password });
      if (error) return { ok: false, error: friendlyAuthError(error.message) };
    } else {
      // Telefon → e-posta eşleştirmesi ve şifre doğrulaması sunucuda yapılır;
      // yalnızca oturum tokenları döner (SMS/OTP gerekmez).
      const res = await fetch("/api/phone-login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: value, password }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        message?: string;
        access_token?: string;
        refresh_token?: string;
      };
      if (!res.ok || !payload.access_token || !payload.refresh_token) {
        return { ok: false, error: payload.message || "Telefon veya şifre hatalı." };
      }
      const { error } = await supabase.auth.setSession({
        access_token: payload.access_token,
        refresh_token: payload.refresh_token,
      });
      if (error) return { ok: false, error: "Oturum açılamadı; tekrar deneyin." };
    }
    const u = await profileToUser();
    if (!u) return { ok: false, error: "Oturum açıldı ancak profil bilgisi alınamadı." };
    await flushNow(); // giriş öncesi bekleyen yazım varsa önce sunucuya gitsin
    await hydrateFromSupabase(u); // rolün RLS yetkisinde tam görüntü
    markSessionReady(sink, u); // R3: boot hatası sonrası giriş yenilemesiz açılır
    return { ok: true, role: u.role };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Giriş başarısız." };
  }
}

/* ---------- Çıkış ---------- */

export async function runLogout(sink: AuthSink): Promise<void> {
  if (!isSupabaseConfigured || !supabase) {
    localStorage.removeItem(SESSION_KEY);
    sink.setUser(null);
    return;
  }
  try {
    await flushNow(); // çıkış öncesi bekleyen farkı gönder; hata banner'da görünür
  } catch {
    /* yazım başarısız olsa da çıkış engellenmez (veri bellekte kalır) */
  }
  await supabase.auth.signOut();
  sink.setUser(null);
  try {
    await hydratePublic(); // anonim (kamu) görüntüye dön
  } catch {
    /* anonim yeniden yükleme başarısızsa mevcut görüntü kalır */
  }
}

/* ---------- Auth olayları (SIGNED_OUT / TOKEN_REFRESHED / ...) ---------- */

/**
 * Oturum olaylarını güvenli şekilde işler (R4):
 *  * SIGNED_OUT → kullanıcı anında temizlenir; panel verisi anon görüntüye
 *    düşürülür (ağ işi ertelenir).
 *  * TOKEN_REFRESHED / USER_UPDATED / SIGNED_IN → profil yeniden okunur;
 *    rol veya rep değiştiyse (ya da ilk oturum) tam görüntü yeniden kurulur.
 *  * HİÇBİR iş callback içinde senkron yapılmaz: supabase-js kilidi içinde
 *    sorgu deadlock üretir; tüm ağ işi `defer` ile dışarı alınır.
 *  * Okuma hatası yutulur: mevcut kullanıcı ve görüntü korunur (yeniden
 *    dene kartı yalnız gerçek boot hatasında görünür).
 */
export function createAuthEventHandler(sink: AuthSink): (event: AuthChangeEvent) => void {
  return (event: AuthChangeEvent): void => {
    if (event === "SIGNED_OUT") {
      sink.setUser(null);
      defer(() => {
        hydratePublic().catch(() => {});
      });
      return;
    }
    if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
      defer(() => {
        void refreshProfile(sink);
      });
    }
  };
}

/** Profil yeniden okuması; rol/rep değiştiyse panel görüntüsünü de yeniler. */
async function refreshProfile(sink: AuthSink): Promise<void> {
  try {
    const u = await profileToUser();
    if (!u) return; // oturum yok (ör. peş peşe SIGNED_OUT)
    const prev = sink.getUser();
    const sessionChanged = !prev || prev.role !== u.role || prev.repId !== u.repId;
    if (!sessionChanged) {
      sink.setUser(u); // aynı rol: yalnız ad/rep gibi alanlar güncellenir
      return;
    }
    await hydrateFromSupabase(u); // yeni yetki/ilk oturum: tam panel görüntüsü
    markSessionReady(sink, u); // kapılar yenilemesiz açılır (boot hatası kurtarımı)
  } catch {
    /* ertelenmiş görev: hata yutulur, mevcut kullanıcı ve görüntü korunur */
  }
}
