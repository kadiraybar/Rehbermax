import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AppUser } from "./types";
import { createAuthEventHandler, runBootstrap, runLogin, runLogout } from "./authFlow";
import type { AuthPhase, AuthSink } from "./authFlow";
import { PANEL_CORE_TABLES } from "./dataSource";

/**
 * OTURUM SENARYOLARI — R3 (boot hatasından sonra giriş) + R4 (auth olayları).
 *
 * Supabase istemcisi, veri kaynağı ve repo SAHTE kurulur. Beklenen davranış:
 *  - bootstrap kritik hatası → phase=error, kamu kapısı kapalı,
 *  - hatadan sonra başarılı giriş → phase=ready, publicReady=true, bootError
 *    temizlenir (sayfa yenilemeden açılır),
 *  - SIGNED_OUT → kullanıcı senkron temizlenir, ANON görüntüye düşüş
 *    ertelenir (callback içinde ağ YOK → deadlock koruması),
 *  - TOKEN_REFRESHED / SIGNED_IN → profil yeniden okunur; rol değiştiyse
 *    tam panel görüntüsü yeniden kurulur.
 */
const mock = vi.hoisted(() => ({
  authUser: { id: "u-1", email: "admin@x.com" } as { id: string; email: string } | null,
  getUserError: null as string | null,
  getUserCalls: 0,
  signInError: null as string | null,
  signOutCalls: 0,
  profile: { full_name: "Admin", role: "admin", sales_rep_id: null } as {
    full_name: string;
    role: string;
    sales_rep_id: string | null;
  } | null,
  snapshotCalls: [] as Array<Record<string, unknown>>,
  snapshotError: null as string | null,
  /** Varsa `loadSnapshot` bu kapıdan geçer — paralellik sınaması için. */
  snapshotGate: null as Promise<void> | null,
  flushCalls: 0,
  flushError: null as string | null,
  events: [] as Array<(event: string) => void>,
}));

vi.mock("./supabase", () => ({
  isSupabaseConfigured: true,
  supabase: {
    auth: {
      getUser: async () => {
        mock.getUserCalls++;
        return mock.getUserError
          ? { data: { user: null }, error: { message: mock.getUserError } }
          : { data: { user: mock.authUser }, error: null };
      },
      signInWithPassword: async () =>
        mock.signInError ? { error: { message: mock.signInError } } : { error: null },
      setSession: async () => ({ error: null }),
      signOut: async () => {
        mock.signOutCalls++;
        return { error: null };
      },
      onAuthStateChange: (cb: (event: string) => void) => {
        mock.events.push(cb);
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
    from: () => ({
      select: () => ({
        eq: () => ({ maybeSingle: async () => ({ data: mock.profile, error: null }) }),
        insert: () => ({
          select: () => ({ single: async () => ({ data: mock.profile, error: null }) }),
        }),
      }),
    }),
  },
}));

vi.mock("./dataSource", () => ({
  PANEL_CORE_TABLES: [
    "categories",
    "cities",
    "city_districts",
    "companies",
    "leads",
    "app_settings",
    "sales_reps",
  ],
  SESSION_CORE_TABLES: ["companies", "leads", "sales_reps"],
  loadSnapshot: vi.fn(async (opts?: Record<string, unknown>) => {
    mock.snapshotCalls.push(opts ?? {});
    if (mock.snapshotGate) await mock.snapshotGate;
    if (mock.snapshotError) throw new Error(mock.snapshotError);
    return {
      db: { seq: mock.snapshotCalls.length },
      tables: (opts?.tables as string[] | undefined) ?? ["*"],
    };
  }),
  flushNow: vi.fn(async () => {
    mock.flushCalls++;
    if (mock.flushError) throw new Error(mock.flushError);
  }),
}));

vi.mock("./repo", () => ({
  applySnapshot: vi.fn(),
  applyCoreSnapshot: vi.fn(),
  // Hiçbir tablo yüklü değilmiş gibi davran: oturum çekirdeği her zaman sorulur.
  missingTables: vi.fn((tables: readonly string[]) => [...tables]),
}));

const admin: AppUser = { id: "u-1", name: "Admin", email: "admin@x.com", role: "admin" };
const rep: AppUser = {
  id: "u-2",
  name: "Ayşe",
  email: "ayse@x.com",
  role: "temsilci",
  repId: "r-1",
};

function makeSink(phase: AuthPhase = "booting") {
  const state = {
    user: null as AppUser | null,
    phase,
    bootError: null as string | null,
    publicReady: false,
  };
  const sink: AuthSink = {
    setUser: (u) => {
      state.user = u;
    },
    setPhase: (p) => {
      state.phase = p;
    },
    setBootError: (m) => {
      state.bootError = m;
    },
    setPublicReady: (v) => {
      state.publicReady = v;
    },
    getUser: () => state.user,
    getPhase: () => state.phase,
  };
  return { state, sink };
}

/** `defer(setTimeout 0)` ile ertelenen işin çalışması için makara. */
const tick = () => new Promise((r) => setTimeout(r, 5));

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  mock.authUser = { id: "u-1", email: "admin@x.com" };
  mock.getUserError = null;
  mock.getUserCalls = 0;
  mock.signInError = null;
  mock.signOutCalls = 0;
  mock.profile = { full_name: "Admin", role: "admin", sales_rep_id: null };
  mock.snapshotCalls = [];
  mock.snapshotError = null;
  mock.snapshotGate = null;
  mock.flushCalls = 0;
  mock.flushError = null;
  mock.events = [];
});

