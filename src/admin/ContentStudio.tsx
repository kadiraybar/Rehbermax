import { useMemo, useState } from "react";
import { Check, FileText, Loader2, RefreshCw, Sparkles } from "lucide-react";
import { PanelHead } from "./AdminLayout";
import { FirmTabs } from "./PageTabs";
import { Badge, EmptyState, ErrorBanner, InfoBanner, StatCard } from "../components/ui";
import { useActor } from "../lib/auth";
import { useLiveDataRevision } from "../lib/liveData";
import {
  CONTENT_ENGINE_VERSION,
  buildCompanyContent,
  contentEligibility,
  type ContentField,
} from "../lib/companyContent";
import { applyCompanyContent, listCategories, listCities, listCompanies } from "../lib/repo";
import type { Company } from "../lib/types";

/*
 * İÇERİK STÜDYOSU (Faz B)
 *
 * Amaç: açıklaması boş firmalar için toplu içerik önerisi hazırlamak.
 * Kesin kurallar:
 *  - Üretim yalnız ÖNERİ üretir; hiçbir açıklama otomatik onaylanmaz.
 *  - Kuru çalıştırma varsayılan açıktır: kayıt yapılmaz.
 *  - Uygulama, seçili satırlar için yöneticinin açık "uygula" eylemiyle olur
 *    (applyCompanyContent → 0022 description_source='generated').
 *  - Elle yazılmış açıklaması olan firmalar listeye hiç girmez; motor onları
 *    okumaz veya değiştirmez.
 */

const FIELD_LABELS: Record<ContentField, string> = {
  name: "firma adı",
  category: "kategori",
  location: "konum",
  address: "adres",
  phone: "telefon",
  hours: "çalışma saatleri",
  services: "doğrulanmış hizmetler",
};

type ProposalRow = {
  companyId: string;
  name: string;
  categoryName: string;
  place: string;
  text: string;
  used: ContentField[];
  missing: ContentField[];
};

