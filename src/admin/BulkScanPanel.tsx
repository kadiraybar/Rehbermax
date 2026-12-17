/**
 * TÜRKİYE GENELİ TOPLU TARAMA — yönetim paneli.
 *
 * Mevcut Scraper panelinden (İçe Aktarma → Firma Bul) BAĞIMSIZ ikinci modül:
 * kendi seçim ekranı, kendi görev kuyruğu ve kendi ilerleme takibi vardır.
 * Tarama yerel Python servisinde (127.0.0.1:8789) yürür; bu sayfa yalnız
 * seçim yapar, durum okur ve duraklat/devam/durdur komutu gönderir.
 *
 * Kayıtlar servis tarafından mevcut Supabase şemasına TASLAK olarak yazılır.
 * Yayına alma bu ekrandan, mevcut güvenli yolla (`set_company_published`,
 * admin oturumu) yapılır — ayrı bir yayın mekanizması kurulmaz.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertTriangle, Pause, Play, RotateCcw, Search, Square } from "lucide-react";
import { PanelHead } from "./AdminLayout";
import { Badge, ErrorBanner, Field, InfoBanner } from "../components/ui";
import { useActor } from "../lib/auth";
import {
  createCategory,
  listCategories,
  listCities,
  refreshPublishSnapshot,
  setCompanyPublished,
} from "../lib/repo";
import { flushNow } from "../lib/dataSource";
import { TR_ILLER } from "../data/trCities";
import { TR_ILCELERI } from "../data/trDistricts";
import { normalizeSearch } from "../lib/slug";
import {
  BulkScanConfigError,
  createRun,
  getHealth,
  getRun,
  listProblems,
  listRunCompanies,
  listRuns,
  markPublished,
  pauseRun,
  resumeRun,
  retryFailed,
  stopRun,
  type BulkHealth,
  type BulkProblem,
  type BulkProgressRow,
  type BulkRunDetail,
  type BulkRunStatus,
  type BulkRunSummary,
} from "../lib/bulkScan";
import {
  buildCategoryOptions,
  groupOptions,
  type BulkCatalogEntry,
  type BulkCategoryOption,
} from "../lib/bulkScanCatalog";
import "./bulkScan.css";

type Tab = "kurulum" | "takip";

/** Bu sayının üzerindeki taramalar onay penceresinde ek onay ister. */
const BIG_RUN_TASKS = 1000;

const RUN_STATUS: Record<BulkRunStatus, { label: string; tone: "green" | "orange" | "red" | "gray" | "blue" }> = {
  running: { label: "Çalışıyor", tone: "orange" },
  paused: { label: "Duraklatıldı", tone: "blue" },
  stopped: { label: "Durduruldu", tone: "gray" },
  done: { label: "Tamamlandı", tone: "green" },
};

function message(error: unknown): string {
  return error instanceof Error ? error.message : "Beklenmeyen hata.";
}

function formatTime(seconds: number | null | undefined): string {
  if (!seconds) return "—";
  return new Date(seconds * 1000).toLocaleString("tr-TR");
}

function formatClock(seconds: number | null | undefined): string {
  if (!seconds) return "—";
  return new Date(seconds * 1000).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit" });
}

function trSort(a: string, b: string): number {
  return a.localeCompare(b, "tr");
}

/**
 * Ham servis hatasını anlaşılır tek cümleye çevirir. Teknik metin kaybolmaz:
 * çağıran taraf ham mesajı `title` ile gösterir.
 */
function explainError(raw: string): string {
  const text = (raw ?? "").trim();
  if (!text) return "Neden bildirilmedi.";
  if (/captcha|unusual traffic|robot/i.test(text)) {
    return "Google robot doğrulaması istedi; bu görev sonuç alınamadan kapandı. Bir süre sonra tekrar deneyin.";
  }
  if (/timeout|timed out|zaman aşımı/i.test(text)) {
    return "Site zamanında yanıt vermedi (zaman aşımı). Görev yeniden denenebilir.";
  }
  if (/getaddrinfo|ENOTFOUND|EAI_AGAIN|dns|name or service not known/i.test(text)) {
    return "Ağ/DNS hatası: adres çözümlenemedi. Bağlantıyı kontrol edip yeniden deneyin.";
  }
  if (/ECONNREFUSED|connection refused/i.test(text)) {
    return "Site bağlantıyı reddetti; erişim engellenmiş olabilir.";
  }
  const httpCode = text.match(/HTTP\D{0,4}(\d{3})/i);
  if (httpCode) {
    return `Site ${httpCode[1]} yanıtı döndürdü; bu görevden kayıt alınamadı.`;
  }
  if (/supabase|42501|23505|duplicate key|row-level security/i.test(text)) {
    return "Kayıt veritabanına yazılamadı (yetki veya çakışma). Firma listesinde mükerrer kayıt oluşmuş olabilir.";
  }
  if (/scraper|main\.py|bulunamadı/i.test(text)) {
    return "Tarayıcı motoru çalıştırılamadı; yerel servisin kurulumunu kontrol edin.";
  }
  const trimmed = text.length > 160 ? `${text.slice(0, 157)}…` : text;
  return `Beklenmeyen hata: ${trimmed}`;
}

function settledOf(row: { done: number; failed: number; skipped: number }): number {
  return row.done + row.failed + row.skipped;
}

function percentOf(row: { total: number; done: number; failed: number; skipped: number }): number {
  if (!row.total) return 0;
  return Math.max(0, Math.min(100, Math.round((settledOf(row) / row.total) * 100)));
}

