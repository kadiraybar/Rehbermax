import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, ArrowUpDown, Users } from "lucide-react";
import { PanelHead } from "./AdminLayout";
import { StaffTabs } from "./PageTabs";
import { Badge, EmptyState, ErrorBanner, StatCard } from "../components/ui";
import { useActor } from "../lib/auth";
import { useLiveDataRevision } from "../lib/liveData";
import { formatDate, formatTRY } from "../lib/format";
import {
  SALES_PERIODS,
  inSalesPeriod,
  isConfirmedSale,
  summarizeSales,
  type SalesPeriod,
} from "../lib/teamSales";
import { getSettings, listReps, listSales, listTeams, setRepTeam, setTeamLeader } from "../lib/repo";

/**
 * Ekip detayı: lider + üyeler, dönem bazlı GERÇEK satış sayıları.
 * Satış = kesinleşmiş kayıt (status "odendi"); potansiyel/iptal sayılmaz.
 * Lider değişikliği ve üye transferi mevcut 0011 kurallarıyla yapılır.
 */
export default function AdminTeamDetail() {
  useLiveDataRevision();
  const { teamId } = useParams<{ teamId: string }>();
  const actor = useActor();
  const [period, setPeriod] = useState<SalesPeriod>("month");
  const [sortDesc, setSortDesc] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const teams = listTeams(actor);
  const reps = listReps(actor);
  const sales = listSales(actor);
  const capacity = getSettings().teamCapacity;

  const team = teams.find((t) => t.id === teamId);
  const members = useMemo(
    () => (team ? reps.filter((rep) => rep.teamId === team.id) : []),
    [reps, team],
  );

  async function act(fn: () => void | Promise<void>): Promise<void> {
    setError(null);
    try {
      await fn();
      setTick((t) => t + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "İşlem başarısız.");
    }
  }

  if (!team) {
    return (
      <div className="panel-content staff-page">
        <PanelHead title="Personel" desc="Ekip bulunamadı." />
        <StaffTabs />
        <EmptyState
          icon={<Users size={30} strokeWidth={1.5} aria-hidden="true" />}
          title="Ekip bulunamadı"
          description="Ekip silinmiş veya bağlantı geçersiz olabilir."
          action={
            <Link className="btn" to="/yonetim/ekipler">
              Ekiplere dön
            </Link>
          }
        />
      </div>
    );
  }

  const leader = reps.find((rep) => rep.id === team.leaderRepId);
  const memberIds = members.map((rep) => rep.id);
  const teamSales = summarizeSales(sales, memberIds, period);
  const leaderSales = summarizeSales(sales, leader ? [leader.id] : [], period);
  const overallSales = sales
    .filter((sale) => isConfirmedSale(sale) && inSalesPeriod(sale, period))
    .reduce(
      (acc, sale) => ({ count: acc.count + 1, amount: acc.amount + sale.amount }),
      { count: 0, amount: 0 },
    );

  const rows = members
    .map((rep) => ({
      rep,
      period: summarizeSales(sales, [rep.id], period),
      total: summarizeSales(sales, [rep.id], "all"),
      isLeader: rep.id === team.leaderRepId,
    }))
    .sort((a, b) =>
      sortDesc
        ? b.period.count - a.period.count || a.rep.name.localeCompare(b.rep.name, "tr")
        : a.period.count - b.period.count || a.rep.name.localeCompare(b.rep.name, "tr"),
    );

  return (
    <div className="panel-content staff-page">
      <PanelHead
        title={team.name}
        desc={`Ekip lideri: ${leader?.name ?? "—"} · Kuruluş ${formatDate(team.createdAt)}`}
        action={
          <Link className="btn" to="/yonetim/ekipler">
            <ArrowLeft size={15} strokeWidth={2} aria-hidden="true" /> Ekipler
          </Link>
        }
      />
      <StaffTabs />
      {error && <ErrorBanner message={error} />}

      <div className="staff-periods" role="group" aria-label="Satış dönemi">
        {SALES_PERIODS.map((item) => (
          <button
            key={item.key}
            type="button"
            className={`staff-periods__btn${period === item.key ? " is-active" : ""}`}
            aria-pressed={period === item.key}
            onClick={() => setPeriod(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="stats-grid">
        <StatCard
          label="Ekip toplamı"
          value={`${teamSales.count} satış`}
          hint={formatTRY(teamSales.amount)}
          tone="primary"
        />
        <StatCard
          label="Liderin bireysel satışı"
          value={`${leaderSales.count} satış`}
          hint={`${leader?.name ?? "—"} · ${formatTRY(leaderSales.amount)}`}
        />
        <StatCard
          label="Genel toplam"
          value={`${overallSales.count} satış`}
          hint={`Tüm satışlar · ${formatTRY(overallSales.amount)}`}
        />
      </div>

      <section className="card card__pad mt-18">
        <div className="staff-section__head">
          <h2>Ekip üyeleri ({members.length}/{capacity})</h2>
          <p className="text-muted small">
            Dönem satışı kesinleşmiş kayıtlardan hesaplanır; toplam satış tüm zamanları kapsar.
          </p>
        </div>

        {rows.length === 0 ? (
          <p className="text-muted small mt-14">Bu ekipte üye yok.</p>
        ) : (
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 620, marginTop: 10 }}>
              <thead>
                <tr>
                  <th>Personel</th>
                  <th>
                    <button
                      type="button"
                      className="staff-sort"
                      onClick={() => setSortDesc((v) => !v)}
                      aria-label={`Satış sayısına göre ${sortDesc ? "artan" : "azalan"} sırala`}
                    >
                      Dönem satışı
                      <ArrowUpDown size={13} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </th>
                  <th>Toplam satış</th>
                  <th>Ekip</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ rep, period: p, total, isLeader }) => (
                  <tr key={rep.id}>
                    <td data-label="Personel">
                      <Link to="/yonetim/temsilciler">
                        <strong>{rep.name}</strong>
                      </Link>{" "}
                      {isLeader && <Badge tone="blue">Lider</Badge>}
                      <div className="text-muted small">{rep.code}</div>
                    </td>
                    <td data-label="Dönem satışı">
                      <strong>{p.count} satış</strong>
                      <div className="text-muted small">{formatTRY(p.amount)}</div>
                    </td>
                    <td data-label="Toplam satış">
                      <strong>{total.count} satış</strong>
                      <div className="text-muted small">{formatTRY(total.amount)}</div>
                    </td>
                    <td data-label="Ekip">
                      {isLeader ? (
                        <span className="text-muted small">Liderlik değişmeden ayrılamaz</span>
                      ) : (
                        <select
                          aria-label={`${rep.name} ekip bağlantısı`}
                          value={rep.teamId ?? ""}
                          onChange={(e) =>
                            void act(() => setRepTeam(rep.id, e.target.value || null, actor))
                          }
                        >
                          <option value="">Ekipte değil</option>
                          {teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card card__pad mt-18">
        <h2 className="staff-section__title">Ekip lideri</h2>
        <p className="text-muted small">
          Lider değişince eski lider üye olarak kalır; yeni lider bu ekibe katılır. Kapasite ve tek
          lider kuralı sunucuda yeniden kontrol edilir.
        </p>
        <label className="field" style={{ maxWidth: 320, marginTop: 10 }}>
          <span className="field__label">Lider</span>
          <select
            value={leader ? leader.id : ""}
            onChange={(e) => {
              if (e.target.value && e.target.value !== team.leaderRepId)
                void act(() => setTeamLeader(team.id, e.target.value, actor));
            }}
          >
            {!leader && <option value="">Seçin…</option>}
            {reps.map((rep) => (
              <option key={rep.id} value={rep.id}>
                {rep.name}
              </option>
            ))}
          </select>
        </label>
      </section>
    </div>
  );
}