export default function ContentStudio() {
  useLiveDataRevision();
  const actor = useActor();
  const [tick, setTick] = useState(0);
  const [dryRun, setDryRun] = useState(true);
  const [proposals, setProposals] = useState<ProposalRow[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const categories = listCategories();
  const cities = listCities();

  // Arşivli firmalar içerik üretimine girmez (yayın dışı ve varsayılan
  // listelerde görünmez); içerik yalnız canlı kayıtlar için hazırlanır.
  const companies = useMemo(
    () => listCompanies({ includeUnpublished: true }).filter((company) => !company.archivedAt),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tick],
  );

  const inputFor = (company: Company) => ({
    name: company.name,
    categoryName: categories.find((category) => category.id === company.categoryId)?.name ?? "",
    cityName: cities.find((city) => city.id === company.cityId)?.name ?? "",
    district: company.district,
    address: company.address,
    phone: company.phone,
    hours: company.hours,
    services: company.services,
    seed: company.id,
  });

  /** Üretim öncesi özet: kaç firma boş, kaçı için öneri üretilebiliyor? */
  const stats = useMemo(() => {
    let empty = 0;
    let eligible = 0;
    let manual = 0;
    let generated = 0;
    let thin = 0;
    for (const company of companies) {
      const hasDescription = Boolean(company.description.trim());
      if (company.descriptionSource === "generated") generated += 1;
      else if (hasDescription) manual += 1;
      if (hasDescription) continue;
      empty += 1;
      if (contentEligibility(inputFor(company)).eligible) eligible += 1;
      else thin += 1;
    }
    return { total: companies.length, empty, eligible, thin, manual, generated };
  }, [companies, categories, cities]);

  function generateProposals() {
    setError(null);
    setNotice(null);
    const rows: ProposalRow[] = [];
    // Yeni öneri, önceki önerilere benzemesin diye `avoid` listesi büyütülür.
    const avoid = proposals.map((row) => row.text);
    for (const company of companies) {
      if (company.description.trim()) continue;
      const proposal = buildCompanyContent(inputFor(company), { avoid });
      if (!proposal) continue;
      avoid.push(proposal.text);
      rows.push({
        companyId: company.id,
        name: company.name,
        categoryName: categories.find((category) => category.id === company.categoryId)?.name ?? "",
        place: [company.district, cities.find((city) => city.id === company.cityId)?.name]
          .filter(Boolean)
          .join(", "),
        text: proposal.text,
        used: proposal.used,
        missing: proposal.missing,
      });
    }
    setProposals(rows);
    setSelected(new Set(rows.map((row) => row.companyId)));
    setNotice(
      rows.length
        ? `${rows.length} firma için öneri hazırlandı. Hiçbiri kaydedilmedi — onay sizin elinizde.`
        : "Öneri üretilebilecek uygun firma yok (açıklamalar dolu veya doğrulanmış veri yetersiz).",
    );
  }

  function toggleRow(companyId: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(companyId)) next.delete(companyId);
      else next.add(companyId);
      return next;
    });
  }

  function updateText(companyId: string, text: string) {
    setProposals((current) =>
      current.map((row) => (row.companyId === companyId ? { ...row, text } : row)),
    );
  }

  async function applySelected() {
    if (dryRun || busy) return;
    const targets = proposals.filter((row) => selected.has(row.companyId));
    if (!targets.length) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    let applied = 0;
    const failures: string[] = [];
    for (const row of targets) {
      try {
        // Uygulama yalnız bu açık eylemle yapılır; her firma bağımsız denenir.
        applyCompanyContent(row.companyId, row.text, actor);
        applied += 1;
      } catch (cause) {
        failures.push(`${row.name}: ${cause instanceof Error ? cause.message : "uygulanamadı"}`);
      }
    }
    setProposals((current) => current.filter((row) => !selected.has(row.companyId)));
    setSelected(new Set());
    setTick((value) => value + 1);
    setBusy(false);
    if (failures.length) {
      setNotice(applied ? `${applied} firmaya açıklama uygulandı.` : null);
      setError(`${failures.length} firma uygulanamadı → ${failures.join("; ")}`);
    } else {
      setNotice(`${applied} firmaya açıklama uygulandı (kaynak: içerik motoru).`);
    }
  }

  const allSelected = proposals.length > 0 && proposals.every((row) => selected.has(row.companyId));
  const selectedCount = proposals.filter((row) => selected.has(row.companyId)).length;

  return (
    <div className="panel-content">
      <PanelHead
        title="İçerik Stüdyosu"
        desc="Açıklaması boş firmalar için yalnız kayıtlı bilgilerden öneri üretin; önizleyin, düzenleyin ve onaylayın."
      />
      <FirmTabs />

      {error && <ErrorBanner message={error} />}
      {!error && notice && <InfoBanner>{notice}</InfoBanner>}

      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))",
          gap: 12,
          marginBottom: 14,
        }}
      >
        <StatCard label="Aktif firma" value={stats.total} />
        <StatCard label="Açıklaması boş" value={stats.empty} tone={stats.empty ? "warning" : "default"} />
        <StatCard
          label="Öneriye uygun"
          value={stats.eligible}
          tone={stats.eligible ? "primary" : "default"}
          hint={`${stats.thin} firmada doğrulanmış veri yetersiz`}
        />
        <StatCard label="Elle yazılmış" value={stats.manual} hint="Motor bu açıklamalara dokunmaz" />
        <StatCard label="Motor kaynaklı" value={stats.generated} hint="Kaynak + tarih 0022'de izlenir" />
      </div>

      <section className="adm-panel">
        <div className="adm-panel__head">
          <div>
            <h2>Toplu öneri hazırla</h2>
            <p>
              Yalnız açıklaması boş firmalar taranır. Üretim sırasında hiçbir kayıt
              değişmez; uygulama ayrı bir onay adımıdır.
            </p>
          </div>
          <Badge tone="blue">motor v{CONTENT_ENGINE_VERSION}</Badge>
        </div>
        <div className="adm-panel__body">
          <div className="form-row" style={{ alignItems: "center", flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn--primary"
              onClick={generateProposals}
              disabled={stats.eligible === 0}
            >
              <Sparkles size={16} strokeWidth={2} aria-hidden="true" />
              Önerileri hazırla ({stats.eligible})
            </button>
            <button
              type="button"
              className="btn"
              onClick={generateProposals}
              disabled={!proposals.length}
            >
              <RefreshCw size={15} strokeWidth={2} aria-hidden="true" />
              Yeniden üret
            </button>
            <label
              style={{ display: "flex", gap: 8, alignItems: "center", fontSize: "0.9rem" }}
            >
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(event) => setDryRun(event.target.checked)}
              />
              Kuru çalıştırma (hiçbir açıklama kaydedilmez)
            </label>
          </div>
          <p className="text-muted small" style={{ margin: "10px 0 0" }}>
            Doğrulanmış hizmet, adres, telefon ve çalışma saatleri dışında bilgi
            kullanılmaz; hizmet/deneyim/başarı iddiası üretilmez. Elle yazılmış
            açıklamalar korunur.
          </p>
        </div>
      </section>

      {proposals.length === 0 ? (
        <EmptyState
          icon={<FileText size={28} strokeWidth={1.5} aria-hidden="true" />}
          title="Hazırlanmış öneri yok"
          description="Yukarıdaki düğmeyle uygun firmalar için öneri hazırlayın. Hazırlanan metinler kaydedilmez."
        />
      ) : (
        <>
          <div className="card card__pad mb-14" style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <strong>{selectedCount} / {proposals.length} öneri seçili</strong>
            <button
              type="button"
              className="btn btn--primary btn--sm"
              onClick={() => void applySelected()}
              disabled={dryRun || busy || selectedCount === 0}
            >
              {busy ? (
                <Loader2 size={15} className="spin" aria-hidden="true" />
              ) : (
                <Check size={15} strokeWidth={2} aria-hidden="true" />
              )}
              Seçilenleri uygula ({selectedCount})
            </button>
            {dryRun && (
              <span className="text-muted small">
                Kuru çalıştırma açık — uygulamak için işareti kaldırın.
              </span>
            )}
          </div>

          <div className="table-wrap">
            <table className="table table--rows">
              <thead>
                <tr>
                  <th style={{ width: 34 }}>
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={() =>
                        setSelected(allSelected ? new Set() : new Set(proposals.map((row) => row.companyId)))
                      }
                      aria-label="Tüm önerileri seç / bırak"
                    />
                  </th>
                  <th>Firma</th>
                  <th>Öneri (önizleme — düzenlenebilir)</th>
                  <th style={{ width: 160 }}>Kullanılan veri</th>
                </tr>
              </thead>
              <tbody>
                {proposals.map((row) => (
                  <tr key={row.companyId}>
                    <td data-label="" className="cell-check">
                      <input
                        type="checkbox"
                        checked={selected.has(row.companyId)}
                        onChange={() => toggleRow(row.companyId)}
                        aria-label={`${row.name} önerisini seç`}
                      />
                    </td>
                    <td data-label="Firma">
                      <strong>{row.name}</strong>
                      <div className="text-muted small">
                        {row.categoryName}
                        {row.place ? ` · ${row.place}` : ""}
                      </div>
                    </td>
                    <td data-label="Öneri">
                      <textarea
                        className="input"
                        rows={5}
                        value={row.text}
                        onChange={(event) => updateText(row.companyId, event.target.value)}
                        aria-label={`${row.name} için içerik önerisi`}
                      />
                      {row.missing.length > 0 && (
                        <p className="text-muted small" style={{ margin: "6px 0 0" }}>
                          Eksik: {row.missing.map((field) => FIELD_LABELS[field]).join(", ")}
                        </p>
                      )}
                    </td>
                    <td data-label="Kullanılan veri" className="small">
                      {row.used
                        .filter((field) => field !== "name" && field !== "category" && field !== "location")
                        .map((field) => FIELD_LABELS[field])
                        .join(", ") || "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