describe("bootstrap (runBootstrap)", () => {
  it("başarılı: profil okununca panel kapısı açılır, rota verisi sonra gelir", async () => {
    const { state, sink } = makeSink();
    await runBootstrap(sink, () => true);
    expect(state.publicReady).toBe(true);
    expect(state.phase).toBe("ready");
    expect(state.user?.role).toBe("admin");
    // Kamu açılışı firma tablosunu indirmez (katalog sunucu taraflı sayfalanır).
    expect(mock.snapshotCalls[0]).toEqual({ scope: "anon", includeCompanies: false });
    // Bootstrap panel tablolarını indirmeyi beklemez; RouteDataGate ilk
    // panel rotasının çekirdek ve ek verilerini birlikte yükler.
    expect(mock.snapshotCalls).toHaveLength(1);
  });

  it("kamu görüntüsü kritik hatası → phase=error; paralel profil sonucu uygulanmaz", async () => {
    mock.snapshotError = "ağ yok";
    const { state, sink } = makeSink();
    await runBootstrap(sink, () => true);
    expect(state.phase).toBe("error");
    expect(state.publicReady).toBe(false);
    expect(state.bootError).toMatch(/ağ yok/);
    expect(mock.snapshotCalls).toHaveLength(1);
    // B: profil okuması paralel başlar ama kamu görüntüsü hatasında
    // sonuç uygulanmaz — panel kapısı açılmaz, kullanıcı set edilmez.
    expect(mock.getUserCalls).toBe(1);
    expect(state.user).toBeNull();
  });

  it("profil okuması kamu görüntüsünü beklemez (paralel — B)", async () => {
    let releasePublic: () => void = () => {};
    mock.snapshotGate = new Promise<void>((resolve) => {
      releasePublic = resolve;
    });
    const { state, sink } = makeSink();
    const boot = runBootstrap(sink, () => true);
    await tick();
    // Kamu görüntüsü hâlâ kapalıyken profil okuması çoktan başladı.
    expect(mock.getUserCalls).toBe(1);
    expect(state.publicReady).toBe(false);
    expect(state.phase).toBe("booting");
    releasePublic();
    await boot;
    expect(state.publicReady).toBe(true);
    expect(state.phase).toBe("ready");
    expect(state.user?.role).toBe("admin");
  });

  it("unmount sonrası yazım yapılmaz (isAlive=false)", async () => {
    mock.snapshotError = "ağ yok";
    const { state, sink } = makeSink();
    await runBootstrap(sink, () => false);
    expect(state.phase).toBe("booting"); // hiç güncellenmedi
    expect(state.bootError).toBeNull();
  });
});

