import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, PenLine, Phone, Plus, Power, Ticket, Users } from "lucide-react";
import { PanelHead } from "./AdminLayout";
import { StaffTabs } from "./PageTabs";
import { Badge, EmptyState, ErrorBanner, Field, StatCard } from "../components/ui";
import { FirmIdentity } from "../components/FirmList";
import { useActor } from "../lib/auth";
import { useLiveDataRevision } from "../lib/liveData";
import { formatDate, formatTRY } from "../lib/format";
import {
  createReferralCode,
  getCityById,
  listCategories,
  listCompanies,
  listReps,
  listSales,
  listTeams,
  updateRep,
} from "../lib/repo";
import { summarizeSales } from "../lib/teamSales";
import type { Company, Sale } from "../lib/types";

export default function AdminRepsPage() {
  return <AdminReps />;
}

type EditForm = { name: string; phone: string; status: "aktif" | "pasif" };
type StatusFilter = "all" | "aktif" | "pasif";
type SortKey = "name" | "period" | "total";
type PeriodKey = "month" | "year" | "all";

const PERIOD_LABEL: Record<PeriodKey, string> = {
  month: "Bu ay",
  year: "Bu yıl",
  all: "Tüm zamanlar",
};

const SORT_LABEL: Record<SortKey, string> = {
  name: "Ada göre",
  period: "Dönem satışına göre",
  total: "Toplam satışa göre",
};

/** Türkçe küçük harfe duyarlı arama (İ/ı çiftini doğru eşler). */
function normalize(value: string): string {
  return value.toLocaleLowerCase("tr").trim();
}

