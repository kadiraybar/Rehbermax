import { describe, expect, it, vi } from "vitest";
import { ANON_PUBLIC_TABLES, loadSnapshot } from "./dataSource";

/**
 * BOOT KAPSAM HATALARI — anon görüntü asla tüm siteyi düşürmez.
 *
 * `supabase` istemcisi sahte kurulur: seçili tablolar `permission denied`
 * (42501) döner. Beklenen davranış:
 *   - anon kapsamda TEK tablo hatası → görüntü yüklenir (kısmi veri),
 *   - anon kapsamda HİÇ tablo okunamaz → kritik hata fırlatılır (yeniden dene),
 *   - panel (session) kapsamı → eskisi gibi her hatada fırlatır.
 */
const mock = vi.hoisted(() => ({ failing: new Set<string>(), signals: [] as AbortSignal[] }));

vi.mock("./supabase", () => ({
  SUPABASE_URL: "http://localhost",
  SUPABASE_ANON_KEY: "test-key",
  supabase: {
    from(table: string) {
      return {
        select() {
          type BootQuery = {
            order: (col: string, opts?: { ascending?: boolean }) => BootQuery;
            range: () => BootQuery;
            abortSignal: (signal: AbortSignal) => Promise<{
              data: Record<string, unknown>[] | null;
              error: { message: string } | null;
            }>;
          };
          const query: BootQuery = {
            // selectAll kararlı sıralama + Range ile sayfalar; mock yeterli.
            order() {
              return query;
            },
            range() {
              return query;
            },
            abortSignal(signal: AbortSignal) {
              mock.signals.push(signal);
              if (mock.failing.has(table)) {
                return Promise.resolve({ data: null, error: { message: `permission denied for table ${table}` } });
              }
              if (table === "categories") {
                return Promise.resolve({ data: [{ id: "c1", name: "Eczaneler", slug: "eczaneler" }], error: null });
              }
              return Promise.resolve({ data: [], error: null });
            },
          };
          return query;
        },
      };
    },
  },
  isSupabaseConfigured: true,
}));

describe("loadSnapshot hata toleransı — boot", () => {
  it("anon kapsam: tek tablo hatası görüntüyü düşürmez", async () => {
    mock.failing.clear();
    mock.failing.add("companies");
    const before = mock.signals.length;
    const { db } = await loadSnapshot({ scope: "anon" });
    expect(db.companies).toEqual([]); // hatanın olduğu tablo boş kalır
    expect(db.categories.map((c) => c.slug)).toEqual(["eczaneler"]); // sağlam tablo yüklenir
    expect(db.settings).toBeTruthy();
    // Her sorguya zaman aşımı sinyali bağlıdır (sonsuz boot engeli).
    const added = mock.signals.slice(before);
    expect(added).toHaveLength(ANON_PUBLIC_TABLES.length);
    expect(added[0]).toBeInstanceOf(AbortSignal);
  });

  it("anon kapsam: hiçbir tablo okunamazsa kritik hata fırlatır", async () => {
    mock.failing.clear();
    for (const t of ANON_PUBLIC_TABLES) mock.failing.add(t);
    await expect(loadSnapshot({ scope: "anon" })).rejects.toThrow(/okunamadı/);
  });

  it("panel kapsamı: tek tablo hatası bile fırlatır (yeniden dene akışı)", async () => {
    mock.failing.clear();
    mock.failing.add("sales");
    await expect(loadSnapshot()).rejects.toThrow(/okunamadı/);
    mock.failing.clear();
  });
});