describe("R3 — boot hatasından sonra giriş", () => {
  it("phase=error iken başarılı giriş kapıları yenilemesiz açar", async () => {
    mock.snapshotError = "ağ yok";
    const { state, sink } = makeSink();
    await runBootstrap(sink, () => true); // boot hatası
    expect(state.phase).toBe("error");

    mock.snapshotError = null; // ağ düzeldi
    const res = await runLogin(sink, "admin@x.com", "şifre");
    expect(res.ok).toBe(true);
    expect(res.role).toBe("admin");
    expect(state.phase).toBe("ready");
    expect(state.publicReady).toBe(true);
    expect(state.bootError).toBeNull();
    expect(state.user?.role).toBe("admin");
    // sıralama: önce bekleyen yazım (flush), sonra tam panel görüntüsü
    expect(mock.flushCalls).toBe(1);
    expect(mock.snapshotCalls.map((c) => ("scope" in c ? "anon" : "session"))).toEqual([
      "anon",
      "session",
    ]);
  });

  it("hatalı şifre: ok=false, phase değişmez, görüntü sorgulanmaz", async () => {
    mock.signInError = "Invalid login credentials";
    const { state, sink } = makeSink("error");
    const res = await runLogin(sink, "admin@x.com", "yanlış");
    expect(res.ok).toBe(false);
    expect(res.error).toBe("E-posta veya şifre hatalı.");
    expect(state.phase).toBe("error");
    expect(state.user).toBeNull();
    expect(mock.snapshotCalls).toHaveLength(0);
  });
});

describe("telefon girişi (runLogin /api/phone-login)", () => {
  it("401 yanıtında sunucunun genel mesajını gösterir", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ message: "Telefon veya şifre hatalı." }), { status: 401 }),
      ),
    );
    const { state, sink } = makeSink("ready");
    const res = await runLogin(sink, "05526767477", "yanlis");
    expect(res.ok).toBe(false);
    expect(res.error).toBe("Telefon veya şifre hatalı.");
    expect(state.user).toBeNull();
  });

  it("503 yanıtında mesaj yoksa sunucu hatası mesajı gösterir", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 503 })));
    const { sink } = makeSink("ready");
    const res = await runLogin(sink, "05526767477", "sifre");
    expect(res.ok).toBe(false);
    expect(res.error).toBe("Giriş servisi şu an yanıt vermiyor. Lütfen biraz sonra tekrar deneyin.");
  });

  it("502 yanıtındaki sunucu mesajını yanlış şifre mesajına çevirmez", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(JSON.stringify({ message: "Giriş servisi hatası." }), { status: 502 }),
      ),
    );
    const { sink } = makeSink("ready");
    const res = await runLogin(sink, "05526767477", "sifre");
    expect(res.ok).toBe(false);
    expect(res.error).toBe("Giriş servisi hatası.");
  });

  it("ağ hatasında bağlantı mesajı gösterir", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    );
    const { sink } = makeSink("ready");
    const res = await runLogin(sink, "05526767477", "sifre");
    expect(res.ok).toBe(false);
    expect(res.error).toBe("Ağ hatası; bağlantınızı kontrol edin.");
  });

  it("doğru yanıt: tokenlarla oturum açılır ve kullanıcı hazır olur", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ access_token: "a", refresh_token: "r" }),
          { status: 200 },
        ),
      ),
    );
    const { state, sink } = makeSink("booting");
    const res = await runLogin(sink, "05526767477", "dogru-sifre");
    expect(res.ok).toBe(true);
    expect(res.role).toBe("admin");
    expect(state.phase).toBe("ready");
    expect(state.publicReady).toBe(true);
    expect(state.user?.role).toBe("admin");
  });
});

