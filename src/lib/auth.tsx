import { createContext, startTransition, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { demoUsers } from "../data/seed";
import type { AppUser, Role } from "./types";
import { isSupabaseConfigured, supabase } from "./supabase";
import {
  SESSION_KEY,
  createAuthEventHandler,
  runBootstrap,
  runLogin,
  runLogout,
} from "./authFlow";
import type { AuthPhase, AuthSink } from "./authFlow";

/**
 * OTURUM KATMANI — React bağlantı elemanı.
 *
 * Bootstrap/giriş/çıkış/auth olayları `authFlow.ts` içinde yaşar (React dışı,
 * senaryo testleriyle doğrulanır); bu dosyalık yalnız durum saklar ve
 * `AuthSink` yazıcılarını akışlara bağlar.
 *
 * DEMO MOD (Supabase yapılandırılmamış): önceden tanımlı örnek hesaplar +
 * "demo" parolası. Oturum yalnızca tarayıcı hafızasındadır; yetki sınırı
 * arayüzde uygulanır.
 *
 * SUPABASE MOD (.env dolu): gerçek Auth — signInWithPassword + profiles
 * tablosundaki rol haritası (1-1 auth.users; admin biri tarafından SQL ile
 * yükseltilir). Rol doğrulanınca panel kabuğu açılır; çekirdek ve sayfa
 * verileri RouteDataGate tarafından birlikte alınır.
 *
 * GÜVENLİK NOTU: yetkilendirme sunucuda RLS ile tasdiklenir; istemcideki rol
 * yalnızca arayüz yönlendirmesi içindir. service_role anahtarı asla istemcide
 * bulunmaz.
 */

export type { AuthPhase };

interface Session {
  userId: string;
}

export interface AuthState {
  user: AppUser | null;
  phase: AuthPhase;
  bootError: string | null;
  /**
   * Kamu (anon) görüntüsü hazır mı. Kamu sayfaları yalnız bunu bekler;
   * panel verisi (`phase`) onları beklemez.
   */
  publicReady: boolean;
  login: (
    identifier: string,
    password: string,
  ) => Promise<{ ok: boolean; error?: string; role?: Role }>;
  logout: () => Promise<void>;
  isAdmin: boolean;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(() => {
    if (isSupabaseConfigured) return null; // bootstrap effect doldurur
    try {
      const raw = localStorage.getItem(SESSION_KEY);
      if (!raw) return null;
      const session = JSON.parse(raw) as Session;
      return demoUsers().find((u) => u.id === session.userId) ?? null;
    } catch {
      return null;
    }
  });
  const [phase, setPhase] = useState<AuthPhase>(isSupabaseConfigured ? "booting" : "ready");
  const [bootError, setBootError] = useState<string | null>(null);
  /*
   * Kamu sayfaları panel verisini beklemez: demo modda (Supabase yok)
   * zaten yerel veri hazırdır; canlı modda bootstrap 1. adımda doldurur.
   */
  const [publicReady, setPublicReady] = useState<boolean>(!isSupabaseConfigured);

  /*
   * Yansıtılan durum aynası: akışlar setState beklemeksizin son değeri okur
   * (ör. boot hatası ile eşzamanlı giriş çakışmasında fase yarışı).
   */
  const userRef = useRef<AppUser | null>(null);
  const phaseRef = useRef<AuthPhase>(phase);

  const sink = useMemo<AuthSink>(
    () => ({
      setUser: (u) => {
        userRef.current = u;
        setUser(u);
      },
      setPhase: (p) => {
        phaseRef.current = p;
        if (p === "ready") startTransition(() => setPhase(p));
        else setPhase(p);
      },
      setBootError,
      setPublicReady: (ready) => {
        if (ready) startTransition(() => setPublicReady(true));
        else setPublicReady(false);
      },
      getUser: () => userRef.current,
      getPhase: () => phaseRef.current,
    }),
    [],
  );

  /*
   * Bootstrap — İKİ ADIM, ayrı kapılar (authFlow.runBootstrap):
   *  1. Kamu görüntüsü (5 tablo): kamu sayfaları yalnız bunu bekler.
   *     Panel verisi burada beklemez; kısmi hata yutulur, toplu hata fırlatılır.
   *  2. Profil doğrulaması: paneller yalnız rol bilgisi gelene kadar
   *     `phase`'i bekler; sayfa verisi RouteDataGate'de yüklenir.
   */
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let alive = true;
    void runBootstrap(sink, () => alive);
    return () => {
      alive = false;
    };
  }, [sink]);

  /*
   * Oturum olayları (R4): başka sekmede çıkış, token yenileme, rol değişimi.
   * Ağ işi akış içinde callback dışına ertelenir (deadlock koruması).
   */
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;
    const { data: sub } = supabase.auth.onAuthStateChange(createAuthEventHandler(sink));
    return () => {
      sub.subscription.unsubscribe();
    };
  }, [sink]);

  const login = useCallback(
    (identifier: string, password: string) => runLogin(sink, identifier, password),
    [sink],
  );

  const logout = useCallback(() => runLogout(sink), [sink]);

  useEffect(() => {
    if (isSupabaseConfigured) return; // üretimde oturum Supabase tarafından taşınır
    // Oturum değişince diğer sekmeleri uyumlu tut (yalnız demo mod)
    const onStorage = (e: StorageEvent) => {
      if (e.key === SESSION_KEY) {
        try {
          const session = e.newValue ? (JSON.parse(e.newValue) as Session) : null;
          setUser(session ? (demoUsers().find((u) => u.id === session.userId) ?? null) : null);
        } catch {
          /* yoksay */
        }
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const value = useMemo<AuthState>(
    () => ({ user, phase, bootError, publicReady, login, logout, isAdmin: user?.role === "admin" }),
    [user, phase, bootError, publicReady, login, logout],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth, AuthProvider içinde kullanılmalıdır.");
  return ctx;
}

/** Oturum kuralına göre panellerin actor bilgisi */
export function useActor(): { userId?: string; role: Role | "sistem"; repId?: string } {
  const { user } = useAuth();
  if (!user) return { role: "sistem" };
  return { userId: user.id, role: user.role, repId: user.repId };
}
