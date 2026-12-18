import { useCallback, useEffect, useRef, useState } from "react";
import { useLiveDataRevision } from "./liveData";
import {
  CATALOG_PAGE_SIZE,
  fetchCatalogCompany,
  fetchRelatedCompanies,
  fetchCatalogCount,
  fetchCatalogPage,
  fetchCatalogStats,
  fetchDistrictCounts,
  fetchShowcaseCompanies,
} from "./catalog";
import type { CatalogPage, CatalogQuery, CatalogStats } from "./catalog";
import type { Company } from "./types";

/**
 * KAMU KATALOĞU — React bağlantı elemanları.
 *
 * Tüm hook'lar yükleme sırasında eski içeriği KORUR (dönen `loading` bayrağı
 * yalnız ilk yüklemede iskelet göstermek için kullanılır); filtre değişiminde
 * sayfa boşalmaz. `useLiveDataRevision` sayesinde panelde yapılan bir
 * güncelleme (aynı oturumda) kamu sorgularını önbellekten yeniden çeker.
 */

/** Sorgu nesnesi her render'da yeniden kurulur — bağımlılık anahtarı. */
function queryKey(query: CatalogQuery): string {
  return [
    query.q ?? "",
    query.categoryId ?? "",
    query.cityId ?? "",
    query.district ?? "",
    query.featuredOnly ? "f" : "",
    (query.categoryIds ?? []).join("+"),
  ].join("|");
}

export function useCatalogStats(): { stats: CatalogStats | null; loading: boolean } {
  const revision = useLiveDataRevision();
  const [stats, setStats] = useState<CatalogStats | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchCatalogStats()
      .then((next) => {
        if (!alive) return;
        setStats(next);
        setLoading(false);
      })
      .catch(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [revision]);

  return { stats, loading };
}

