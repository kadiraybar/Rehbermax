import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ArrowDownCircle,
  ArrowUpCircle,
  EyeOff,
  Pencil,
  Plus,
  Star,
  StarOff,
  Store,
  Trash2,
} from "lucide-react";
import { PanelHead } from "./AdminLayout";
import { FirmTabs } from "./PageTabs";
import { Badge, EmptyState, ErrorBanner, Field, InfoBanner } from "../components/ui";
import {
  FirmFilterField,
  FirmFilters,
  FirmIdentity,
  FirmMenu,
  useFirmRowMenus,
} from "../components/FirmList";
import LocationSelect from "../components/LocationSelect";
import { useActor } from "../lib/auth";
import { useLiveDataRevision } from "../lib/liveData";
import { formatDateTime } from "../lib/format";
import { findCityByName } from "../lib/location";
import {
  addDistrict,
  companyDeletionImpact,
  createCity,
  createCompany,
  deleteCompany,
  listCategories,
  listCities,
  listCompanies,
  listReps,
  refreshPublishSnapshot,
  setCompanyArchived,
  setCompanyPublished,
  updateCompany,
} from "../lib/repo";
import type { CompanyDeletionImpact, CompanyDraft } from "../lib/repo";
import type { Company } from "../lib/types";
import { normalizeSearch } from "../lib/slug";
import {
  CONTENT_ENGINE_VERSION,
  buildCompanyContent,
  contentEligibility,
  normalizeServices,
  type ContentField,
} from "../lib/companyContent";
import { AddressFields } from "./AddressFields";
import CategorySelect from "../components/CategorySelect";
import CompanyLocationMap, { type LocationPinSource } from "../components/CompanyLocationMap";

/**
 * Kalıcı silme onayındaki ilişki dökümü. Her satır tür + sayı + akıbet:
 * engel (silinmez), silinir (firma ile cascade) veya korunur (bağ kopar).
 */
function deletionRows(impact: CompanyDeletionImpact) {
  return [
    { label: "Satış", count: impact.sales, effect: "engel" },
    { label: "Ödeme / tahsilat", count: impact.payments, effect: "engel" },
    { label: "Üyelik", count: impact.memberships, effect: "engel" },
    { label: "Temsilci komisyonu", count: impact.commissions, effect: "engel" },
    { label: "Ekip lideri hakedişi", count: impact.teamCommissions, effect: "engel" },
    { label: "Etkileşim sayacı", count: impact.engagementCounters, effect: "silinir" },
    { label: "Etkileşim bildirimi", count: impact.engagementNotifications, effect: "silinir" },
    { label: "Dönüştürülmüş aday", count: impact.convertedLeads, effect: "korunur" },
    { label: "Denetim kaydı", count: impact.auditEntries, effect: "korunur" },
  ] as const;
}

/** Tablo sayfası başına satır — DOM maliyeti toplam kayıt sayısından bağımsız. */
const PAGE_SIZE = 100;
/** Arama girdisi bu süre sessiz kalırsa filtre uygulanır (tuş başına tam tarama yok). */
const SEARCH_DEBOUNCE_MS = 250;

/** Satır başına yeni nesne üretilmesin: tek tarih biçimleyici tüm sayfada ortak. */
const dateFormat = new Intl.DateTimeFormat("tr-TR", { dateStyle: "medium" });

