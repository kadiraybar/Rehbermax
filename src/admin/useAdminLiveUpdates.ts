import { useCallback, useEffect, useRef, useState } from "react";
import {
  fetchTableSignature,
  getDB,
  initialWatermark,
  syncTableIncrementally,
} from "../lib/repo";
import { emitLiveDataChanged } from "../lib/liveData";
import { isSupabaseConfigured, supabase } from "../lib/supabase";

export interface LiveCompanyNotice {
  id: string;
  companyName: string;
  kind: "lead" | "company";
}

type Watched = "companies" | "leads";

/**
 * Panel canlı güncellemesi — ÖZET İMZALI, KISMI uygulamalı.
 *
 * Eski davranış: her 15 sn'de `companies` + `leads` tablolarının TÜM
 * satırları indirilir, imza stringi karşılaştırılır, fark varsa tam
 * `loadSnapshot()` (22 tablo, ~13 MB) + `JSON.parse(JSON.stringify)` klonu
 * çalışırdı. 13K+ kayıtta bu paneli periyodik olarak kilitleyordu ve
 * PostgREST'in 1.000 satır sınırı imzayı her zaman "değişmiş" gösterirdi.
 *
 * Yeni davranış:
 *  1. Yoklama yalnız ÖZET sorar: `count` (head) + en yeni `updated_at`
 *     → 1 satırlık yanıt, 13K kayıt inmez, 1.000 sınırına takılmaz.
 *  2. Özet değiştiyse `syncTableIncrementally` yalnız `updated_at > damga`
 *     olan satırları indirir; sayı azaldıysa id farkıyla silinenleri bulur.
 *  3. Uygulama `applyRemoteChanges` ile KISMİdir: tam snapshot inmez,
 *     büyük JSON klonlanmaz; yalnız değişen satırlar işlenir.
 *  4. Fark yoksa hiçbir şey yapılmaz (sıfır veri transferi).
 *
 * Güvenlik: tüm sorgular oturum RLS'iyle çalışır; yazım yoktur, yetki
 * değişmez. Realtime kanalı yalnız tetikleyicidir — asıl doğrulama
 * özet karşılaştırmasıdır (kanal kaçsa bile 15 sn yoklama yakalar).
 */
export function useAdminLiveUpdates() {
  const [notice, setNotice] = useState<LiveCompanyNotice | null>(null);
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(
    () => ("Notification" in window ? Notification.permission : "unsupported"),
  );
  /**
   * Tablo başına bayat su damgası (sunucu `max(updated_at)`). `null` = henüz
   * tur atılmadı → ilk tur yerel damgadan (güvenlik payıyla geri çekilerek) başlar.
   */
  const watermarks = useRef<Record<Watched, string | null>>({ companies: null, leads: null });
  /** İmza özetleri: `null` = ilk tur (yerel sayımla eşitlenir, tarama yapılmaz). */
  const signatures = useRef<Record<Watched, { count: number; maxUpdatedAt: string | null } | null>>({
    companies: null,
    leads: null,
  });
  const checking = useRef(false);

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) return;

    // İlk damga: yerel veriden (hydrate yeni bitti sayılır) — güvenlik payıyla
    // geri çekilir ki saat kayması kaçırılan güncelleme üretmesin.
    watermarks.current = {
      companies: initialWatermark("companies"),
      leads: initialWatermark("leads"),
    };

    let active = true;

    const refreshIfChanged = async () => {
      if (checking.current || !active || !supabase) return;
      checking.current = true;
      try {
        for (const table of ["companies", "leads"] as Watched[]) {
          if (!active) return;
          const sig = await fetchTableSignature(table);
          const prev = signatures.current[table];
          if (!prev) {
            // İlk tur: yerel durumla eşitle; tarama YAPMA (zaten hydrate taze).
            signatures.current[table] = sig;
            continue;
          }
          if (prev.count === sig.count && prev.maxUpdatedAt === sig.maxUpdatedAt) continue;

          // Özet değişti → yalnız değişen satırlar indirilir.
          // Yeni kayıt bildirimi için sync ÖNCESİ id kümesi alınır.
          const beforeIds = new Set(
            (table === "companies" ? getDB().companies : getDB().leads).map((r) => r.id),
          );
          const { changed, watermark } = await syncTableIncrementally(
            table,
            watermarks.current[table],
          );
          watermarks.current[table] = watermark ?? sig.maxUpdatedAt;
          signatures.current[table] = sig;
          if (!changed || !active) continue;

          emitLiveDataChanged();

          const rows = table === "companies" ? getDB().companies : getDB().leads;
          const added = rows.find((r) => !beforeIds.has(r.id));
          if (added && sig.count > prev.count) {
            showNotice(
              table === "companies"
                ? { id: added.id, companyName: (added as { name: string }).name, kind: "company" }
                : {
                    id: added.id,
                    companyName: (added as { companyName: string }).companyName,
                    kind: "lead",
                  },
            );
          }
        }
      } catch {
        // Bağlantı geçici kesilirse sonraki Realtime olayı veya yoklama tekrar dener.
      } finally {
        checking.current = false;
      }
    };

    const showNotice = (next: LiveCompanyNotice) => {
      setNotice(next);
      if ("Notification" in window && Notification.permission === "granted" && document.hidden) {
        const notification = new Notification(
          next.kind === "lead" ? "Yeni firma başvurusu" : "Yeni firma kaydı",
          {
            body:
              next.kind === "lead"
                ? `${next.companyName} yönetici incelemesi bekliyor.`
                : `${next.companyName} firma listesine eklendi.`,
            tag: `${next.kind}-${next.id}`,
          },
        );
        notification.onclick = () => {
          window.focus();
          window.location.assign(
            next.kind === "lead" ? "/yonetim/firma-akisi" : "/yonetim/firmalar",
          );
          notification.close();
        };
      }
    };

    const channel = supabase
      .channel("admin-company-intake-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "leads" }, () =>
        void refreshIfChanged(),
      )
      .on("postgres_changes", { event: "*", schema: "public", table: "companies" }, () =>
        void refreshIfChanged(),
      )
      .subscribe();

    // Yoklama: özet karşılaştırması ucuz (1 satırlık yanıt × 2 tablo).
    const timer = window.setInterval(() => void refreshIfChanged(), 15_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      void supabase?.removeChannel(channel);
    };
  }, []);

  const enableBrowserNotifications = useCallback(async () => {
    if (!("Notification" in window)) {
      setPermission("unsupported");
      return;
    }
    const next = await Notification.requestPermission();
    setPermission(next);
  }, []);

  return { notice, dismissNotice: () => setNotice(null), permission, enableBrowserNotifications };
}
