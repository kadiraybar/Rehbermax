import { useEffect, useReducer, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { ensureTables, missingTables } from "../lib/repo";
import { routeTables } from "../lib/routeTables";

/**
 * AŞAMA 3 — rota veri kapısı.
 *
 * Bir rota ilk açıldığında çekirdek + sayfaya özel tabloları `ensureTables`
 * ile birlikte çeker. Panel kabuğu bu sırada görünür; kapı, veri
 * tamamlanmadan `<Outlet />`'i çizmez.
 *
 * Zaten yüklüyse ilk boyama gecikmez (senkron `missingTables` kontrolü).
 * Hata durumunda "Tekrar dene": RLS/ağ hatasında sayfa kilitlenmez.
 */
export function RouteDataGate() {
  const { pathname } = useLocation();
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  // Yükleme bitince yeniden çizim: missingTables senkron yeniden hesaplanır.
  const [, bump] = useReducer((n: number) => n + 1, 0);

  useEffect(() => {
    const tables = routeTables(pathname);
    if (!missingTables(tables).length) {
      setError(null);
      return;
    }
    let alive = true;
    setError(null);
    ensureTables(tables)
      .then(() => {
        if (alive) bump();
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : String(e));
        bump();
      });
    return () => {
      alive = false;
    };
  }, [pathname, retry]);

  const missing = missingTables(routeTables(pathname));
  if (missing.length) {
    if (error) {
      return (
        <div style={{ padding: "32px 16px", color: "var(--text-2)", maxWidth: 560 }}>
          <p style={{ marginBottom: 12, overflowWrap: "anywhere" }}>
            Sayfa verisi yüklenemedi: {error}
          </p>
          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={() => {
              setError(null);
              setRetry((n) => n + 1);
            }}
          >
            Tekrar dene
          </button>
        </div>
      );
    }
    return (
      <div
        style={{
          minHeight: "40vh",
          display: "grid",
          placeItems: "center",
          color: "var(--text-2)",
        }}
        role="status"
      >
        Panel açıldı. Sayfa verileri yükleniyor…
      </div>
    );
  }
  return <Outlet />;
}