describe("çıkış (runLogout)", () => {
  it("flush → signOut → kullanıcı temizlenir → anon görüntü", async () => {
    const { state, sink } = makeSink("ready");
    state.user = admin;
    await runLogout(sink);
    expect(mock.flushCalls).toBe(1);
    expect(mock.signOutCalls).toBe(1);
    expect(state.user).toBeNull();
    expect(mock.snapshotCalls.at(-1)).toEqual({ scope: "anon", includeCompanies: false });
    expect(state.phase).toBe("ready"); // kamu sitesi etkilenmez
  });

  it("flush hatası çıkışı engellemez", async () => {
    mock.flushError = "yazım başarısız";
    const { state, sink } = makeSink("ready");
    state.user = admin;
    await runLogout(sink);
    expect(mock.signOutCalls).toBe(1);
    expect(state.user).toBeNull();
  });
});

describe("R4 — auth olayları", () => {
  it("SIGNED_OUT: kullanıcı senkron temizlenir, anon görüntüye düşüş ertelenir", async () => {
    const { state, sink } = makeSink("ready");
    state.user = admin;
    const handler = createAuthEventHandler(sink);

    handler("SIGNED_OUT");
    expect(state.user).toBeNull(); // panel rotaları anında /giris'e düşer
    // DEADLOCK KORUMASI: callback içinde HİÇ ağ işi yok
    expect(mock.snapshotCalls).toHaveLength(0);

    await tick();
    // panel verisi anon görüntüye (firma tablosu indirilmeden)
    expect(mock.snapshotCalls.at(-1)).toEqual({ scope: "anon", includeCompanies: false });
  });

  it("TOKEN_REFRESHED + rol değişimi: profil okunur, tam görüntü yenilenir", async () => {
    const { state, sink } = makeSink("ready");
    state.user = rep; // temsilci oturumu
    mock.profile = { full_name: "Admin", role: "admin", sales_rep_id: null }; // rol yükseltildi
    const handler = createAuthEventHandler(sink);

    handler("TOKEN_REFRESHED");
    expect(mock.snapshotCalls).toHaveLength(0); // callback içinde profil okunmaz
    expect(state.user).toBe(rep); // hâlâ eski değer (deferred)

    await tick();
    expect(state.user?.role).toBe("admin");
    expect(state.phase).toBe("ready");
    // rol değişti → sayaçlarla birlikte tam panel görüntüsü
    expect(mock.snapshotCalls.at(-1)).toEqual({ tables: [...PANEL_CORE_TABLES] });
  });

  it("TOKEN_REFRESHED + aynı rol: yalnız profil tazelenir, hydrate yok", async () => {
    const { state, sink } = makeSink("ready");
    state.user = admin;
    const handler = createAuthEventHandler(sink);

    handler("TOKEN_REFRESHED");
    await tick();
    expect(state.user?.role).toBe("admin");
    expect(mock.snapshotCalls).toHaveLength(0); // gereksiz tam görüntü yok
  });

  it("SIGNED_IN (ilk oturum / diğer sekme): tam görüntü kurulur", async () => {
    const { state, sink } = makeSink("ready");
    state.user = null;
    const handler = createAuthEventHandler(sink);

    handler("SIGNED_IN");
    await tick();
    expect(sink.getUser()?.role).toBe("admin"); // state.user daralmasından bağımsız okunur
    expect(state.publicReady).toBe(true);
    expect(mock.snapshotCalls.at(-1)).toEqual({ tables: [...PANEL_CORE_TABLES] });
  });

  it("oturum yokken gelen olay (SIGNED_OUT sonrası) hiçbir şeyi değiştirmez", async () => {
    const { state, sink } = makeSink("ready");
    state.user = null;
    mock.authUser = null; // getUser → oturum yok
    const handler = createAuthEventHandler(sink);

    handler("TOKEN_REFRESHED");
    await tick();
    expect(state.user).toBeNull();
    expect(mock.snapshotCalls).toHaveLength(0);
  });
});