export default function AdminBulkScan() {
  const actor = useActor();
  const [tab, setTab] = useState<Tab>("kurulum");
  const [health, setHealth] = useState<BulkHealth | null>(null);
  const [healthLoaded, setHealthLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [categoryVersion, setCategoryVersion] = useState(0);
  const categories = useMemo(() => listCategories(), [categoryVersion]);
  const dbCities = useMemo(() => listCities(), []);
  const { options, missing } = useMemo(() => buildCategoryOptions(categories), [categories]);
  const optionById = useMemo(() => new Map(options.map((option) => [option.id, option])), [options]);
  const dbCityNames = useMemo(
    () => new Set(dbCities.map((city) => normalizeSearch(city.name))),
    [dbCities],
  );
  const cityOptions = useMemo(() => [...TR_ILLER].sort(trSort), []);

  const [catSearch, setCatSearch] = useState("");
  const [selectedCats, setSelectedCats] = useState<Set<string>>(new Set());
  const [citySearch, setCitySearch] = useState("");
  const [selectedCities, setSelectedCities] = useState<Set<string>>(new Set());
  const [districtSel, setDistrictSel] = useState<Map<string, Set<string>>>(new Map());
  const [districtSearch, setDistrictSearch] = useState("");
  const [maxPages, setMaxPages] = useState(3);
  const [concurrency, setConcurrency] = useState(1);
  const [skipCompleted, setSkipCompleted] = useState(true);
  const [starting, setStarting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmAck, setConfirmAck] = useState(false);

  const [runId, setRunId] = useState<string | null>(null);
  const [detail, setDetail] = useState<BulkRunDetail | null>(null);
  const [problems, setProblems] = useState<BulkProblem[]>([]);
  const [history, setHistory] = useState<BulkRunSummary[]>([]);
  const [busy, setBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [publishNote, setPublishNote] = useState<string | null>(null);

  /* ------------------------------------------------------------ yardımcı */

  const districtsOf = useCallback(
    (city: string): string[] => {
      const seen = new Set<string>();
      const out: string[] = [];
      const dbCity = dbCities.find((item) => normalizeSearch(item.name) === normalizeSearch(city));
      for (const district of [...(TR_ILCELERI[city] ?? []), ...(dbCity?.districts ?? [])]) {
        const key = normalizeSearch(district);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        out.push(district);
      }
      return out.sort(trSort);
    },
    [dbCities],
  );

  const loadDetail = useCallback(async (id: string) => {
    const [nextDetail, nextProblems, nextHistory] = await Promise.all([
      getRun(id),
      listProblems(id).catch(() => [] as BulkProblem[]),
      listRuns().catch(() => [] as BulkRunSummary[]),
    ]);
    setDetail(nextDetail);
    setProblems(nextProblems);
    setHistory(nextHistory);
  }, []);

  useEffect(() => {
    let alive = true;
    void getHealth().then((value) => {
      if (!alive) return;
      setHealth(value);
      setHealthLoaded(true);
    });
    void listRuns()
      .then((runs) => {
        if (alive) setHistory(runs);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!confirmOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setConfirmOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirmOpen]);

  const active = detail?.status === "running" || detail?.status === "paused";
  useEffect(() => {
    if (!runId || !active) return;
    void loadDetail(runId).catch(() => undefined);
    const timer = setInterval(() => {
      void loadDetail(runId).catch(() => undefined);
    }, 2500);
    return () => clearInterval(timer);
  }, [runId, active, loadDetail]);

  function handleError(err: unknown): void {
    if (err instanceof BulkScanConfigError) setHealth(null);
    setError(message(err));
  }

  /* ----------------------------------------------------------- kategoriler */

  function toggleCategory(id: string): void {
    setSelectedCats((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllCategories(): void {
    setSelectedCats(new Set(options.map((option) => option.id)));
  }

  async function createCatalogCategory(entry: BulkCatalogEntry): Promise<void> {
    setError(null);
    try {
      const category = createCategory(entry.name, "🏢", actor);
      setSelectedCats((prev) => new Set(prev).add(category.id));
      setCategoryVersion((value) => value + 1);
      setNotice(`“${entry.name}” kategorisi kategori yönetiminde açıldı ve seçildi.`);
    } catch (err) {
      handleError(err);
    }
  }

  /* --------------------------------------------------------------- şehir */

  function toggleCity(city: string): void {
    if (selectedCities.has(city)) {
      setSelectedCities((prev) => {
        const next = new Set(prev);
        next.delete(city);
        return next;
      });
      setDistrictSel((prev) => {
        const next = new Map(prev);
        next.delete(city);
        return next;
      });
      return;
    }
    setSelectedCities((prev) => new Set(prev).add(city));
    setDistrictSel((prev) => new Map(prev).set(city, new Set(districtsOf(city))));
  }

  function selectAllCities(): void {
    setSelectedCities(new Set(cityOptions));
    setDistrictSel(() => {
      const next = new Map<string, Set<string>>();
      for (const city of cityOptions) next.set(city, new Set(districtsOf(city)));
      return next;
    });
  }

  function clearCities(): void {
    setSelectedCities(new Set());
    setDistrictSel(new Map());
  }

  function setCityDistricts(city: string, districts: string[]): void {
    setDistrictSel((prev) => {
      const next = new Map(prev);
      if (districts.length) next.set(city, new Set(districts));
      else next.delete(city);
      return next;
    });
    setSelectedCities((prev) => {
      const next = new Set(prev);
      if (districts.length) next.add(city);
      else next.delete(city);
      return next;
    });
  }

  function toggleDistrict(city: string, district: string): void {
    setDistrictSel((prev) => {
      const next = new Map(prev);
      const set = new Set(prev.get(city) ?? []);
      if (set.has(district)) set.delete(district);
      else set.add(district);
      if (set.size) next.set(city, set);
      else next.delete(city);
      return next;
    });
    setSelectedCities((prev) => {
      const next = new Set(prev);
      next.add(city);
      return next;
    });
  }

  function selectAllDistricts(): void {
    setDistrictSel((prev) => {
      const next = new Map(prev);
      for (const city of selectedCities) next.set(city, new Set(districtsOf(city)));
      return next;
    });
  }

  function resetSelection(): void {
    setSelectedCats(new Set());
    setSelectedCities(new Set());
    setDistrictSel(new Map());
    setCatSearch("");
    setCitySearch("");
    setDistrictSearch("");
  }

  /* -------------------------------------------------------------- tarama */

  const districtTotal = useMemo(
    () => [...districtSel.values()].reduce((sum, set) => sum + set.size, 0),
    [districtSel],
  );
  const taskCount = selectedCats.size * districtTotal;
  /** Seçili şehirler, alfabetik (kuyruğa ve özete bu sırayla girer). */
  const selectedCityList = useMemo(() => [...selectedCities].sort(trSort), [selectedCities]);

  /** Seçimi doğrular ve onay penceresini açar; tarama burada başlamaz. */
  function requestRun(): void {
    setError(null);
    setNotice(null);
    setPublishNote(null);
    if (!selectedCats.size) {
      setError("En az bir kategori seçin.");
      return;
    }
    if (!selectedCities.size) {
      setError("En az bir şehir seçin.");
      return;
    }
    if (selectedCityList.some((city) => (districtSel.get(city)?.size ?? 0) === 0)) {
      setError("Seçilen bir şehirde ilçe kalmadı — şehri yeniden seçin.");
      return;
    }
    setConfirmAck(false);
    setConfirmOpen(true);
  }

  /** Onaylandıktan sonra kuyruğu oluşturur. */
  async function confirmRun(): Promise<void> {
    setError(null);
    setNotice(null);
    setPublishNote(null);
    setConfirmOpen(false);
    const selection = selectedCityList.map((city) => ({
      city,
      districts: [...(districtSel.get(city) ?? new Set<string>())].sort(trSort),
    }));
    const categoryInput = [...selectedCats]
      .map((id) => optionById.get(id))
      .filter((option): option is BulkCategoryOption => Boolean(option))
      .map((option) => ({ id: option.id, name: option.name, searchTerm: option.searchTerm }));

    setStarting(true);
    try {
      // Yeni açılan kategoriler/şehirler yerel görünümde hemen var; servis
      // Supabase'e yazacağı için önce bekleyen senkronun bitmesi gerekir
      // (aksi halde category_id FK'sı sunucuda henüz yok olabilir).
      await flushNow();
      const created = await createRun({
        selection,
        categories: categoryInput,
        settings: { maxPages, concurrency, skipCompleted },
      });
      setRunId(created.runId);
      setDetail(null);
      setTab("takip");
      setNotice(
        `Tarama başlatıldı — ${created.total} görev kuyruğa alındı` +
          (created.skipped ? `, ${created.skipped} kombinasyon daha önce tamamlandığı için atlandı` : "") +
          ". Tarama sunucuda sürer; sekmeyi kapatabilirsiniz.",
      );
      await loadDetail(created.runId);
    } catch (err) {
      handleError(err);
    } finally {
      setStarting(false);
    }
  }

  async function runAction(action: (id: string) => Promise<unknown>): Promise<void> {
    if (!runId) return;
    setBusy(true);
    setError(null);
    try {
      await action(runId);
      await loadDetail(runId);
    } catch (err) {
      handleError(err);
    } finally {
      setBusy(false);
    }
  }

  async function publishEligible(): Promise<void> {
    if (!runId) return;
    setPublishing(true);
    setError(null);
    setPublishNote(null);
    try {
      const rows = await listRunCompanies(runId, { status: "added", publishable: true, limit: 100 });
      const candidates = rows.filter((row) => row.company_id);
      if (!candidates.length) {
        setPublishNote("Yayına uygun yeni firma yok (telefon ve adres bilgisi gerekir).");
        return;
      }
      // Servis firmaları doğrudan Supabase'e yazdı: bu satırlar yerelde hiç
      // olmayabilir. Yayın öncesi YALNIZ aday firmalar sunucudan tazelenir
      // (tüm liste inmez); set_company_published satırı ve scraper işareti
      // böylece yerelde bulunur.
      const candidateIds = candidates
        .map((row) => row.company_id)
        .filter((id): id is string => Boolean(id));
      await refreshPublishSnapshot(candidateIds);
      const publishedIds: string[] = [];
      let failed = 0;
      let firstError = "";
      for (const row of candidates) {
        if (!row.company_id) continue;
        try {
          await setCompanyPublished(row.company_id, true, actor, undefined, { refreshSnapshot: false });
          publishedIds.push(row.company_id);
        } catch (err) {
          failed++;
          if (!firstError) firstError = `${row.name}: ${message(err)}`;
        }
      }
      if (publishedIds.length) {
        await markPublished(runId, publishedIds);
        // Yayın sonrası yalnız değişen satırlar tazelenir: sayfa bayat
        // "yayın dışı" satır göstermez, tüm firma tablosu inmez.
        await refreshPublishSnapshot(publishedIds);
      }
      setPublishNote(
        `${publishedIds.length} firma yayına alındı.` +
          (failed ? ` ${failed} firma alınamadı — ${firstError}` : ""),
      );
      await loadDetail(runId);
    } catch (err) {
      handleError(err);
    } finally {
      setPublishing(false);
    }
  }

  function openRun(id: string): void {
    setRunId(id);
    setTab("takip");
    setDetail(null);
    setPublishNote(null);
    void loadDetail(id).catch(handleError);
  }

  /* -------------------------------------------------------------- görünüm */

  const filteredCategories = useMemo(() => {
    const needle = normalizeSearch(catSearch);
    if (!needle) return options;
    return options.filter((option) => normalizeSearch(option.name).includes(needle));
  }, [options, catSearch]);
  const categoryGroups = useMemo(() => groupOptions(filteredCategories), [filteredCategories]);
  const filteredMissing = useMemo(() => {
    const needle = normalizeSearch(catSearch);
    if (!needle) return missing;
    return missing.filter((entry) => normalizeSearch(entry.name).includes(needle));
  }, [missing, catSearch]);
  const filteredCities = useMemo(() => {
    const needle = normalizeSearch(citySearch);
    if (!needle) return cityOptions;
    return cityOptions.filter((city) => normalizeSearch(city).includes(needle));
  }, [cityOptions, citySearch]);

  /** İlçe bloğu: aramaya uyan ilçesi olmayan şehir başlığı gizlenir. */
  const districtBlocks = useMemo(() => {
    const needle = normalizeSearch(districtSearch);
    return selectedCityList
      .map((city) => {
        const all = districtsOf(city);
        const visible = needle
          ? all.filter((district) => normalizeSearch(district).includes(needle))
          : all;
        return {
          city,
          all,
          visible,
          selected: districtSel.get(city) ?? new Set<string>(),
        };
      })
      .filter((block) => !needle || block.visible.length > 0);
  }, [selectedCityList, districtSearch, districtsOf, districtSel]);


  const counts = detail?.counts;
  const statusInfo = detail ? RUN_STATUS[detail.status] : null;
  const overallPercent = counts ? percentOf(counts) : 0;
  const bigRun = taskCount >= BIG_RUN_TASKS;

  const selectedCategoryNames = useMemo(
    () =>
      [...selectedCats]
        .map((id) => optionById.get(id)?.name)
        .filter((name): name is string => Boolean(name)),
    [selectedCats, optionById],
  );

  return (
    <div className="panel-content">
      <PanelHead
        title="Türkiye Geneli Toplu Tarama"
        desc="Şehir, ilçe ve kategori seçin; görev kuyruğu arka planda çalışır, yarım kalan iş kaldığı yerden devam eder. Bulunan firmalar taslak olarak eklenir."
        action={
          <div className="bs-tabs" role="tablist" aria-label="Toplu tarama bölümleri">
            <button
              type="button"
              role="tab"
              aria-selected={tab === "kurulum"}
              className={`bs-tab ${tab === "kurulum" ? "is-active" : ""}`}
              onClick={() => setTab("kurulum")}
            >
              Yeni Tarama
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === "takip"}
              className={`bs-tab ${tab === "takip" ? "is-active" : ""}`}
              onClick={() => setTab("takip")}
            >
              Tarama ve Geçmiş
            </button>
          </div>
        }
      />

      {healthLoaded && !health && (
        <ErrorBanner
          message={
            "Toplu tarama servisi kapalı (127.0.0.1:8789). Başlatmak için: " +
            "'services/google-scraper/.venv/bin/python services/bulk-scan/main.py'"
          }
        />
      )}
      {health && !health.supabase && (
        <InfoBanner>
          Supabase yazma kapalı (servis anahtarı yok ya da kuru çalışma). Tarama çalışır, adaylar
          raporlanır; firma kaydı oluşmaz.
        </InfoBanner>
      )}
      {health && !health.scraper && (
        <ErrorBanner message="Tarayıcı motoru bulunamadı (services/google-scraper/main.py). Tarama görevleri hata verir." />
      )}
      {error && <ErrorBanner message={error} />}
      {notice && <InfoBanner>{notice}</InfoBanner>}

      {tab === "kurulum" && (
        <>
          {/* ---------- 1. KATEGORİLER ---------- */}
          <section className="card card__pad mb-14">
            <div className="bs-section-head">
              <div>
                <h3>
                  <span className="bs-step" aria-hidden="true">
                    1
                  </span>
                  Kategoriler
                </h3>
                <p className="text-muted small">
                  Ne taransın? Kamu kurumları, bankalar ve zincirler dahil tüm kategoriler seçilebilir.
                </p>
              </div>
              <Badge tone={selectedCats.size ? "green" : "gray"}>{selectedCats.size} seçili</Badge>
            </div>

            <div className="bs-toolbar">
              <div className="bs-search-field">
                <Search size={15} strokeWidth={2} aria-hidden="true" />
                <input
                  className="bs-search"
                  type="search"
                  value={catSearch}
                  onChange={(event) => setCatSearch(event.target.value)}
                  placeholder="Kategori ara (örn. banka, hastane, kuaför)"
                  aria-label="Kategori ara"
                />
              </div>
              <div className="bs-toolbar__actions">
                <button type="button" className="btn btn--sm" onClick={selectAllCategories}>
                  Tümünü seç
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={() => setSelectedCats(new Set())}
                  disabled={!selectedCats.size}
                >
                  Seçimi kaldır
                </button>
              </div>
            </div>

            {categoryGroups.length === 0 && (
              <p className="text-muted small">Aramaya uyan kategori yok.</p>
            )}
            {categoryGroups.map((group) => {
              const selectedInGroup = group.items.filter((item) => selectedCats.has(item.id)).length;
              return (
                <div key={group.group} className="bs-group">
                  <h4 className="bs-group-title">
                    {group.group}
                    <span className="text-muted small">
                      {selectedInGroup}/{group.items.length}
                    </span>
                  </h4>
                  <div className="bs-chips">
                    {group.items.map((option) => {
                      const on = selectedCats.has(option.id);
                      return (
                        <button
                          key={option.id}
                          type="button"
                          className={`bs-chip ${on ? "is-on" : ""}`}
                          aria-pressed={on}
                          onClick={() => toggleCategory(option.id)}
                          title={`Google sorgusu: “${option.searchTerm}”`}
                        >
                          {option.name}
                          {option.catalog && <span className="bs-chip__tag">hedef</span>}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            {filteredMissing.length > 0 && (
              <div className="bs-missing">
                <h4 className="bs-group-title">
                  Rehberde henüz olmayan hedef kategoriler
                  <span className="text-muted small">{filteredMissing.length}</span>
                </h4>
                <p className="small text-muted">
                  Kategori uydurulmaz: bunlar mevcut kategori yönetimindeki kuralla açılır, açıldığında
                  listede seçilebilir olur.
                </p>
                <div className="bs-chips">
                  {filteredMissing.map((entry) => (
                    <button
                      key={entry.name}
                      type="button"
                      className="bs-chip bs-chip--add"
                      onClick={() => void createCatalogCategory(entry)}
                      title={`“${entry.name}” kategorisini aç ve seç`}
                    >
                      + {entry.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* ---------- 2. ŞEHİRLER ---------- */}
          <section className="card card__pad mb-14">
            <div className="bs-section-head">
              <div>
                <h3>
                  <span className="bs-step" aria-hidden="true">
                    2
                  </span>
                  Şehirler
                </h3>
                <p className="text-muted small">
                  Türkiye'nin 81 ili alfabetik. Şehir seçildiğinde tüm ilçeleri seçilir.
                </p>
              </div>
              <Badge tone={selectedCities.size ? "green" : "gray"}>{selectedCities.size} seçili</Badge>
            </div>

            <div className="bs-toolbar">
              <div className="bs-search-field">
                <Search size={15} strokeWidth={2} aria-hidden="true" />
                <input
                  className="bs-search"
                  type="search"
                  value={citySearch}
                  onChange={(event) => setCitySearch(event.target.value)}
                  placeholder="Şehir ara (örn. Afyon, İstanbul)"
                  aria-label="Şehir ara"
                />
              </div>
              <div className="bs-toolbar__actions">
                <button type="button" className="btn btn--sm" onClick={selectAllCities}>
                  Tümünü seç (81)
                </button>
                <button
                  type="button"
                  className="btn btn--sm btn--ghost"
                  onClick={clearCities}
                  disabled={!selectedCities.size}
                >
                  Seçimi kaldır
                </button>
              </div>
            </div>

            <div className="bs-chips">
              {filteredCities.map((city) => {
                const on = selectedCities.has(city);
                return (
                  <button
                    key={city}
                    type="button"
                    className={`bs-chip ${on ? "is-on" : ""}`}
                    aria-pressed={on}
                    onClick={() => toggleCity(city)}
                  >
                    {city}
                    {!dbCityNames.has(normalizeSearch(city)) && (
                      <span className="bs-chip__tag" title="Rehberde şehir kaydı yok; tarama sırasında açılır">
                        yeni
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {filteredCities.length === 0 && <p className="text-muted small">Aramaya uyan şehir yok.</p>}
          </section>

          {/* ---------- 3. İLÇELER ---------- */}
          <section className="card card__pad mb-14">
            <div className="bs-section-head">
              <div>
                <h3>
                  <span className="bs-step" aria-hidden="true">
                    3
                  </span>
                  İlçeler
                </h3>
                <p className="text-muted small">
                  İlçeler şehir başlıkları altında listelenir; şehir bazında tümünü seçebilirsiniz.
                </p>
              </div>
              <Badge tone={districtTotal ? "green" : "gray"}>{districtTotal} ilçe seçili</Badge>
            </div>

            {selectedCityList.length === 0 ? (
              <p className="text-muted small">İlçe seçmek için önce yukarıdan şehir seçin.</p>
            ) : (
              <>
                <div className="bs-toolbar">
                  <div className="bs-search-field">
                    <Search size={15} strokeWidth={2} aria-hidden="true" />
                    <input
                      className="bs-search"
                      type="search"
                      value={districtSearch}
                      onChange={(event) => setDistrictSearch(event.target.value)}
                      placeholder="İlçe ara"
                      aria-label="İlçe ara"
                    />
                  </div>
                  <div className="bs-toolbar__actions">
                    <button type="button" className="btn btn--sm" onClick={selectAllDistricts}>
                      Tüm ilçeleri seç
                    </button>
                    <button
                      type="button"
                      className="btn btn--sm btn--ghost"
                      onClick={clearCities}
                      title="Şehir seçimlerini de kaldırır"
                    >
                      Tüm seçimleri kaldır
                    </button>
                  </div>
                </div>

                {districtBlocks.length === 0 && (
                  <p className="text-muted small">Aramaya uyan ilçe yok.</p>
                )}

                {districtBlocks.map(({ city, all, visible, selected }) => (
                  <div key={city} className="bs-city-block">
                    <div className="bs-city-head">
                      <h4>
                        {city}
                        <span className="text-muted small">
                          {selected.size}/{all.length} ilçe
                        </span>
                      </h4>
                      <div className="bs-inline">
                        <button
                          type="button"
                          className="btn btn--sm btn--ghost"
                          onClick={() => setCityDistricts(city, all)}
                          disabled={selected.size === all.length}
                        >
                          Tümü
                        </button>
                        <button
                          type="button"
                          className="btn btn--sm btn--ghost"
                          onClick={() => setCityDistricts(city, [])}
                          disabled={selected.size === 0}
                        >
                          Hiçbiri
                        </button>
                        <button
                          type="button"
                          className="btn btn--sm btn--ghost"
                          onClick={() => toggleCity(city)}
                        >
                          Şehri kaldır
                        </button>
                      </div>
                    </div>
                    <div className="bs-chips">
                      {visible.map((district) => {
                        const on = selected.has(district);
                        return (
                          <button
                            key={district}
                            type="button"
                            className={`bs-chip ${on ? "is-on" : ""}`}
                            aria-pressed={on}
                            onClick={() => toggleDistrict(city, district)}
                          >
                            {district}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </>
            )}
          </section>

          {/* ---------- 4. AYARLAR + ÖZET ---------- */}
          <section className="card card__pad">
            <div className="bs-section-head">
              <div>
                <h3>
                  <span className="bs-step" aria-hidden="true">
                    4
                  </span>
                  Tarama ayarları ve özet
                </h3>
                <p className="text-muted small">Başlatmadan önce seçiminizi ve kapsamı kontrol edin.</p>
              </div>
            </div>

            <div className="form-grid">
              <Field label="Kapsam / sayfa limiti" hint="Sayfa başına 20 firma">
                <select
                  value={maxPages}
                  onChange={(event) => setMaxPages(Number(event.target.value))}
                  disabled={starting}
                >
                  <option value={1}>1 sayfa (20 firma)</option>
                  <option value={3}>3 sayfa (60 firma)</option>
                  <option value={5}>5 sayfa (100 firma)</option>
                </select>
              </Field>
              <Field label="Eşzamanlı görev" hint="Servis kapasitesi için en fazla 2">
                <select
                  value={concurrency}
                  onChange={(event) => setConcurrency(Number(event.target.value))}
                  disabled={starting}
                >
                  <option value={1}>1 görev (kontrollü)</option>
                  <option value={2}>2 görev</option>
                </select>
              </Field>
              <Field label="Tekrar davranışı" hint="Daha önce biten kombinasyonlar">
                <label className="bs-check">
                  <input
                    type="checkbox"
                    checked={skipCompleted}
                    onChange={(event) => setSkipCompleted(event.target.checked)}
                    disabled={starting}
                  />
                  Tamamlanmış kombinasyonları atla
                </label>
              </Field>
            </div>

            <div className="bs-summary">
              <div className="bs-summary__grid" aria-label="Seçim özeti">
                <div className="bs-summary__cell">
                  <span>Kategori</span>
                  <strong>{selectedCats.size}</strong>
                </div>
                <div className="bs-summary__cell">
                  <span>Şehir</span>
                  <strong>{selectedCities.size}</strong>
                </div>
                <div className="bs-summary__cell">
                  <span>İlçe</span>
                  <strong>{districtTotal}</strong>
                </div>
                <div className="bs-summary__cell bs-summary__cell--total">
                  <span>Toplam görev</span>
                  <strong>{taskCount}</strong>
                </div>
              </div>
              <div className="bs-summary__actions">
                <button
                  type="button"
                  className="btn btn--primary"
                  onClick={requestRun}
                  disabled={starting || !taskCount || !health}
                >
                  <Play size={15} strokeWidth={2.1} aria-hidden="true" />
                  {starting ? "Kuyruk oluşturuluyor…" : "Taramayı başlat"}
                </button>
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={resetSelection}
                  disabled={starting || (!selectedCats.size && !selectedCities.size)}
                >
                  Seçimi sıfırla
                </button>
              </div>
            </div>

            {bigRun && (
              <p className="bs-warn">
                <AlertTriangle size={15} strokeWidth={2} aria-hidden="true" />
                Bu büyük bir tarama: {taskCount} görev oluşacak, saatler sürebilir.
              </p>
            )}
            <p className="text-muted small">
              Tarama başladıktan sonra sekmeyi kapatabilirsiniz; görevler veritabanında saklanır ve
              servis yeniden başlasa da kaldığı yerden devam eder.
            </p>
          </section>
        </>
      )}

      {tab === "takip" && (
        <>
          {!runId && (
            <section className="card card__pad mb-14">
              <div className="bs-section-head">
                <div>
                  <h3>Tarama ve geçmiş</h3>
                  <p className="text-muted small">
                    Açık bir tarama yok. Yeni bir tarama başlatın ya da aşağıdaki geçmiş
                    taramalardan birini açın.
                  </p>
                </div>
                <button type="button" className="btn btn--primary btn--sm" onClick={() => setTab("kurulum")}>
                  Yeni tarama
                </button>
              </div>
            </section>
          )}

          {runId && !detail && <p className="text-muted small">Tarama durumu yükleniyor…</p>}

          {detail && counts && statusInfo && (
            <>
              <section className="card card__pad mb-14">
                <div className="bs-section-head">
                  <div>
                    <h3>
                      Tarama <span className="text-muted small">{detail.runId}</span>
                    </h3>
                    <p className="text-muted small">
                      Başlatıldı: {formatTime(detail.created)} · Son işlem: {formatTime(detail.updated)}
                    </p>
                  </div>
                  <Badge tone={statusInfo.tone}>{statusInfo.label}</Badge>
                </div>

                <div className="bs-progress">
                  <div className="bs-progress__head">
                    <span>Genel ilerleme</span>
                    <strong>{overallPercent}%</strong>
                  </div>
                  <div
                    className="bs-bar bs-bar--lg"
                    role="progressbar"
                    aria-valuenow={overallPercent}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-label="Genel ilerleme"
                  >
                    <span style={{ width: `${overallPercent}%` }} />
                  </div>
                  <p className="text-muted small">
                    {counts.total - counts.pending - counts.running} / {counts.total} görev
                    sonuçlandı · {counts.running} çalışıyor · {counts.pending} bekliyor
                  </p>
                </div>

                <h4 className="bs-subtitle">Görev durumu</h4>
                <div className="bs-facts">
                  {[
                    ["Bekleyen", counts.pending],
                    ["Devam eden", counts.running],
                    ["Tamamlanan", counts.done],
                    ["Başarısız", counts.failed],
                    ["Atlanan", counts.skipped],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="bs-fact">
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                </div>

                <h4 className="bs-subtitle">Bulunan kayıtlar</h4>
                <div className="bs-facts">
                  {[
                    ["Bulunan", counts.found],
                    ["Yeni eklenen", counts.added],
                    ["Mükerrer", counts.duplicates],
                    ["Reddedilen", counts.rejected],
                    ["Yayınlanan", counts.published],
                  ].map(([label, value]) => (
                    <div key={String(label)} className="bs-fact">
                      <span>{label}</span>
                      <strong>{value}</strong>
                    </div>
                  ))}
                </div>
                {counts.rejected > 0 && (
                  <p className="text-muted small">
                    Reddedilen adaylar: telefon/adres/ad bilgisi eksik ya da işletme kapalı.
                  </p>
                )}
                {counts.errors > 0 && (
                  <p className="text-muted small">Kayıt hatası: {counts.errors} firma eklenemedi.</p>
                )}

                <div className="bs-live" role="status" aria-live="polite">
                  <p className="bs-live__head">
                    <span className={`bs-live__dot ${detail.status === "running" ? "is-on" : ""}`} aria-hidden="true" />
                    Şu anda taranıyor
                  </p>
                  {detail.current.length === 0 ? (
                    <p className="small text-muted">
                      {detail.status === "running"
                        ? "Sıradaki görev hazırlanıyor…"
                        : "Şu anda çalışan görev yok."}
                    </p>
                  ) : (
                    detail.current.map((task) => (
                      <p key={task.id} className="bs-live__task">
                        <strong>{task.city}</strong>
                        <span aria-hidden="true">›</span>
                        <strong>{task.district || "Tüm ilçeler"}</strong>
                        <span aria-hidden="true">›</span>
                        <strong>{task.category}</strong>
                        <span className="text-muted small">· başladı {formatClock(task.started)}</span>
                      </p>
                    ))
                  )}
                  {detail.lastEvent && <p className="small text-muted">{detail.lastEvent}</p>}
                </div>

                <div className="bs-actions">
                  {detail.status === "running" && (
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={busy}
                      onClick={() => void runAction(pauseRun)}
                    >
                      <Pause size={15} strokeWidth={2.1} aria-hidden="true" />
                      Duraklat
                    </button>
                  )}
                  {detail.status === "paused" && (
                    <button
                      type="button"
                      className="btn btn--primary"
                      disabled={busy}
                      onClick={() => void runAction(resumeRun)}
                    >
                      <Play size={15} strokeWidth={2.1} aria-hidden="true" />
                      Devam et
                    </button>
                  )}
                  {detail.status === "done" && counts.failed > 0 && (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => void runAction(resumeRun)}
                    >
                      <Play size={15} strokeWidth={2.1} aria-hidden="true" />
                      Taramayı sürdür
                    </button>
                  )}
                  {detail.status !== "stopped" && detail.status !== "done" && (
                    <button
                      type="button"
                      className="btn btn--danger"
                      disabled={busy}
                      onClick={() => void runAction(stopRun)}
                    >
                      <Square size={14} strokeWidth={2.1} aria-hidden="true" />
                      Durdur
                    </button>
                  )}
                  {counts.failed > 0 && (
                    <button
                      type="button"
                      className="btn"
                      disabled={busy}
                      onClick={() => void runAction(retryFailed)}
                    >
                      <RotateCcw size={15} strokeWidth={2.1} aria-hidden="true" />
                      Başarısızları tekrar dene ({counts.failed})
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn"
                    disabled={publishing || counts.added === 0}
                    onClick={() => void publishEligible()}
                  >
                    {publishing ? "Yayınlanıyor…" : "Uygun firmaları yayınla"}
                  </button>
                </div>
                {detail.lastError && (
                  <p className="bs-error-text small" title={detail.lastError}>
                    Son hata: {explainError(detail.lastError)}
                  </p>
                )}
                {publishNote && <p className="small">{publishNote}</p>}
                <p className="text-muted small">
                  Yayınlama, mevcut güvenli yoldan (admin oturumu + yayın RPC'si) yapılır; yalnız telefon
                  ve adresi bulunan firmalar yayına uygun sayılır. Satış aday havuzuna hiçbir kayıt aktarılmaz.
                </p>
              </section>

              <section className="card card__pad mb-14">
                <h3>Şehir bazında ilerleme</h3>
                <div className="table-wrap table-wrap--cards">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Şehir</th>
                        <th>İlerleme</th>
                        <th>Bulunan</th>
                        <th>Yeni</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.perCity.map((row) => (
                        <ProgressRow key={row.city ?? "-"} label={row.city ?? "-"} row={row} />
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="card card__pad mb-14">
                <h3>Kategori bazında ilerleme</h3>
                <div className="table-wrap table-wrap--cards">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Kategori</th>
                        <th>İlerleme</th>
                        <th>Bulunan</th>
                        <th>Yeni</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.perCategory.map((row) => (
                        <ProgressRow key={row.category ?? "-"} label={row.category ?? "-"} row={row} />
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="card card__pad mb-14">
                <h3>Hatalar</h3>
                {problems.length === 0 ? (
                  <p className="text-muted small">Hata yok.</p>
                ) : (
                  <ul className="bs-problems">
                    {problems.slice(0, 10).map((problem, index) => (
                      <li key={`${problem.kind}-${index}`}>
                        <Badge tone={problem.kind === "task" ? "red" : "orange"}>
                          {problem.kind === "task" ? "görev" : "firma"}
                        </Badge>
                        <div>
                          <strong>{problem.label}</strong>
                          <p className="small" title={problem.message}>
                            {explainError(problem.message)}
                          </p>
                          <span className="text-muted small">{formatTime(problem.at)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}

          <section className="card card__pad">
            <div className="bs-section-head">
              <h3>Önceki taramalar</h3>
              <button
                type="button"
                className="btn btn--sm btn--ghost"
                onClick={() => void listRuns().then(setHistory).catch(handleError)}
              >
                Listeyi yenile
              </button>
            </div>
            {history.length === 0 ? (
              <p className="text-muted small">Henüz tarama yok.</p>
            ) : (
              <div className="bs-history">
                {history.map((run) => {
                  const percent = percentOf(run.counts);
                  return (
                    <div key={run.runId} className="bs-history__row">
                      <div className="bs-history__main">
                        <div className="bs-inline">
                          <Badge tone={RUN_STATUS[run.status].tone}>{RUN_STATUS[run.status].label}</Badge>
                          <strong>{run.runId}</strong>
                          <span className="text-muted small">{formatTime(run.created)}</span>
                        </div>
                        <div className="bs-history__bar">
                          <div
                            className="bs-bar"
                            role="progressbar"
                            aria-valuenow={percent}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={`${run.runId} ilerlemesi`}
                          >
                            <span style={{ width: `${percent}%` }} />
                          </div>
                          <span className="text-muted small">
                            {run.counts.done + run.counts.failed + run.counts.skipped}/{run.counts.total} görev ·{" "}
                            {run.counts.added} yeni · {run.counts.duplicates} mükerrer · {run.counts.found} bulunan
                          </span>
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn--sm btn--ghost"
                        onClick={() => openRun(run.runId)}
                      >
                        Aç
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}

      {confirmOpen && (
        <div
          role="presentation"
          className="modal-backdrop"
          onClick={() => setConfirmOpen(false)}
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="bs-confirm-title"
            className="card card__pad"
            onClick={(event) => event.stopPropagation()}
            style={{ width: "min(100%, 540px)" }}
          >
            <h3 id="bs-confirm-title">Tarama başlatılsın mı?</h3>
            <p className="text-muted small">
              Bu adım yanlışlıkla büyük tarama başlatmayı önler. Görevler oluşturulduktan sonra
              duraklatıp sürdürebilirsiniz.
            </p>

            <div className="bs-summary__grid bs-summary__grid--compact">
              <div className="bs-summary__cell">
                <span>Kategori</span>
                <strong>{selectedCats.size}</strong>
              </div>
              <div className="bs-summary__cell">
                <span>Şehir</span>
                <strong>{selectedCities.size}</strong>
              </div>
              <div className="bs-summary__cell">
                <span>İlçe</span>
                <strong>{districtTotal}</strong>
              </div>
              <div className="bs-summary__cell bs-summary__cell--total">
                <span>Görev</span>
                <strong>{taskCount}</strong>
              </div>
            </div>

            <ul className="bs-confirm-list small">
              <li>
                <strong>Kategoriler:</strong>{" "}
                {selectedCategoryNames.slice(0, 4).join(", ")}
                {selectedCategoryNames.length > 4 ? ` +${selectedCategoryNames.length - 4} kategori` : ""}
              </li>
              <li>
                <strong>Şehirler:</strong>                 {selectedCityList.slice(0, 6).join(", ")}
                {selectedCities.size > 6 ? ` +${selectedCities.size - 6} şehir` : ""}
              </li>
              <li>
                <strong>Kapsam:</strong> {maxPages} sayfa (≈{maxPages * 20} firma/görev) ·{" "}
                {concurrency} eşzamanlı görev ·{" "}
                {skipCompleted ? "tamamlananlar atlanır" : "tamamlananlar yeniden taranır"}
              </li>
            </ul>

            {bigRun && (
              <div className="bs-confirm-warning">
                <p className="bs-warn">
                  <AlertTriangle size={15} strokeWidth={2} aria-hidden="true" />
                  {taskCount} görev uzun sürebilir. Yine de başlatmak için onaylayın.
                </p>
                <label className="bs-check">
                  <input
                    type="checkbox"
                    checked={confirmAck}
                    onChange={(event) => setConfirmAck(event.target.checked)}
                  />
                  Bu büyüklükte taramayı başlatmak istediğimi onaylıyorum.
                </label>
              </div>
            )}

            <div className="form-row mt-14">
              <button
                type="button"
                className="btn btn--primary"
                autoFocus
                disabled={starting || (bigRun && !confirmAck)}
                onClick={() => void confirmRun()}
              >
                {starting ? "Kuyruk oluşturuluyor…" : `Taramayı başlat (${taskCount} görev)`}
              </button>
              <button type="button" className="btn" onClick={() => setConfirmOpen(false)}>
                Vazgeç
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function ProgressRow({ label, row }: { label: string; row: BulkProgressRow }) {
  const settled = settledOf(row);
  const percent = percentOf(row);
  return (
    <tr>
      <td data-label="Ad">{label}</td>
      <td data-label="İlerleme">
        <div className="bs-bar" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}>
          <span style={{ width: `${percent}%` }} />
        </div>
        <span className="text-muted small">
          {settled}/{row.total} · {row.done} tamam, {row.running} çalışıyor, {row.pending} bekliyor
          {row.failed ? `, ${row.failed} hata` : ""}
        </span>
      </td>
      <td data-label="Bulunan">{row.found}</td>
      <td data-label="Yeni">{row.added}</td>
    </tr>
  );
}