function AdminReps() {
  useLiveDataRevision();
  const actor = useActor();
  const [error, setError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [detailId, setDetailId] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [teamFilter, setTeamFilter] = useState("all");
  const [sort, setSort] = useState<SortKey>("name");
  const [period, setPeriod] = useState<PeriodKey>("month");

  const reps = listReps(actor);
  const companies = listCompanies({ includeUnpublished: true });
  const sales = listSales(actor);
  const categories = listCategories();
  const teams = listTeams(actor);

  function run(fn: () => void) {
    setError(null);
    try {
      fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "İşlem başarısız.");
    }
  }

  function startEdit(rep: { id: string; name: string; phone: string; status: "aktif" | "pasif" }) {
    setEditingId(rep.id);
    setForm({ name: rep.name, phone: rep.phone, status: rep.status });
  }

  function saveEdit(id: string) {
    if (!form) return;
    run(() => {
      updateRep(id, { name: form.name, phone: form.phone, status: form.status }, actor);
      setEditingId(null);
      setForm(null);
    });
  }

  const rows = useMemo(
    () =>
      reps.map((rep) => ({
        rep,
        periodSales: summarizeSales(sales, [rep.id], period),
        totalSales: summarizeSales(sales, [rep.id], "all"),
        monthSales: summarizeSales(sales, [rep.id], "month"),
      })),
    [reps, sales, period],
  );

  const activeCount = reps.filter((rep) => rep.status === "aktif").length;
  const inTeamCount = reps.filter((rep) => rep.teamId).length;
  const periodTotal = rows.reduce((sum, row) => sum + row.periodSales.amount, 0);
  const periodCount = rows.reduce((sum, row) => sum + row.periodSales.count, 0);
  const allTotal = rows.reduce((sum, row) => sum + row.totalSales.amount, 0);
  const allCount = rows.reduce((sum, row) => sum + row.totalSales.count, 0);

  const visible = rows
    .filter(({ rep }) => {
      if (statusFilter !== "all" && rep.status !== statusFilter) return false;
      if (teamFilter === "none" && rep.teamId) return false;
      if (teamFilter !== "all" && teamFilter !== "none" && rep.teamId !== teamFilter) return false;
      const needle = normalize(query);
      if (!needle) return true;
      return (
        normalize(rep.name).includes(needle) ||
        normalize(rep.code).includes(needle) ||
        normalize(rep.phone ?? "").includes(needle)
      );
    })
    .sort((a, b) => {
      if (sort === "period") return b.periodSales.amount - a.periodSales.amount;
      if (sort === "total") return b.totalSales.amount - a.totalSales.amount;
      return a.rep.name.localeCompare(b.rep.name, "tr");
    });

  const filtersActive =
    query.trim() !== "" || statusFilter !== "all" || teamFilter !== "all" || sort !== "name";

  function resetFilters() {
    setQuery("");
    setStatusFilter("all");
    setTeamFilter("all");
    setSort("name");
  }

  return (
    <div className="panel-content staff-page reps-page">
      <PanelHead
        title="Personel"
        desc="Temsilci kadrosu, durumları ve satış performansı."
        action={
          <Link className="btn btn--primary" to="/yonetim/personel-ekle">
            <Plus size={15} strokeWidth={2.1} aria-hidden="true" />
            Personel ekle
          </Link>
        }
      />
      <StaffTabs />
      {error && <ErrorBanner message={error} />}

      <div className="stats-grid reps-summary">
        <StatCard
          label="Kadro"
          value={reps.length}
          hint={`${activeCount} aktif · ${reps.length - activeCount} pasif`}
          icon={<Users size={18} strokeWidth={1.9} aria-hidden="true" />}
        />
        <StatCard
          label={`${PERIOD_LABEL[period]} satış`}
          value={formatTRY(periodTotal)}
          hint={`${periodCount} kesinleşmiş satış`}
          tone="primary"
        />
        <StatCard
          label="Ekipte"
          value={inTeamCount}
          hint={`${reps.length - inTeamCount} personel ekipte değil`}
        />
        <StatCard
          label="Toplam satış"
          value={formatTRY(allTotal)}
          hint={`${allCount} kesinleşmiş satış`}
        />
      </div>

      {reps.length > 0 && (
        <div className="adm-filterbar reps-toolbar">
          <div className="adm-filtergrid reps-toolbar__grid">
            <label className="adm-filter reps-toolbar__search">
              <span>Personel ara</span>
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Ad, personel kodu veya telefon…"
              />
            </label>
            <label className="adm-filter">
              <span>Durum</span>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              >
                <option value="all">Tümü</option>
                <option value="aktif">Aktif</option>
                <option value="pasif">Pasif</option>
              </select>
            </label>
            <label className="adm-filter">
              <span>Ekip</span>
              <select value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)}>
                <option value="all">Tüm ekipler</option>
                <option value="none">Ekipte değil</option>
                {teams.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="adm-filter">
              <span>Sıralama</span>
              <select value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
                {(Object.keys(SORT_LABEL) as SortKey[]).map((key) => (
                  <option key={key} value={key}>
                    {SORT_LABEL[key]}
                  </option>
                ))}
              </select>
            </label>
            <label className="adm-filter">
              <span>Satış dönemi</span>
              <div className="adm-seg" role="group" aria-label="Satış dönemi">
                {(Object.keys(PERIOD_LABEL) as PeriodKey[]).map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={period === key ? "is-active" : ""}
                    aria-pressed={period === key}
                    onClick={() => setPeriod(key)}
                  >
                    {PERIOD_LABEL[key]}
                  </button>
                ))}
              </div>
            </label>
          </div>
          <div className="adm-filterbar__foot">
            <span>
              {visible.length} / {reps.length} personel gösteriliyor
            </span>
            {filtersActive && (
              <button className="btn btn--sm btn--ghost" type="button" onClick={resetFilters}>
                Filtreleri temizle
              </button>
            )}
          </div>
        </div>
      )}

      {reps.length === 0 ? (
        <EmptyState
          title="Personel yok"
          description="Kadroya ilk personeli eklemek için personel oluşturma sayfasını kullanın."
          action={
            <Link className="btn btn--primary" to="/yonetim/personel-ekle">
              <Plus size={15} strokeWidth={2.1} aria-hidden="true" />
              Personel ekle
            </Link>
          }
        />
      ) : visible.length === 0 ? (
        <EmptyState
          title="Eşleşen personel yok"
          description="Arama metnini veya filtreleri değiştirerek tekrar deneyin."
          action={
            <button className="btn btn--primary" type="button" onClick={resetFilters}>
              Filtreleri temizle
            </button>
          }
        />
      ) : (
        <div className="staff-grid reps-grid">
          {visible.map(({ rep, periodSales, totalSales, monthSales }) => {
            const team = rep.teamId ? teams.find((t) => t.id === rep.teamId) : undefined;
            const teamLeader = team ? reps.find((r) => r.id === team.leaderRepId) : undefined;
            const wide = editingId === rep.id || detailId === rep.id;
            const secondary =
              period === "all"
                ? { label: "Bu ay", summary: monthSales }
                : { label: "Toplam", summary: totalSales };
            const initials = rep.name
              .split(/\s+/)
              .slice(0, 2)
              .map((part) => part[0]?.toLocaleUpperCase("tr"))
              .join("");
            return (
              <article
                className={`card reps-tile${wide ? " reps-tile--wide" : ""}`}
                key={rep.id}
              >
                <div className="reps-tile__top">
                  <span
                    className={`reps-tile__avatar is-${rep.status}`}
                    aria-hidden="true"
                  >
                    {initials}
                  </span>
                  <div className="reps-tile__id">
                    <h3 className="reps-tile__name" title={rep.name}>
                      {rep.name}
                    </h3>
                    <div className="reps-tile__meta">
                      <span className="reps-tile__code">{rep.code}</span>
                      <span className="reps-tile__phone">
                        <Phone size={12} strokeWidth={2} aria-hidden="true" />
                        {rep.phone || "Telefon yok"}
                      </span>
                    </div>
                  </div>
                  <span className={`reps-tile__state is-${rep.status}`}>
                    {rep.status === "aktif" ? "Aktif" : "Pasif"}
                  </span>
                </div>

                <div className="reps-tile__team">
                  <Users size={13} strokeWidth={2} aria-hidden="true" />
                  {team ? (
                    <Link to={`/yonetim/ekipler/${team.id}`} title={`${team.name} detayını aç`}>
                      {team.name}
                    </Link>
                  ) : (
                    <span className="reps-tile__team-none">Ekipte değil</span>
                  )}
                  {team && teamLeader && (
                    <span className="reps-tile__leader">Lider: {teamLeader.name}</span>
                  )}
                </div>

                <div className="reps-tile__figures">
                  <div className="reps-tile__figure is-primary">
                    <span>{PERIOD_LABEL[period]}</span>
                    <strong>{formatTRY(periodSales.amount)}</strong>
                    <em>{periodSales.count} satış</em>
                  </div>
                  <div className="reps-tile__figure">
                    <span>{secondary.label}</span>
                    <strong>{formatTRY(secondary.summary.amount)}</strong>
                    <em>{secondary.summary.count} satış</em>
                  </div>
                  <label className="reps-tile__figure reps-tile__figure--rate">
                    <span>Komisyon</span>
                    <span className="reps-tile__rate">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        placeholder="Genel"
                        aria-label={`${rep.name} komisyon oranı`}
                        defaultValue={rep.customCommissionRate ?? ""}
                        onBlur={(e) =>
                          run(() =>
                            updateRep(
                              rep.id,
                              {
                                customCommissionRate:
                                  e.target.value === "" ? undefined : Number(e.target.value),
                              },
                              actor,
                            ),
                          )
                        }
                      />
                      <i aria-hidden="true">%</i>
                    </span>
                  </label>
                </div>

                {editingId === rep.id && form ? (
                  <div className="reps-edit">
                    <div className="reps-form">
                      <Field label="Ad soyad" required>
                        <input
                          value={form.name}
                          onChange={(e) => setForm({ ...form, name: e.target.value })}
                          required
                        />
                      </Field>
                      <Field label="Telefon">
                        <input
                          value={form.phone}
                          onChange={(e) => setForm({ ...form, phone: e.target.value })}
                        />
                      </Field>
                      <Field label="Durum">
                        <select
                          value={form.status}
                          onChange={(e) =>
                            setForm({ ...form, status: e.target.value as EditForm["status"] })
                          }
                        >
                          <option value="aktif">Aktif</option>
                          <option value="pasif">Pasif</option>
                        </select>
                      </Field>
                    </div>
                    <div className="reps-actions">
                      <button
                        className="btn btn--primary btn--sm"
                        type="button"
                        onClick={() => saveEdit(rep.id)}
                      >
                        Kaydet
                      </button>
                      <button
                        className="btn btn--sm btn--ghost"
                        type="button"
                        onClick={() => {
                          setEditingId(null);
                          setForm(null);
                        }}
                      >
                        İptal
                      </button>
                      <span className="text-muted small reps-actions__note">
                        Personel kodu ({rep.code}) ve giriş bilgileri değişmez.
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="reps-actions reps-tile__actions">
                    <button className="btn btn--sm" type="button" onClick={() => startEdit(rep)}>
                      <PenLine size={15} strokeWidth={1.9} aria-hidden="true" />
                      Düzenle
                    </button>
                    <button
                      className="btn btn--sm btn--ghost"
                      type="button"
                      aria-expanded={detailId === rep.id}
                      onClick={() => setDetailId(detailId === rep.id ? null : rep.id)}
                    >
                      <Eye size={15} strokeWidth={1.9} aria-hidden="true" />
                      {detailId === rep.id ? "Kapat" : "Detay"}
                    </button>
                    <button
                      className="btn btn--sm btn--ghost reps-tile__iconbtn"
                      type="button"
                      title={rep.status === "aktif" ? "Pasife al" : "Aktife al"}
                      aria-label={`${rep.name}: ${rep.status === "aktif" ? "pasife al" : "aktife al"}`}
                      onClick={() =>
                        run(() =>
                          updateRep(
                            rep.id,
                            { status: rep.status === "aktif" ? "pasif" : "aktif" },
                            actor,
                          ),
                        )
                      }
                    >
                      <Power size={15} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                    <button
                      className="btn btn--sm btn--ghost reps-tile__iconbtn"
                      type="button"
                      title="Referans kodu üret"
                      aria-label={`${rep.name} için referans kodu üret`}
                      onClick={() => run(() => createReferralCode(rep.id, actor))}
                    >
                      <Ticket size={15} strokeWidth={1.9} aria-hidden="true" />
                    </button>
                  </div>
                )}

                {detailId === rep.id && (
                  <RepDetail
                    companies={companies.filter((company) => company.repId === rep.id)}
                    sales={sales}
                    categories={categories}
                  />
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}

function RepDetail({
  companies,
  sales,
  categories,
}: {
  companies: Company[];
  sales: Sale[];
  categories: ReturnType<typeof listCategories>;
}) {
  const published = companies.filter((company) => company.published).length;
  const unpublished = companies.length - published;

  return (
    <div className="reps-detail">
      <div className="stats-grid mb-14">
        <StatCard label="Yayındaki firma" value={published} tone="success" />
        <StatCard label="Yayın dışı firma" value={unpublished} tone="warning" />
      </div>

      {companies.length === 0 ? (
        <p className="text-muted small">Bu personelin getirdiği firma kaydı yok.</p>
      ) : (
        <div className="table-wrap table-wrap--cards">
          <table className="table table--rows">
            <thead>
              <tr>
                <th>Firma</th>
                <th>Kayıt tarihi</th>
                <th>Ödeme durumu</th>
                <th>Yayın durumu</th>
              </tr>
            </thead>
            <tbody>
              {companies.map((company) => {
                const sale = sales
                  .filter((row) => row.companyId === company.id)
                  .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
                const category = categories.find((row) => row.id === company.categoryId);
                const city = getCityById(company.cityId);
                return (
                  <tr key={company.id}>
                    <td data-label="Firma">
                      <FirmIdentity
                        name={company.name}
                        href={`/firma/${company.slug}`}
                        images={company.images}
                        category={category?.name ?? "Kategorisiz"}
                        place={
                          [city?.name, company.district].filter(Boolean).join(" / ") || undefined
                        }
                        phone={company.phone || undefined}
                      />
                    </td>
                    <td data-label="Kayıt tarihi">{formatDate(company.createdAt)}</td>
                    <td data-label="Ödeme durumu"><PaymentBadge sale={sale} /></td>
                    <td data-label="Yayın durumu">
                      <Badge tone={company.published ? "green" : "orange"}>
                        {company.published ? "Yayında" : "Yayın dışı"}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function PaymentBadge({ sale }: { sale?: Sale }) {
  if (!sale) return <Badge tone="gray">Kayıt yok</Badge>;
  if (sale.status === "odendi") return <Badge tone="green">Ödendi</Badge>;
  if (sale.status === "iptal") return <Badge tone="red">İptal</Badge>;
  return <Badge tone="orange">Bekliyor</Badge>;
}