export function useShowcaseCompanies(limit: number): Company[] {
  const revision = useLiveDataRevision();
  const [rows, setRows] = useState<Company[]>([]);

  useEffect(() => {
    let alive = true;
    fetchShowcaseCompanies(limit)
      .then((next) => {
        if (alive) setRows(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [limit, revision]);

  return rows;
}

export function useDistrictCounts(cityId: string | undefined): Record<string, number> {
  const revision = useLiveDataRevision();
  const [counts, setCounts] = useState<Record<string, number>>({});

  useEffect(() => {
    let alive = true;
    if (!cityId) {
      setCounts({});
      return;
    }
    fetchDistrictCounts(cityId)
      .then((next) => {
        if (alive) setCounts(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [cityId, revision]);

  return counts;
}

export function useCatalogCount(query: CatalogQuery, enabled = true): number {
  const revision = useLiveDataRevision();
  const key = queryKey(query);
  const [total, setTotal] = useState(0);

  useEffect(() => {
    if (!enabled) {
      setTotal(0);
      return;
    }
    let alive = true;
    fetchCatalogCount(query)
      .then((next) => {
        if (alive) setTotal(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // `query` nesnesi her render'da yenilenir; anahtar bileşimi kararlıdır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled, revision]);

  return total;
}

export function useCatalogCompany(slug: string | undefined): {
  company: Company | null;
  loading: boolean;
  error: string | null;
} {
  const revision = useLiveDataRevision();
  const [state, setState] = useState<{ company: Company | null; loading: boolean; error: string | null }>({
    company: null,
    loading: Boolean(slug),
    error: null,
  });

  useEffect(() => {
    let alive = true;
    if (!slug) {
      setState({ company: null, loading: false, error: null });
      return;
    }
    setState((prev) => ({ ...prev, loading: true, error: null }));
    fetchCatalogCompany(slug)
      .then((company) => {
        if (alive) setState({ company, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (!alive) return;
        setState({
          company: null,
          loading: false,
          error: err instanceof Error ? err.message : "Firma okunamadı.",
        });
      });
    return () => {
      alive = false;
    };
  }, [slug, revision]);

  return state;
}

/**
 * Profildeki "benzer firmalar": aynı kategori VE aynı şehir (ilçe önceliği
 * `fetchRelatedCompanies` içinde). Şehir bilinmiyorsa eski davranış korunur.
 */
export function useRelatedCompanies(
  categoryId: string | undefined,
  excludeId: string | undefined,
  cityId?: string,
  district?: string,
  limit = 3,
): Company[] {
  const revision = useLiveDataRevision();
  const [rows, setRows] = useState<Company[]>([]);

  useEffect(() => {
    let alive = true;
    if (!categoryId || !excludeId) {
      setRows([]);
      return;
    }
    fetchRelatedCompanies(categoryId, excludeId, cityId, district, limit)
      .then((next) => {
        if (alive) setRows(next);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [categoryId, excludeId, cityId, district, limit, revision]);

  return rows;
}

export type CatalogFeed = {
  rows: Company[];
  total: number;
  loading: boolean;
  loadingMore: boolean;
  error: string | null;
  hasMore: boolean;
  loadMore: () => void;
};

/**
 * Sayfa sayfa büyüyen liste: her çağrı 30 satırlık yeni bir sunucu sayfası
 * ister; toplam sayı sunucudan gelir. Filtre değişiminde liste sıfırlanır.
 */
export function useCatalogFeed(
  query: CatalogQuery,
  pageSize = CATALOG_PAGE_SIZE,
  enabled = true,
  /**
   * İlk yüklenecek sayfa (1 tabanlı) — `?sayfa=N` ile gelen keşif
   * bağlantıları için. Filtre değişince etkiye girer ve bu sayfadan başlar.
   */
  initialPage = 1,
): CatalogFeed {
  const revision = useLiveDataRevision();
  const key = queryKey(query);
  const [state, setState] = useState<CatalogPage>({
    rows: [],
    total: 0,
    page: 1,
    pageSize,
    hasMore: false,
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestedPage = useRef(1);
  const requestSeq = useRef(0);

  // Filtre değişti: ilk sayfayı getir (kapsam yoksa hiç istek atılmaz).
  useEffect(() => {
    const seq = ++requestSeq.current;
    requestedPage.current = initialPage;
    if (!enabled) {
      setState({ rows: [], total: 0, page: 1, pageSize, hasMore: false });
      setLoading(false);
      setError(null);
      return;
    }
    setLoading(true);
    setError(null);
    fetchCatalogPage(query, initialPage, pageSize)
      .then((next) => {
        if (seq !== requestSeq.current) return;
        setState(next);
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (seq !== requestSeq.current) return;
        setError(err instanceof Error ? err.message : "Firmalar yüklenemedi.");
        setLoading(false);
        setState({ rows: [], total: 0, page: 1, pageSize, hasMore: false });
      });
    return () => {
      requestSeq.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, pageSize, enabled, initialPage, revision]);

  const loadMore = useCallback(() => {
    if (!enabled || loadingMore) return;
    const current = state;
    if (!current.hasMore) return;
    const nextPage = requestedPage.current + 1;
    requestedPage.current = nextPage;
    const seq = ++requestSeq.current;
    setLoadingMore(true);
    fetchCatalogPage(query, nextPage, pageSize)
      .then((next) => {
        if (seq !== requestSeq.current) return;
        setState({
          rows: [...current.rows, ...next.rows],
          total: next.total,
          page: next.page,
          pageSize: next.pageSize,
          hasMore: next.hasMore,
        });
        setLoadingMore(false);
      })
      .catch(() => {
        if (seq !== requestSeq.current) return;
        setLoadingMore(false);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadingMore, state, key, pageSize, enabled]);

  return {
    rows: state.rows,
    total: state.total,
    loading,
    loadingMore,
    error,
    hasMore: state.hasMore,
    loadMore,
  };
}