export default function AdminCompanies() {
  useLiveDataRevision();
  const actor = useActor();
  const [q, setQ] = useState("");
  const [qApplied, setQApplied] = useState("");
  const [page, setPage] = useState(1);
  const [catFilter, setCatFilter] = useState("");
  const [provinceFilter, setProvinceFilter] = useState("");
  const [districtFilter, setDistrictFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<
    "all" | "published" | "unpublished" | "archived"
  >("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Company | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [archiveTarget, setArchiveTarget] = useState<{
    company: Company;
    archived: boolean;
  } | null>(null);
  /** Toplu işlem seçimi — yalnız GÖRÜNEN (filtrelenmiş) satırlar işaretlenebilir. */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [tick, setTick] = useState(0);

  /** Satır işlem menüleri: dışarı tıklama ve Esc ile kapanır (ortak davranış). */
  useFirmRowMenus();

  const categories = listCategories();
  const cities = listCities();
  const reps = listReps(actor);

  /** Arama debounce: girdi her tuşta filtre taraması tetiklemesin. */
  useEffect(() => {
    const t = window.setTimeout(() => setQApplied(q), SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [q]);

  // Filtre değişince ilk sayfaya dön (yoksa boş sayfada kalınır).
  useEffect(() => {
    setPage(1);
  }, [qApplied, catFilter, provinceFilter, districtFilter, statusFilter]);

  /** id→nesne eşlemesi: satır başına .find() taraması yerine O(1). */
  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const cityById = useMemo(() => new Map(cities.map((c) => [c.id, c])), [cities]);

  const allCompanies = useMemo(
    () => listCompanies({ includeUnpublished: true }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tick],
  );

  const selectedCity = findCityByName(cities, provinceFilter);
  const cityFilter = selectedCity?.id ?? "";

  // Silme kapısı: finansal/etkileşim ilişkisi varsa canDelete=false.
  const deleteImpact = useMemo(() => {
    if (!deleteTarget) return null;
    try {
      return companyDeletionImpact(deleteTarget.id);
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleteTarget, tick]);

  const companies = useMemo(
    () =>
      allCompanies.filter((c) => {
        if (catFilter && c.categoryId !== catFilter) return false;
        if (provinceFilter) {
          // Statik listede olup veritabanında karşılığı olmayan il → eşleşme yok.
          if (!cityFilter || c.cityId !== cityFilter) return false;
        }
        if (districtFilter && c.district !== districtFilter) return false;
        // Arşiv ayrı bir durumdur: varsayılan listede görünmez, yalnız
        // "Arşiv" filtresinde listelenir.
        if (statusFilter === "archived") {
          if (!c.archivedAt) return false;
        } else {
          if (c.archivedAt) return false;
          if (statusFilter === "published" && !c.published) return false;
          if (statusFilter === "unpublished" && c.published) return false;
        }
        if (!qApplied.trim()) return true;
        const cityName = cityById.get(c.cityId)?.name ?? "";
        return `${c.name} ${c.district} ${cityName} ${c.address} ${c.phone} ${c.email ?? ""}`
          .toLocaleLowerCase("tr")
          .includes(qApplied.toLocaleLowerCase("tr").replace(/İ/g, "i").replace(/ı/g, "i"));
      }),
    [
      qApplied,
      catFilter,
      cityFilter,
      districtFilter,
      provinceFilter,
      statusFilter,
      allCompanies,
      cityById,
    ],
  );

  /**
   * Sayfalama: DOM'a yalnız o an görünen satırlar çizilir. Filtre/sıralama
   * tam liste üzerinde çalışır (davranış değişmez), yalnız render dilimlenir.
   */
  const pageCount = Math.max(1, Math.ceil(companies.length / PAGE_SIZE));
  const safePage = Math.min(page, pageCount);
  const pageRows = useMemo(
    () => companies.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [companies, safePage],
  );

  /**
   * Filtrede eski/özel ilçeler kaybolmasın: seçili ilin DB ilçeleri + o ildeki
   * firmaların mevcut ilçe değerleri ortak listeye eklenir.
   */
  const extraDistrictNames = useMemo(() => {
    if (!selectedCity) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    const candidates = [
      ...selectedCity.districts,
      ...allCompanies.filter((c) => c.cityId === selectedCity.id).map((c) => c.district),
    ];
    for (const raw of candidates) {
      const name = raw.trim();
      if (!name) continue;
      const key = normalizeSearch(name);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(name);
    }
    return out;
  }, [selectedCity, allCompanies]);

  const hasFilters = Boolean(
    q.trim() || catFilter || provinceFilter || districtFilter || statusFilter !== "all",
  );

  function clearFilters() {
    setQ("");
    setQApplied(""); // debounce beklemeden temizlensin
    setCatFilter("");
    setProvinceFilter("");
    setDistrictFilter("");
    setStatusFilter("all");
  }

  function refresh() {
    setTick((t) => t + 1);
  }

  async function handleAction(fn: () => void | Promise<void>) {
    setError(null);
    setNotice(null);
    try {
      await fn();
      refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : "İşlem başarısız.");
    }
  }

  /* ------- Toplu işlemler (O-8 sonrası canlığrafik tur) -------
   * Türetilmiş topluluklar memo'lanır: satır seçimi (selected değişimi) her
   * seferinde 13K+ kaydı yeniden taramasın. */

  const selectedRows = useMemo(
    () => companies.filter((c) => selected.has(c.id)),
    [companies, selected],
  );
  const unpublishedRows = useMemo(
    () => companies.filter((c) => !c.published && !c.archivedAt),
    [companies],
  );
  const archivedCount = useMemo(
    () => allCompanies.filter((c) => c.archivedAt).length,
    [allCompanies],
  );
  const activeCount = allCompanies.length - archivedCount;
  const allSelected = companies.length > 0 && selectedRows.length === companies.length;
  /** Tek şehirli kurulumda konum sütununda yalnız ilçe gösterilir. */
  const singleCity = useMemo(
    () => new Set(companies.map((c) => c.cityId)).size === 1,
    [companies],
  );

  function toggleRow(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleAll() {
    setSelected(allSelected ? new Set() : new Set(companies.map((c) => c.id)));
  }

  /**
   * Toplu yayın/geri alma — her firma BAĞIMSIZ denenir: bir firmanın ödeme
   * guard'ına takılması diğerlerinin işlenmesini durdurmaz. Sonuç, kaç firmanın
   * değiştiği + başarısızların adı ve nedeniyle birlikte raporlanır.
   */
  async function applyPublished(
    targets: ReturnType<typeof listCompanies>,
    published: boolean,
    verb: { done: string; failed: string },
  ) {
    const failed: Array<{ name: string; reason: string }> = [];
    let ok = 0;
    for (const c of targets) {
      try {
        // Yayın yalnız güvenli yola (canlıda 0016 RPC) gider; sunucu satış +
        // onaylı ödeme şartını ve admin yetkisini kendisi doğrular.
        await setCompanyPublished(c.id, published, actor, undefined, {
          refreshSnapshot: false,
        });
        ok += 1;
      } catch (err) {
        failed.push({
          name: c.name,
          reason: err instanceof Error ? err.message : "bilinmeyen hata",
        });
      }
    }
    // Toplu iş: snapshot bir kez hizalanır (satır başına tam okuma yapılmaz).
    if (ok > 0) await refreshPublishSnapshot();
    setSelected(new Set());
    setError(null);
    setNotice(null);
    if (failed.length) {
      setNotice(ok ? `${ok} firma ${verb.done}.` : null);
      setError(
        `${ok ? `${ok} firma ${verb.done}; ` : ""}${failed.length} firma ${verb.failed} → ${failed
          .map((f) => `${f.name} (${f.reason})`)
          .join("; ")}`,
      );
    } else {
      setNotice(`${ok} firma ${verb.done}.`);
    }
    refresh();
  }

  /** Toplu değişiklik — yalnız durumun gerçekten değiştiği satırlara dokunulur. */
  async function bulkSetPublished(published: boolean) {
    const targets = selectedRows.filter((c) => !c.archivedAt && c.published !== published);
    if (!targets.length) {
      const archivedSelected = selectedRows.filter((c) => c.archivedAt).length;
      setNotice(
        archivedSelected
          ? "Arşivdeki firmalar toplu yayın işlemine alınmaz; önce arşivden çıkarın."
          : published
            ? `Seçili ${selectedRows.length} firma zaten yayında.`
            : `Seçili ${selectedRows.length} firma zaten yayın dışında.`,
      );
      return;
    }
    await applyPublished(
      targets,
      published,
      published
        ? { done: "yayına alındı", failed: "yayına alınamadı" }
        : { done: "yayından kaldırıldı", failed: "yayından kaldırılamadı" },
    );
  }

  /** HEPSİNİ YAYINA AL — görüntülenen (filtrelenmiş) listedeki yayın-dışı firmalar. */
  async function publishAllVisible() {
    if (!unpublishedRows.length) {
      setNotice("Listede yayın dışı firma yok — her şey zaten yayında.");
      return;
    }
    await applyPublished(unpublishedRows, true, { done: "yayına alındı", failed: "yayına alınamadı" });
  }

  /** Kalıcı silme: modal + yazılı firma adı onayı + ilişki guard'ı. */
  async function performDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    await handleAction(async () => {
      await deleteCompany(target.id, actor);
      setDeleteTarget(null);
      setDeleteConfirm("");
      setSelected((prev) => {
        const next = new Set(prev);
        next.delete(target.id);
        return next;
      });
      setNotice(`${target.name} kalıcı olarak silindi.`);
    });
  }

  /** Arşivle / arşivden çıkar: ilişkili kayıtlara dokunulmaz. */
  async function performArchive() {
    if (!archiveTarget) return;
    const target = archiveTarget;
    await handleAction(async () => {
      await setCompanyArchived(target.company.id, target.archived, actor);
      setArchiveTarget(null);
      setNotice(
        target.archived
          ? `${target.company.name} arşivlendi. Satış, üyelik, komisyon ve etkileşim kayıtları korundu.`
          : `${target.company.name} arşivden çıkarıldı. Yayına almak için “Yayına al” işlemini kullanın.`,
      );
    });
  }

  return (
    <div className="panel-content">
      <PanelHead
        title="Firmalar"
        action={
          <div style={{ display: "flex", gap: 10 }}>
            <button className="btn" onClick={() => void publishAllVisible()} disabled={creating || unpublishedRows.length === 0}>
              <ArrowUpCircle size={16} strokeWidth={1.9} aria-hidden="true" />
              Hepsini yayına al{!creating && unpublishedRows.length ? ` (${unpublishedRows.length})` : ""}
            </button>
            <button className="btn btn--primary" onClick={() => setCreating((c) => !c)}>
              {creating ? (
                "Kapat"
              ) : (
                <>
                  <Plus size={16} strokeWidth={2.1} aria-hidden="true" />
                  Yeni firma
                </>
              )}
            </button>
          </div>
        }
      />
      <FirmTabs />

      {error && <ErrorBanner message={error} />}
      {!error && notice && <InfoBanner>{notice}</InfoBanner>}

      {creating ? (
        <CompanyForm
          categories={categories}
          cities={cities}
          reps={reps}
          onCancel={() => setCreating(false)}
          onSubmit={(draft) =>
            handleAction(() => {
              createCompany(draft, actor);
              setCreating(false);
            })
          }
        />
      ) : (
        <>
          <FirmFilters
            total={statusFilter === "archived" ? archivedCount : activeCount}
            shown={companies.length}
            unit="firma"
            hasFilters={hasFilters}
            onClear={clearFilters}
            label="Firma listesi filtreleri"
            extra={
              unpublishedRows.length || archivedCount ? (
                <span className="text-muted small">
                  {unpublishedRows.length ? `${unpublishedRows.length} yayın dışı` : ""}
                  {unpublishedRows.length && archivedCount ? " · " : ""}
                  {archivedCount ? `${archivedCount} arşivde` : ""}
                </span>
              ) : undefined
            }
          >
            <FirmFilterField label="Firma ara" wide>
              <input
                className="input"
                type="search"
                placeholder="Firma adı, telefon veya e-posta…"
                aria-label="Firma ara"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </FirmFilterField>
            <FirmFilterField label="Kategori">
              <CategorySelect
                className="filter-category"
                categories={categories}
                value={catFilter}
                onChange={setCatFilter}
                allLabel="Tüm kategoriler"
                ariaLabel="Kategori filtresi"
              />
            </FirmFilterField>
            <FirmFilterField label="Yayın durumu">
              <select
                className="input"
                aria-label="Yayın durumu"
                value={statusFilter}
                onChange={(e) =>
                  setStatusFilter(
                    e.target.value as "all" | "published" | "unpublished" | "archived",
                  )
                }
              >
                <option value="all">Aktif kayıtlar</option>
                <option value="published">Yayında</option>
                <option value="unpublished">Yayın dışı / onay bekleyen</option>
                <option value="archived">Arşiv ({archivedCount})</option>
              </select>
            </FirmFilterField>
            <FirmFilterField label="Konum" full plain>
              <LocationSelect
                className="filter-location"
                value={{ province: provinceFilter, district: districtFilter }}
                onChange={(next) => {
                  setProvinceFilter(next.province);
                  setDistrictFilter(next.district);
                }}
                labelProvince="İl filtresi"
                labelDistrict="İlçe filtresi"
                placeholderProvince="İl ara…"
                placeholderDistrict="İlçe ara…"
                extraProvinces={cities.map((city) => city.name)}
                extraDistricts={extraDistrictNames}
                clearable
              />
            </FirmFilterField>
          </FirmFilters>
        </>
      )}

      {!creating && companies.length === 0 ? (
        <EmptyState
          icon={<Store size={30} strokeWidth={1.5} aria-hidden="true" />}
          title="Firma bulunamadı"
          description="Arama/filtre kriterlerinizi değiştirin."
        />
      ) : null}

      {!creating && statusFilter !== "archived" && selectedRows.length > 0 && (
        <div className="card card__pad mb-14" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <strong>{selectedRows.length} firma seçili</strong>
          <button className="btn btn--sm" onClick={() => void bulkSetPublished(true)}>
            <ArrowUpCircle size={15} strokeWidth={1.9} aria-hidden="true" />
            Yayına al ({selectedRows.filter((c) => !c.published && !c.archivedAt).length})
          </button>
          <button className="btn btn--sm" onClick={() => void bulkSetPublished(false)}>
            <ArrowDownCircle size={15} strokeWidth={1.9} aria-hidden="true" />
            Yayından al ({selectedRows.filter((c) => c.published && !c.archivedAt).length})
          </button>
          <span className="text-muted small">
            Kalıcı silme yalnız satır menüsünden, firma adı onayıyla yapılır.
          </span>
          <button className="btn btn--sm btn--ghost" onClick={() => setSelected(new Set())}>
            Seçimi bırak
          </button>
        </div>
      )}

      {!creating && companies.length > 0 && (
        <div className="table-wrap table-wrap--cards">
          <table className="table table--rows companies-table">
            <thead>
              <tr>
                <th style={{ width: 34 }}>
                  <input
                    type="checkbox"
                    checked={allSelected}
                    onChange={toggleAll}
                    aria-label="Tümünü seç / bırak"
                  />
                </th>
                <th>Firma</th>
                <th>Durum</th>
                <th>Kayıt tarihi</th>
                <th style={{ width: 54 }}>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((co) => {
                const category = categoryById.get(co.categoryId);
                return (
                  <tr key={co.id}>
                    <td data-label="" className="cell-check">
                      <input
                        type="checkbox"
                        checked={selected.has(co.id)}
                        onChange={() => toggleRow(co.id)}
                        aria-label={`${co.name} seç`}
                      />
                    </td>
                    <td data-label="Firma">
                      <FirmIdentity
                        name={co.name}
                        images={co.images}
                        category={category?.name ?? "Kategorisiz"}
                        place={locationLabel(co, cityById, singleCity)}
                        phone={co.phone || undefined}
                      />
                    </td>
                    <td data-label="Durum">
                      <div className="badge-stack">
                        {co.archivedAt ? (
                          <Badge tone="orange">Arşivde</Badge>
                        ) : (
                          <Badge tone={co.published ? "green" : "gray"}>
                            {co.published ? "Yayında" : "Yayın dışı"}
                          </Badge>
                        )}
                        {co.featured && <Badge tone="blue">Öne çıkan</Badge>}
                      </div>
                    </td>
                    <td data-label="Kayıt tarihi" className="small text-muted nowrap">
                      {dateFormat.format(new Date(co.createdAt))}
                    </td>
                    <td data-label="İşlem">
                      <FirmMenu
                        label={`${co.name} işlemleri`}
                        items={[
                          {
                            label: co.featured ? "Öne çıkarmayı bırak" : "Öne çıkar",
                            icon: co.featured ? (
                              <StarOff size={15} strokeWidth={1.9} aria-hidden="true" />
                            ) : (
                              <Star size={15} strokeWidth={1.9} aria-hidden="true" />
                            ),
                            onSelect: () =>
                              handleAction(() => {
                                updateCompany(co.id, { featured: !co.featured }, actor);
                              }),
                          },
                          {
                            label: editingId === co.id ? "Düzenlemeyi kapat" : "Düzenle",
                            icon: <Pencil size={15} strokeWidth={1.9} aria-hidden="true" />,
                            onSelect: () => setEditingId(editingId === co.id ? null : co.id),
                          },
                          // Arşivli firma için yayın aksiyonu gösterilmez; önce arşivden çıkar.
                          ...(co.archivedAt
                            ? []
                            : [
                                co.published
                                  ? {
                                      label: "Yayından kaldır",
                                      icon: (
                                        <EyeOff
                                          size={15}
                                          strokeWidth={1.9}
                                          aria-hidden="true"
                                        />
                                      ),
                                      onSelect: () =>
                                        void handleAction(async () => {
                                          await setCompanyPublished(co.id, false, actor);
                                          setNotice(`${co.name} yayından kaldırıldı.`);
                                        }),
                                    }
                                  : {
                                      label: "Yayına al",
                                      icon: (
                                        <ArrowUpCircle
                                          size={15}
                                          strokeWidth={1.9}
                                          aria-hidden="true"
                                        />
                                      ),
                                      onSelect: () =>
                                        void handleAction(async () => {
                                          await setCompanyPublished(co.id, true, actor);
                                          setNotice(`${co.name} yayına alındı.`);
                                        }),
                                    },
                              ]),
                          {
                            label: co.archivedAt ? "Arşivden çıkar" : "Arşivle",
                            icon: co.archivedAt ? (
                              <ArchiveRestore size={15} strokeWidth={1.9} aria-hidden="true" />
                            ) : (
                              <Archive size={15} strokeWidth={1.9} aria-hidden="true" />
                            ),
                            onSelect: () =>
                              setArchiveTarget({ company: co, archived: !co.archivedAt }),
                          },
                          // Yıkıcı işlem yalnız admin hesabında görünür; asıl kapı
                          // repo.requireAdmin + 0020/0021 RPC ve trigger'dadır.
                          ...(actor.role === "admin"
                            ? [
                                {
                                  label: "Kalıcı sil",
                                  icon: (
                                    <Trash2 size={15} strokeWidth={1.9} aria-hidden="true" />
                                  ),
                                  tone: "danger" as const,
                                  onSelect: () => {
                                    setDeleteConfirm("");
                                    setDeleteTarget(co);
                                  },
                                },
                              ]
                            : []),
                        ]}
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Sayfalama — DOM'da yalnız görünen satırlar; toplam/ filtre davranışı değişmez. */}
      {!creating && companies.length > PAGE_SIZE && (
        <nav
          aria-label="Firma listesi sayfaları"
          style={{
            display: "flex",
            gap: 10,
            alignItems: "center",
            justifyContent: "flex-end",
            flexWrap: "wrap",
            marginTop: 12,
          }}
        >
          <span className="small text-muted">
            {companies.length} kayıttan {(safePage - 1) * PAGE_SIZE + 1}–
            {Math.min(safePage * PAGE_SIZE, companies.length)} arası · Sayfa {safePage}/
            {pageCount}
          </span>
          <button
            className="btn btn--sm"
            onClick={() => setPage(1)}
            disabled={safePage <= 1}
            aria-label="İlk sayfa"
          >
            «
          </button>
          <button
            className="btn btn--sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={safePage <= 1}
          >
            Önceki
          </button>
          <button
            className="btn btn--sm"
            onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
            disabled={safePage >= pageCount}
          >
            Sonraki
          </button>
          <button
            className="btn btn--sm"
            onClick={() => setPage(pageCount)}
            disabled={safePage >= pageCount}
            aria-label="Son sayfa"
          >
            »
          </button>
        </nav>
      )}

      {editingId && !creating && (
        <EditCompany
          key={editingId}
          companyId={editingId}
          categories={categories}
          cities={cities}
          reps={reps}
          onCancel={() => setEditingId(null)}
        />
      )}
      {archiveTarget && (
        <div
          role="presentation"
          onClick={() => setArchiveTarget(null)}
          className="modal-backdrop"
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="archive-company-title"
            className="card card__pad"
            onClick={(e) => e.stopPropagation()}
            style={{ width: "min(100%,500px)" }}
          >
            <h3 id="archive-company-title">
              {archiveTarget.archived ? "Firma arşivlensin mi?" : "Firma arşivden çıkarılsın mı?"}
            </h3>
            <p>
              <strong>{archiveTarget.company.name}</strong>
              {archiveTarget.archived ? " arşivlenecek." : " arşivden çıkarılacak."}
            </p>
            {archiveTarget.archived ? (
              <>
                <p className="text-muted">
                  Firma sitede görünmez olur ve yayından kaldırılır. Satış, ödeme, üyelik,
                  temsilci komisyonu, ekip hakedişi, etkileşim ve denetim kayıtları silinmez.
                </p>
                <p className="text-muted">
                  Bu işlem geri alınabilir: “Arşivden çıkar” ile kaydı geri getirebilirsiniz.
                  Arşivden çıkarmak firmayı otomatik yayına almaz.
                </p>
              </>
            ) : (
              <p className="text-muted">
                Firma varsayılan listeye döner ancak yayın dışı kalır. Yayına almak için ayrıca
                “Yayına al” işlemini kullanın.
              </p>
            )}
            {error && <ErrorBanner message={error} />}
            <div className="form-row mt-14">
              <button className="btn btn--primary" onClick={() => void performArchive()}>
                {archiveTarget.archived ? "Arşivle" : "Arşivden çıkar"}
              </button>
              <button className="btn" onClick={() => setArchiveTarget(null)}>
                Vazgeç
              </button>
            </div>
          </section>
        </div>
      )}

      {deleteTarget && (
        <div
          role="presentation"
          onClick={() => setDeleteTarget(null)}
          className="modal-backdrop"
        >
          <section
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-company-title"
            className="card card__pad"
            onClick={(e) => e.stopPropagation()}
            style={{ width: "min(100%,520px)" }}
          >
            <h3 id="delete-company-title">Firma kalıcı olarak silinsin mi?</h3>
            <p>
              <strong>{deleteTarget.name}</strong>{" "}
              {deleteImpact?.canDelete ? (
                <>
                  kalıcı olarak silinecek. <strong>Bu işlem geri alınamaz.</strong>
                </>
              ) : (
                "firması için kalıcı silme değerlendirmesi:"
              )}
            </p>

            {!deleteImpact ? (
              <ErrorBanner message="Firmanın ilişkili kayıtları kontrol edilemedi; silme yapılmadı." />
            ) : (
              <>
                <div
                  className="card card__pad mt-14"
                  style={{
                    borderColor: deleteImpact.canDelete
                      ? "var(--success, #1a7f37)"
                      : "var(--danger, #b42318)",
                  }}
                >
                  <p style={{ margin: 0, display: "flex", gap: 8, alignItems: "center" }}>
                    {!deleteImpact.canDelete && (
                      <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
                    )}
                    <strong>
                      {deleteImpact.canDelete
                        ? "Silinebilir"
                        : deleteImpact.financial
                          ? "Finansal geçmiş korunarak silme için özel işlem gerekiyor"
                          : "İlişkili kayıtlar nedeniyle silinemez"}
                    </strong>
                  </p>
                  <ul className="small" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                    {deletionRows(deleteImpact).map((row) => (
                      <li key={row.label}>
                        <strong>{row.label}:</strong> {row.count} kayıt
                        {row.count > 0
                          ? row.effect === "engel"
                            ? " — silmeyi engelliyor"
                            : row.effect === "silinir"
                              ? " — firma ile birlikte silinecek"
                              : " — korunacak"
                          : ""}
                      </li>
                    ))}
                  </ul>
                </div>
                {deleteImpact.canDelete ? (
                  <label className="field mt-14">
                    <span>
                      Onay için firma adını yazın: <strong>{deleteTarget.name}</strong>
                    </span>
                    <input
                      className="input"
                      value={deleteConfirm}
                      autoFocus
                      autoComplete="off"
                      placeholder={deleteTarget.name}
                      onChange={(e) => setDeleteConfirm(e.target.value)}
                      aria-label="Firma adı onayı"
                    />
                  </label>
                ) : (
                  <p className="text-muted mt-14">
                    {deleteImpact.financial
                      ? "Satış, tahsilat, komisyon ve hakediş kayıtları silinmez veya değiştirilmez. Bu firma bu ekrandan kalıcı silinemez."
                      : "Üyelik geçmişi olan firma bu ekrandan kalıcı silinemez; üyelik kayıtları korunur."}
                  </p>
                )}
              </>
            )}

            {error && <ErrorBanner message={error} />}
            <div className="form-row mt-14">
              {deleteImpact?.canDelete ? (
                <button
                  className="btn btn--danger"
                  disabled={deleteConfirm.trim() !== deleteTarget.name}
                  onClick={() => void performDelete()}
                >
                  <Trash2 size={15} strokeWidth={1.9} aria-hidden="true" />
                  Firmayı kalıcı sil
                </button>
              ) : null}
              <button className="btn" onClick={() => setDeleteTarget(null)}>
                Vazgeç
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

/**
 * Konum etiketi. Tek şehirli kurulumda (tüm firmalar aynı şehirde) sütunu
 * daraltmak için yalnız ilçe gösterilir; şehir bilgisi title'da kalır.
 */
function locationLabel(
  co: { cityId: string; district: string },
  cityById: Map<string, ReturnType<typeof listCities>[number]>,
  districtOnly = false,
) {
  const city = cityById.get(co.cityId);
  if (!city) return co.district;
  return districtOnly ? co.district : `${city.name} / ${co.district}`;
}

/* ---------- Firma ekleme/düzenleme formu (initial verilmezse boş başlar) ---------- */
export function CompanyForm({
  categories,
  cities,
  reps,
  onSubmit,
  onCancel,
  initial,
  title = "Yeni firma ekle",
}: {
  categories: ReturnType<typeof listCategories>;
  cities: ReturnType<typeof listCities>;
  reps: ReturnType<typeof listReps>;
  onSubmit: (draft: CompanyDraft) => void | Promise<void>;
  onCancel: () => void;
  /** Önceden dolu taslak (firma düzenleme, aday→firma dönüşümü). Verilmezse boş başlar. */
  initial?: CompanyDraft;
  title?: string;
}) {
  const [draft, setDraft] = useState<CompanyDraft>(
    initial ?? {
      name: "",
      categoryId: categories[0]?.id ?? "",
      cityId: cities[0]?.id ?? "",
      district: "Merkez",
      address: "",
      phone: "",
      email: "",
      website: "",
      socials: {},
      description: "",
      // Doğrulanmış hizmet etiketleri — içerik motoru yalnız bunları kullanır.
      services: [],
      featured: false,
      // GÜVENLİK: yeni firma taslak doğar; yayına alma satış + onaylı ödeme
      // guard'ından geçen updateCompany() ile yapılır.
      published: false,
    },
  );
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string,string>>({});
  /** Hizmet etiketleri serbest metin yazılır (virgülle); kayıt normalize edilir. */
  const [servicesText, setServicesText] = useState(() => (initial?.services ?? []).join(", "));
  const actor = useActor();
  /** Seçili il adı — DB'de şehir kaydı yoksa submit sırasında oluşturulur. */
  const [addressProvince, setAddressProvince] = useState(
    () => cities.find((c) => c.id === (initial?.cityId ?? cities[0]?.id ?? ""))?.name ?? "",
  );
  /**
   * Kayıtlı konum "saved" başlar. Adres değişirse eski koordinat temizlenir;
   * yalnızca kullanıcının bu oturumda elle seçtiği pin ("manual") korunur.
   */
  const [pinSource, setPinSource] = useState<LocationPinSource | null>(() =>
    initial?.latitude !== undefined && initial?.longitude !== undefined ? "saved" : null,
  );
  const suggestionCompanies = useMemo(() => listCompanies({ includeUnpublished: true }), []);

  return (
    <div className="card card__pad mb-14">
      <h3 style={{ fontWeight: 800, marginBottom: 14 }}>{title}</h3>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          const next: Record<string,string> = {};
          if (!draft.name.trim()) next.name = "Firma adı zorunludur.";
          if (!draft.categoryId) next.categoryId = "Kategori seçin.";
          if (!addressProvince.trim()) next.cityId = "İl seçin.";
          if (!draft.district.trim()) next.district = "İlçe seçin.";
          if (!draft.phone.trim()) next.phone = "Telefon zorunludur.";
          // Mevcut kayıtlarda açıklama boş olabilir; düzenlemeyi engelleme.
          if (!initial && !draft.description.trim()) next.description = "Açıklama zorunludur.";
          setFieldErrors(next);
          if (Object.keys(next).length) return;
          try {
            let nextDraft = draft;
            if (addressProvince.trim()) {
              // İl DB'de yoksa mevcut repo fonksiyonuyla oluştur (şema değişmez).
              let city = cities.find(
                (c) => normalizeSearch(c.name) === normalizeSearch(addressProvince),
              );
              if (!city) {
                city = listCities().find(
                  (c) => normalizeSearch(c.name) === normalizeSearch(addressProvince),
                );
              }
              if (!city) {
                city = createCity(
                  addressProvince,
                  actor,
                  draft.district.trim() ? [draft.district.trim()] : undefined,
                );
              }
              nextDraft = { ...nextDraft, cityId: city.id };
              // Statik listeden seçilen ilçe şehir kaydında yoksa filtreler için ekle.
              if (
                draft.district.trim() &&
                !city.districts.some(
                  (name) => normalizeSearch(name) === normalizeSearch(draft.district),
                )
              ) {
                addDistrict(city.id, draft.district, actor);
              }
            }
            await onSubmit(nextDraft);
          } catch (err) {
            setError(err instanceof Error ? err.message : "Kayıt başarısız.");
          }
        }}
      >
        <div className="form-grid">
          <div className="form-section">Kimlik ve konum</div>
          <Field label="Firma adı" required error={fieldErrors.name}>
            <input
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              required
            />
          </Field>
          <Field label="Kategori" required error={fieldErrors.categoryId}>
            <CategorySelect
              categories={categories}
              value={draft.categoryId}
              onChange={(categoryId) => setDraft({ ...draft, categoryId })}
            />
          </Field>
          <AddressFields
            cities={cities}
            companies={suggestionCompanies}
            initialCityId={initial?.cityId ?? cities[0]?.id ?? ""}
            initialDistrict={initial?.district ?? "Merkez"}
            initialAddress={initial?.address ?? ""}
            fieldErrors={{ cityId: fieldErrors.cityId, district: fieldErrors.district }}
            onChange={(next) => {
              setAddressProvince(next.province);
              const addressChanged =
                next.cityId !== draft.cityId ||
                next.district !== draft.district ||
                next.address !== draft.address;
              const invalidate = addressChanged && pinSource !== "manual";
              setDraft((current) => ({
                ...current,
                cityId: next.cityId,
                district: next.district,
                address: next.address,
                ...(invalidate ? { latitude: undefined, longitude: undefined } : {}),
              }));
              if (invalidate) setPinSource(null);
            }}
          />
          <CompanyLocationMap
            address={draft.address}
            district={draft.district}
            province={addressProvince}
            latitude={draft.latitude}
            longitude={draft.longitude}
            // Otomatik adres araması kapalı: geocode yalnız yönetici
            // "Adresi bul" dediğinde çalışır (adres yazım hatası yanlış pin üretmesin).
            autoGeocode={false}
            onChange={(coords, source) => {
              setDraft((current) => ({
                ...current,
                latitude: coords?.latitude,
                longitude: coords?.longitude,
              }));
              setPinSource(coords ? (source === "manual" ? "manual" : "geocode") : null);
            }}
          />
          <div className="form-section">İletişim bilgileri</div>
          <Field label="Telefon" required error={fieldErrors.phone}>
            <input
              value={draft.phone}
              onChange={(e) => setDraft({ ...draft, phone: e.target.value })}
              placeholder="0272 000 00 00"
            />
          </Field>
          <Field label="E-posta">
            <input
              type="email"
              value={draft.email ?? ""}
              onChange={(e) => setDraft({ ...draft, email: e.target.value })}
            />
          </Field>
          <Field label="Web sitesi">
            <input
              value={draft.website ?? ""}
              onChange={(e) => setDraft({ ...draft, website: e.target.value })}
              placeholder="https://"
            />
          </Field>
          <Field label="Instagram kullanıcı adı">
            <input
              value={draft.socials?.instagram ?? ""}
              onChange={(e) => setDraft({ ...draft, socials: { ...draft.socials, instagram: e.target.value } })}
            />
          </Field>
          <Field label="Facebook sayfası">
            <input
              value={draft.socials?.facebook ?? ""}
              onChange={(e) => setDraft({ ...draft, socials: { ...draft.socials, facebook: e.target.value } })}
              placeholder="Sayfa adı veya profil bağlantısı"
            />
          </Field>
          <Field label="WhatsApp numarası" hint="Örn. 90555XXXXXXX">
            <input
              value={draft.socials?.whatsapp ?? ""}
              onChange={(e) => setDraft({ ...draft, socials: { ...draft.socials, whatsapp: e.target.value } })}
            />
          </Field>
          <Field
            label="Doğrulanmış hizmetler"
            hint="Virgülle ayırın (en fazla 6). İçerik önerisinde YALNIZ bu etiketler kullanılır; emin olmadığınız hizmeti yazmayın."
          >
            <input
              value={servicesText}
              onChange={(e) => {
                setServicesText(e.target.value);
                setDraft((current) => ({
                  ...current,
                  services: normalizeServices(e.target.value),
                }));
              }}
              placeholder="Örn. yağ değişimi, fren balatası"
            />
          </Field>
          <div className="form-section">Firma açıklaması</div>
          <div style={{ gridColumn: "1 / -1" }}>
            <Field
              label="Açıklama"
              required={!initial}
              hint={initial ? "Mevcut firmalarda boş bırakılabilir." : undefined}
              error={fieldErrors.description}
            >
              <textarea
                rows={3}
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                placeholder="Firmanın hizmet ve ayırt edici özelliklerini kısaca yazın…"
              />
            </Field>
          </div>
          <div className="form-section">İçerik önerisi</div>
          <div style={{ gridColumn: "1 / -1" }}>
            <ContentAssistant
              draft={draft}
              existingDescription={initial?.description ?? ""}
              categoryName={categories.find((c) => c.id === draft.categoryId)?.name ?? ""}
              cityName={cities.find((c) => c.id === draft.cityId)?.name ?? addressProvince}
              onApply={(text) => setDraft((current) => ({ ...current, description: text }))}
            />
          </div>
          <div className="form-section">Çalışma saatleri ve atama</div>
          <Field label="Hafta içi saatleri">
            <input
              value={draft.hours?.weekday ?? ""}
              onChange={(e) => setDraft({ ...draft, hours: { ...draft.hours, weekday: e.target.value, saturday: draft.hours?.saturday ?? "", sunday: draft.hours?.sunday ?? "" } })}
              placeholder="09:00 - 18:00"
            />
          </Field>
          <Field label="Cumartesi">
            <input
              value={draft.hours?.saturday ?? ""}
              onChange={(e) => setDraft({ ...draft, hours: { ...draft.hours, weekday: draft.hours?.weekday ?? "", saturday: e.target.value, sunday: draft.hours?.sunday ?? "" } })}
            />
          </Field>
          <Field label="Pazar">
            <input
              value={draft.hours?.sunday ?? ""}
              onChange={(e) => setDraft({ ...draft, hours: { ...draft.hours, weekday: draft.hours?.weekday ?? "", saturday: draft.hours?.saturday ?? "", sunday: e.target.value } })}
            />
          </Field>
          <Field label="Satış temsilcisi">
            <select
              value={draft.repId ?? ""}
              onChange={(e) => setDraft({ ...draft, repId: e.target.value || null })}
            >
              <option value="">— atanmadı —</option>
              {reps.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.code})
                </option>
              ))}
            </select>
          </Field>
        </div>
        <div className="form-row">
          {/* Doğrudan yayınlama seçeneği bilinçli olarak YOK: firma bu formda
              taslak (yayın dışı) doğar. Yayın yalnız satış + onaylı ödeme
              sonrası updateCompany() guard'ından geçerek yapılır. Ödemesiz
              yayının tek meşru yolu Google Scraper (createScraperCompany). */}
          <p className="text-muted small" style={{ margin: 0, flex: 1, alignSelf: "center" }}>
            Firma taslak olarak kaydedilir. Rehberde yayına alma, satış kaydı ve
            yönetici tarafından onaylanmış ödeme sonrasında yapılır; ardından
            firma satırından “Yayına al” ile yayınlanır.
          </p>
          <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: "0.9rem" }}>
            <input
              type="checkbox"
              checked={draft.featured ?? false}
              onChange={(e) => setDraft({ ...draft, featured: e.target.checked })}
            />
            Öne çıkar
          </label>
        </div>
        {error && <div className="error-banner mt-14">{error}</div>}
        <div className="form-row mt-14">
          <button className="btn btn--primary" type="submit">
            Firmayı kaydet
          </button>
          <button className="btn" type="button" onClick={onCancel}>
            Vazgeç
          </button>
        </div>
      </form>
    </div>
  );
}

/* ---------- İçerik önerisi (Faz A) ---------- */

const CONTENT_FIELD_LABELS: Record<ContentField, string> = {
  name: "firma adı",
  category: "kategori",
  location: "konum",
  address: "adres",
  phone: "telefon",
  hours: "çalışma saatleri",
  services: "doğrulanmış hizmetler",
};

/**
 * İçerik motoru önerisi: yalnız kayıtlı/doğrulanmış bilgilerden metin üretir,
 * yöneticiye önizleme + düzenleme + kabul + reddetme sunar. Öneri, kullanıcı
 * kabul edene kadar AÇIKLAMA ALANINA YAZILMAZ; forma taşındıktan sonra da
 * kayıt ancak "Firmayı kaydet" ile olur.
 */
function ContentAssistant({
  draft,
  existingDescription,
  categoryName,
  cityName,
  onApply,
}: {
  draft: CompanyDraft;
  /** Kayıttaki MEVCUT açıklama — öneri bunu ezmez, yalnız uyarı gösterir. */
  existingDescription: string;
  categoryName: string;
  cityName: string;
  onApply: (text: string) => void;
}) {
  const [nonce, setNonce] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [edited, setEdited] = useState<string | null>(null);

  const proposal = useMemo(
    () =>
      buildCompanyContent(
        {
          name: draft.name,
          categoryName,
          cityName,
          district: draft.district,
          address: draft.address,
          phone: draft.phone,
          hours: draft.hours,
          services: draft.services,
          seed: `${draft.name}|${draft.phone}|${nonce}`,
        },
        { avoid: existingDescription.trim() ? [existingDescription] : [] },
      ),
    [
      draft.name,
      draft.phone,
      draft.district,
      draft.address,
      draft.hours,
      draft.services,
      existingDescription,
      categoryName,
      cityName,
      nonce,
    ],
  );

  // Yeni öneri üretildiğinde önizleme metni tazelenir (kullanıcı düzenlemesi
  // yalnız o öneri için geçerlidir).
  useEffect(() => {
    setEdited(proposal?.text ?? null);
  }, [proposal?.text]);

  if (dismissed) {
    return (
      <div className="card card__pad" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
        <span className="text-muted small">
          İçerik önerisi reddedildi. Mevcut açıklama değişmedi.
        </span>
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => {
            setDismissed(false);
            setNonce((value) => value + 1);
          }}
        >
          Yeniden göster
        </button>
      </div>
    );
  }

  if (!proposal) {
    const missing = draft.name.trim() || categoryName || draft.district
      ? contentEligibility({
          name: draft.name,
          categoryName,
          cityName,
          district: draft.district,
          address: draft.address,
          phone: draft.phone,
          hours: draft.hours,
          services: draft.services,
        }).missing
      : [];
    return (
      <div className="card card__pad">
        <strong>İçerik önerisi</strong>
        <p className="text-muted small" style={{ margin: "6px 0 0" }}>
          Bu kayıt için öneri üretilemedi; doğrulanmış veri yetersiz.
          {missing.length
            ? ` Eksik alanlar: ${missing.map((field) => CONTENT_FIELD_LABELS[field]).join(", ")}.`
            : " Firma adı, kategori ve konum girildiğinde öneri hazırlanır."}
        </p>
      </div>
    );
  }

  const shown = edited ?? proposal.text;
  const used = proposal.used.filter(
    (field) => field !== "name" && field !== "category" && field !== "location",
  );

  return (
    <div className="card card__pad">
      <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <strong>İçerik önerisi</strong>
        <Badge tone="blue">motor v{CONTENT_ENGINE_VERSION}</Badge>
      </div>
      <p className="text-muted small" style={{ margin: "6px 0 10px" }}>
        Yalnız kayıtlı bilgiler kullanıldı; hizmet, deneyim veya başarı bilgisi
        uydurulmadı. Onaylamadan açıklama değişmez.
      </p>
      {existingDescription.trim() && (
        <InfoBanner>
          Mevcut açıklama korunuyor. “Açıklamaya uygula” derseniz bu metin mevcut
          açıklamanın yerine geçer.
        </InfoBanner>
      )}
      <textarea
        className="input"
        rows={5}
        value={shown}
        onChange={(event) => setEdited(event.target.value)}
        aria-label="İçerik önerisi önizlemesi"
      />
      <div className="form-row mt-14" style={{ flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn btn--primary btn--sm"
          onClick={() => onApply(shown.trim())}
          disabled={!shown.trim()}
        >
          {existingDescription.trim() ? "Mevcut açıklamanın yerine uygula" : "Açıklamaya uygula"}
        </button>
        <button
          type="button"
          className="btn btn--sm"
          onClick={() => setNonce((value) => value + 1)}
        >
          Yeniden öner
        </button>
        <button type="button" className="btn btn--ghost btn--sm" onClick={() => setDismissed(true)}>
          Reddet
        </button>
      </div>
      <p className="text-muted small" style={{ margin: "8px 0 0" }}>
        Kullanılan doğrulanmış veri: {used.length ? used.map((field) => CONTENT_FIELD_LABELS[field]).join(", ") : "—"}
        {proposal.missing.length
          ? ` · Kayıtta yok: ${proposal.missing
              .map((field) => CONTENT_FIELD_LABELS[field])
              .join(", ")}`
          : ""}
      </p>
    </div>
  );
}

/* ---------- Firma düzenleme formu (satır içi) ---------- */
function EditCompany({
  companyId,
  categories,
  cities,
  reps,
  onCancel,
}: {
  companyId: string;
  categories: ReturnType<typeof listCategories>;
  cities: ReturnType<typeof listCities>;
  reps: ReturnType<typeof listReps>;
  onCancel: () => void;
}) {
  const actor = useActor();
  const company = listCompanies({ includeUnpublished: true }).find((c) => c.id === companyId);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLDivElement>(null);

  if (!company) return null;

  // Form açıldığında görünür alana getir (sticky topbar için offset)
  useEffect(() => {
    formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    // Topbar (60px) + biraz boşluk
    setTimeout(() => {
      window.scrollBy(0, -76);
    }, 100);
  }, []);

  // Mevcut firma verisinden taslak eşlemesi — admin 14 alanı baştan yazmasın
  const draft: CompanyDraft = {
    name: company.name,
    categoryId: company.categoryId,
    cityId: company.cityId,
    district: company.district,
    address: company.address,
    phone: company.phone,
    email: company.email ?? "",
    website: company.website ?? "",
    socials: company.socials ?? {},
    description: company.description,
    services: company.services ?? [],
    hours: company.hours,
    featured: company.featured,
    repId: company.repId ?? null,
    latitude: company.latitude,
    longitude: company.longitude,
  };

  return (
    <div ref={formRef} className="card card__pad mb-14" style={{ paddingLeft: 16 }}>
      <h3 style={{ fontWeight: 800, marginBottom: 14 }}>Firmayı düzenle: {company.name}</h3>
      {error && <div className="error-banner mb-14">{error}</div>}
      <CompanyForm
        categories={categories}
        cities={cities}
        reps={reps}
        initial={draft}
        title="Firma bilgileri"
        onCancel={onCancel}
        onSubmit={async (draft) => {
          setError(null);
          try {
            // Yayın durumu bu formda değişmez: tekil yayınlama İşlem Merkezi'nde,
            // toplu yayınlama firmalar listesinde yapılır.
            await updateCompany(companyId, draft, actor);
            onCancel();
          } catch (err) {
            setError(err instanceof Error ? err.message : "Güncelleme başarısız.");
          }
        }}
      />
      <p className="text-muted small">Son güncelleme: {formatDateTime(company.updatedAt)}</p>
    </div>
  );
}
