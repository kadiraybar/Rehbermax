import type { AuthChangeEvent } from "@supabase/supabase-js";
import { DEMO_PASSWORD, demoUsers } from "../data/seed";
import type { AppUser, Role } from "./types";
import { isSupabaseConfigured, supabase } from "./supabase";
import { loadSnapshot, flushNow, PANEL_CORE_TABLES, SESSION_CORE_TABLES } from "./dataSource";
import { applySnapshot, applyCoreSnapshot, missingTables } from "./repo";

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
 * Panel açılış fazı. Supabase modunda profil/rol doğrulanana kadar
 * "booting"; sayfa verisini RouteDataGate ayrıca yükler.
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
  /*
   * Kamu açılışı yalnız küçük tabloları (kategori/il/ilçe/ayar) okur.
   * Firma tablosu artık indirilmez: kamu listesi, arama, detay ve ana sayfa
   * vitrini `catalog.ts` üzerinden sunucu taraflı ve sayfalı çalışır.
   * Böylece açılış maliyeti firma sayısından bağımsız kalır.
   *
   * `applySnapshot(db, tables)` cache'i TAMEN bu görüntüyle yeniden kurar:
   * - ilk boot'ta cache henüz yoktur,
   * - çıkışta panel tabloları (firma/aday/parasal) boşaltılır — eski oturum
   *   verisi yeni oturumda görünmez.
   * Yüklü küme yalnız bu tablolar; oturum çekirdeği eksiklerini tamamlar.
   */
  const { db, tables } = await loadSnapshot({ scope: "anon", includeCompanies: false });
  applySnapshot(db, tables);
}

/**
 * Oturum çekirdeğini login ve yetki değişiminde tazeler. İlk sayfa açılışı
 * bu fonksiyonu beklemez; çekirdek + rota tablolarını RouteDataGate birlikte
 * ister.
 *
 * Rol duyarlı tablolar (`SESSION_CORE_TABLES`) HER ZAMAN tazelenir — girişte
 * ve rol değişikliğinde RLS kapsamı değişmiştir. Katalog + ayarlar rol
 * bağımsızdır: anon açılıştan gelir, yalnız eksikse (anon okuma hatası)
 * tamamlanır — mükerrer indirme yoktur.
 *
 * Çekirdek dışı her şey `applyCoreSnapshot` ile boşaltılır: eski rolün RLS
 * filtresiyle dolu satırlar yeni rolde taşınmaz (yetki/RLS değişmez).
 */
async function hydrateFromSupabase(): Promise<void> {
  const want = [...new Set([...missingTables(PANEL_CORE_TABLES), ...SESSION_CORE_TABLES])];
  const { db, tables } = await loadSnapshot({ tables: want });
  applyCoreSnapshot(db, tables);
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
 *  1. Kamu görüntüsü (5 tablo) ve profil okuması PARALEL başlar — biri
 *     diğerinin ağını beklemez (~0,5 sn kazanım). `publicReady` kamu
 *     görüntüsü biter bitmez set edilir; `phase=ready` HER İKİSİ de
 *     başarılıysa set edilir (kamu görüntüsü hatasında panel açılmaz,
 *     profil sonucu uygulanmaz). `hydratePublic` → `applySnapshot` cache'i
 *     tümüyle yeniden kurduğu için panel verisi ondan ÖNCE başlamaz.
 *  2. Profil okununca panel kabuğu açılır. İlk rota kendi çekirdek ve ek
 *     tablolarını RouteDataGate üzerinden TEK turda yükler; tüm panel
 *     görüntüsünü kabuk açılmadan beklemeyiz.
 *
 * `isAlive`: provider unmount olduğunda geç yazım engellenir.
 */
export async function runBootstrap(sink: AuthSink, isAlive: () => boolean): Promise<void> {
  // Paralel başlat: profil okuması kamu görüntüsünü beklemez.
  const profileP = profileToUser();
  // Olası ret baştan yutulur — kamu görüntüsü hatasında sonuç uygulanmaz
  // ama yakalama yolu (aşağıdaki await) aynı hatayı görür.
  profileP.catch(() => undefined);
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
    const u = await profileP;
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
      if (!res.ok) {
        const message =
          payload.message ||
          (res.status === 429
            ? "Çok fazla deneme. Lütfen biraz sonra tekrar deneyin."
            : res.status >= 500
              ? "Giriş servisi şu an yanıt vermiyor. Lütfen biraz sonra tekrar deneyin."
              : "Telefon veya şifre hatalı.");
        return { ok: false, error: message };
      }
      if (!payload.access_token || !payload.refresh_token) {
        return {
          ok: false,
          error: "Giriş servisi şu an yanıt vermiyor. Lütfen biraz sonra tekrar deneyin.",
        };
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
    await hydrateFromSupabase(); // rolün RLS yetkisinde çekirdek taze görüntü
    markSessionReady(sink, u); // R3: boot hatası sonrası giriş yenilemesiz açılır
    return { ok: true, role: u.role };
  } catch (e) {
    const message = e instanceof Error ? e.message : "";
    if (/fetch|network/i.test(message)) {
      return { ok: false, error: "Ağ hatası; bağlantınızı kontrol edin." };
    }
    return { ok: false, error: message || "Giriş başarısız." };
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
    await hydrateFromSupabase(); // yeni yetki/ilk oturum: çekirdek taze görüntü
    markSessionReady(sink, u); // kapılar yenilemesiz açılır (boot hatası kurtarımı)
  } catch {
    /* ertelenmiş görev: hata yutulur, mevcut kullanıcı ve görüntü korunur */
  }
}
