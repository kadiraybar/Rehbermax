import { useState } from "react";
import { Banknote, History, Receipt, Users } from "lucide-react";
import { PanelHead } from "./AdminLayout";
import { EarningsInfo } from "./EarningsInfo";
import { EmptyState, ErrorBanner, StatCard } from "../components/ui";
import { useActor } from "../lib/auth";
import { useBrand } from "../brand/useBrand";
import { formatDateTime, formatTRY } from "../lib/format";
import {
  getRepById,
  listCommissionPayouts,
  listCommissionPayoutSummary,
  listTeamCommissions,
  listTeamCommissionPayouts,
  listTeamCommissionSummary,
  recordCommissionPayout,
  recordTeamCommissionPayout,
} from "../lib/repo";

export default function AdminCommissions() {
  const brand = useBrand();
  const actor = useActor();
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [busyRep, setBusyRep] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [references, setReferences] = useState<Record<string, string>>({});
  const [busyLeader, setBusyLeader] = useState<string | null>(null);
  const [teamFilter, setTeamFilter] = useState("all");
  const [teamAmounts, setTeamAmounts] = useState<Record<string, string>>({});
  const [teamReferences, setTeamReferences] = useState<Record<string, string>>({});
  void tick;

  const summaries = listCommissionPayoutSummary(actor);
  const payouts = listCommissionPayouts(actor);
  const totalEarned = summaries.reduce((sum, row) => sum + row.earned, 0);
  const totalPaid = summaries.reduce((sum, row) => sum + row.paid, 0);
  const totalOutstanding = summaries.reduce((sum, row) => sum + row.outstanding, 0);

  // Ekip liderliği komisyonları — temsilci komisyonlarından ayrı defter (0014)
  const teamSummaries = listTeamCommissionSummary(actor);
  const teamComms = listTeamCommissions(actor);
  const teamPayouts = listTeamCommissionPayouts(actor);
  const filteredSummaries =
    teamFilter === "all"
      ? teamSummaries
      : teamSummaries.filter((row) => row.leader.id === teamFilter);
  const filteredComms =
    teamFilter === "all"
      ? teamComms
      : teamComms.filter((tc) => tc.leaderRepId === teamFilter);
  const filteredTeamPayouts =
    teamFilter === "all"
      ? teamPayouts
      : teamPayouts.filter((p) => p.leaderRepId === teamFilter);
  const teamTotals = filteredSummaries.reduce(
    (acc, row) => ({
      earned: acc.earned + row.earned,
      paid: acc.paid + row.paid,
      outstanding: acc.outstanding + row.outstanding,
    }),
    { earned: 0, paid: 0, outstanding: 0 },
  );

  // Kişi bazlı birleşik özet: kendi kazancı ve ekip başkanı primi ayrı
  // defterlerde tutulur, burada tek satırda birleşir (ödeme girişleri aşağıdaki
  // mevcut tablolardan aynen yapılır).
  type PersonRow = {
    rep: (typeof summaries)[number]["rep"];
    ownEarned: number;
    ownPaid: number;
    ownOut: number;
    teamEarned: number;
    teamPaid: number;
    teamOut: number;
  };
  const personMap = new Map<string, PersonRow>();
  for (const row of summaries) {
    if (!row.earned && !row.paid) continue;
    personMap.set(row.rep.id, {
      rep: row.rep,
      ownEarned: row.earned,
      ownPaid: row.paid,
      ownOut: row.outstanding,
      teamEarned: 0,
      teamPaid: 0,
      teamOut: 0,
    });
  }
  for (const row of teamSummaries) {
    if (!row.earned && !row.paid) continue;
    const existing = personMap.get(row.leader.id);
    if (existing) {
      existing.teamEarned = row.earned;
      existing.teamPaid = row.paid;
      existing.teamOut = row.outstanding;
    } else {
      personMap.set(row.leader.id, {
        rep: row.leader,
        ownEarned: 0,
        ownPaid: 0,
        ownOut: 0,
        teamEarned: row.earned,
        teamPaid: row.paid,
        teamOut: row.outstanding,
      });
    }
  }
  const personRows = [...personMap.values()].sort(
    (a, b) =>
      b.ownOut + b.teamOut - (a.ownOut + a.teamOut) ||
      a.rep.name.localeCompare(b.rep.name, "tr"),
  );

  async function savePayout(repId: string) {
    setError(null);
    setMessage(null);
    const amount = Number(amounts[repId]);
    setBusyRep(repId);
    try {
      await recordCommissionPayout(repId, amount, references[repId] ?? "", actor);
      setAmounts((current) => ({ ...current, [repId]: "" }));
      setReferences((current) => ({ ...current, [repId]: "" }));
      setMessage("Temsilci ödemesi kaydedildi.");
      setTick((value) => value + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ödeme kaydedilemedi.");
    } finally {
      setBusyRep(null);
    }
  }

  async function saveTeamPayout(leaderId: string) {
    setError(null);
    setMessage(null);
    const amount = Number(teamAmounts[leaderId]);
    setBusyLeader(leaderId);
    try {
      await recordTeamCommissionPayout(leaderId, amount, teamReferences[leaderId] ?? "", actor);
      setTeamAmounts((current) => ({ ...current, [leaderId]: "" }));
      setTeamReferences((current) => ({ ...current, [leaderId]: "" }));
      setMessage("Ekip liderliği ödemesi kaydedildi.");
      setTick((value) => value + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ödeme kaydedilemedi.");
    } finally {
      setBusyLeader(null);
    }
  }

  return (
    <div className="panel-content">
      <PanelHead
        title="Hakediş"
        desc="Temsilciye banka üzerinden ödeme yaptıktan sonra tutarı kaydedin. Kısmi ödemelerde kalan alacak otomatik hesaplanır."
      />
      {error && <ErrorBanner message={error} />}
      {message && <div className="info-banner">{message}</div>}

      <div className="stats-grid mb-14">
        <StatCard
          icon={<Receipt size={20} strokeWidth={1.9} />}
          label="Toplam hakediş"
          value={formatTRY(totalEarned)}
        />
        <StatCard
          icon={<Banknote size={20} strokeWidth={1.9} />}
          label="Toplam ödenen"
          value={formatTRY(totalPaid)}
          tone="success"
        />
        <StatCard
          icon={<Receipt size={20} strokeWidth={1.9} />}
          label="Kalan alacak"
          value={formatTRY(totalOutstanding)}
          tone="warning"
        />
      </div>

      <EarningsInfo />

      {personRows.length > 0 && (
        <section style={{ marginBottom: 18 }}>
          <h2 style={{ fontSize: "0.95rem", marginBottom: 4 }}>Kişi bazlı hakediş özeti</h2>
          <p className="text-muted small" style={{ marginBottom: 8 }}>
            Kendi satış kazancı ile ekip başkanı primi ayrı defterlerde tutulur; özet tek satırda
            birleşir. Ödeme girişi aşağıdaki mevcut tablolardan yapılır.
          </p>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Kişi</th>
                  <th>Kendi Satış Kazancı</th>
                  <th>Ekip Başkanı Prim Kazancı</th>
                  <th>Toplam Hakediş</th>
                  <th>Yapılan Kısmi Ödemeler</th>
                  <th>Kalan Bakiye</th>
                </tr>
              </thead>
              <tbody>
                {personRows.map((row) => (
                  <tr key={row.rep.id}>
                    <td data-label="Kişi">
                      <strong>{row.rep.name}</strong>
                      <div className="text-muted small">{row.rep.code}</div>
                    </td>
                    <td data-label="Kendi satış kazancı">{formatTRY(row.ownEarned)}</td>
                    <td data-label="Ekip başkanı prim kazancı">
                      {row.teamEarned > 0 ? (
                        formatTRY(row.teamEarned)
                      ) : (
                        <span className="text-muted small">—</span>
                      )}
                    </td>
                    <td data-label="Toplam hakediş">
                      <strong>{formatTRY(row.ownEarned + row.teamEarned)}</strong>
                    </td>
                    <td data-label="Yapılan kısmi ödemeler">
                      {formatTRY(row.ownPaid + row.teamPaid)}
                    </td>
                    <td data-label="Kalan bakiye">
                      <strong>{formatTRY(row.ownOut + row.teamOut)}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>
                    <strong>Toplam</strong>
                  </td>
                  <td data-label="Kendi satış kazancı">
                    <strong>
                      {formatTRY(personRows.reduce((sum, r) => sum + r.ownEarned, 0))}
                    </strong>
                  </td>
                  <td data-label="Ekip başkanı prim kazancı">
                    <strong>
                      {formatTRY(personRows.reduce((sum, r) => sum + r.teamEarned, 0))}
                    </strong>
                  </td>
                  <td data-label="Toplam hakediş">
                    <strong>
                      {formatTRY(
                        personRows.reduce((sum, r) => sum + r.ownEarned + r.teamEarned, 0),
                      )}
                    </strong>
                  </td>
                  <td data-label="Yapılan kısmi ödemeler">
                    <strong>
                      {formatTRY(personRows.reduce((sum, r) => sum + r.ownPaid + r.teamPaid, 0))}
                    </strong>
                  </td>
                  <td data-label="Kalan bakiye">
                    <strong>
                      {formatTRY(personRows.reduce((sum, r) => sum + r.ownOut + r.teamOut, 0))}
                    </strong>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>
      )}

      {summaries.length === 0 ? (
        <EmptyState
          icon={<Receipt size={30} strokeWidth={1.5} aria-hidden="true" />}
          title="Temsilci bulunamadı"
          description="Ödeme kaydı oluşturmak için önce bir temsilci ekleyin."
        />
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Temsilci</th>
                <th>Hakediş</th>
                <th>Ödenen</th>
                <th>Kalan</th>
                <th>Ödeme tutarı</th>
                <th>Banka referans no (isteğe bağlı)</th>
                <th>İşlem</th>
              </tr>
            </thead>
            <tbody>
                              {summaries.map(({ rep, earned, paid, outstanding }) => (
                <tr key={rep.id}>
                  <td data-label="Temsilci">
                    <strong>{rep.name}</strong>
                    <div className="text-muted small">{rep.code}</div>
                  </td>
                  <td data-label="Hakediş">{formatTRY(earned)}</td>
                  <td data-label="Ödenen">{formatTRY(paid)}</td>
                  <td data-label="Kalan"><strong>{formatTRY(outstanding)}</strong></td>
                  <td data-label="Ödeme tutarı">
                    <input
                      className="input"
                      type="number"
                      min="0.01"
                      max={outstanding}
                      step="0.01"
                      inputMode="decimal"
                      aria-label={`${rep.name} için ödeme tutarı`}
                      placeholder="Tutar girin"
                      value={amounts[rep.id] ?? ""}
                      onChange={(event) =>
                        setAmounts((current) => ({ ...current, [rep.id]: event.target.value }))
                      }
                      disabled={outstanding <= 0 || busyRep === rep.id}
                    />
                  </td>
                  <td data-label="Banka referans no">
                    <input
                      className="input"
                      type="text"
                      maxLength={120}
                      aria-label={`${rep.name} için banka referans numarası`}
                      placeholder="İsteğe bağlı"
                      value={references[rep.id] ?? ""}
                      onChange={(event) =>
                        setReferences((current) => ({ ...current, [rep.id]: event.target.value }))
                      }
                      disabled={outstanding <= 0 || busyRep === rep.id}
                    />
                  </td>
                  <td data-label="İşlem" className="actions-cell">
                    <button
                      className="btn btn--sm btn--primary"
                      type="button"
                      disabled={outstanding <= 0 || !amounts[rep.id] || busyRep === rep.id}
                      onClick={() => void savePayout(rep.id)}
                    >
                      {busyRep === rep.id ? "Kaydediliyor…" : "Ödeme kaydet"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <section className="adm-panel" style={{ marginTop: 18 }}>
        <div className="adm-panel__head">
          <h2><History size={16} strokeWidth={1.9} aria-hidden="true" /> Ödeme geçmişi</h2>
        </div>
        <div className="adm-panel__body">
          {payouts.length === 0 ? (
            <p className="text-muted small">Henüz temsilci ödemesi kaydedilmedi.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Tarih</th><th>Temsilci</th><th>Tutar</th><th>Banka referans no</th></tr>
                </thead>
                <tbody>
                  {payouts.map((payout) => (
                    <tr key={payout.id}>
                      <td data-label="Tarih" className="small text-muted">
                        {formatDateTime(payout.paidAt)}
                      </td>
                      <td data-label="Temsilci">
                        {summaries.find((row) => row.rep.id === payout.repId)?.rep.name ?? "—"}
                      </td>
                      <td data-label="Tutar">{formatTRY(payout.amount)}</td>
                      <td data-label="Banka referans no">{payout.referenceNo || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="adm-panel" style={{ marginTop: 18 }}>
        <div className="adm-panel__head">
          <h2><Users size={16} strokeWidth={1.9} aria-hidden="true" /> Ekip Liderliği Komisyonları</h2>
        </div>
        <div className="adm-panel__body">
          <p className="text-muted small">
            Ekip üyelerinin her yeni satışında, satış sonrası {brand.name} tarafında kalan tutarın
            %20&apos;si ekip liderine yazılır. Temsilci komisyonlarından ayrı bir defterdir;
            mevcut temsilci bakiyelerini etkilemez.
          </p>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", marginBottom: 12 }}>
            <label htmlFor="team-leader-filter" className="small text-muted">Lider filtresi</label>
            <select
              id="team-leader-filter"
              className="input"
              style={{ maxWidth: 260 }}
              value={teamFilter}
              onChange={(event) => setTeamFilter(event.target.value)}
            >
              <option value="all">Tüm liderler</option>
              {teamSummaries.map((row) => (
                <option key={row.leader.id} value={row.leader.id}>{row.leader.name}</option>
              ))}
            </select>
            <span className="small text-muted">
              Hakediş {formatTRY(teamTotals.earned)} · Ödenen {formatTRY(teamTotals.paid)} ·
              Kalan {formatTRY(teamTotals.outstanding)}
            </span>
          </div>

          {filteredSummaries.length === 0 ? (
            <p className="text-muted small">Henüz ekip liderliği komisyonu oluşmadı.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Ekip lideri</th>
                    <th>Hakediş</th>
                    <th>Ödenen</th>
                    <th>Kalan</th>
                    <th>Ödeme tutarı</th>
                    <th>Banka referans no (isteğe bağlı)</th>
                    <th>İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredSummaries.map(({ leader, earned, paid, outstanding }) => (
                    <tr key={leader.id}>
                      <td data-label="Ekip lideri">
                        <strong>{leader.name}</strong>
                        <div className="text-muted small">{leader.code}</div>
                      </td>
                      <td data-label="Hakediş">{formatTRY(earned)}</td>
                      <td data-label="Ödenen">{formatTRY(paid)}</td>
                      <td data-label="Kalan"><strong>{formatTRY(outstanding)}</strong></td>
                      <td data-label="Ödeme tutarı">
                        <input
                          className="input"
                          type="number"
                          min="0.01"
                          max={outstanding}
                          step="0.01"
                          inputMode="decimal"
                          aria-label={`${leader.name} için ekip liderliği ödeme tutarı`}
                          placeholder="Tutar girin"
                          value={teamAmounts[leader.id] ?? ""}
                          onChange={(event) =>
                            setTeamAmounts((current) => ({ ...current, [leader.id]: event.target.value }))
                          }
                          disabled={outstanding <= 0 || busyLeader === leader.id}
                        />
                      </td>
                      <td data-label="Banka referans no">
                        <input
                          className="input"
                          type="text"
                          maxLength={120}
                          aria-label={`${leader.name} için banka referans numarası`}
                          placeholder="İsteğe bağlı"
                          value={teamReferences[leader.id] ?? ""}
                          onChange={(event) =>
                            setTeamReferences((current) => ({ ...current, [leader.id]: event.target.value }))
                          }
                          disabled={outstanding <= 0 || busyLeader === leader.id}
                        />
                      </td>
                      <td data-label="İşlem" className="actions-cell">
                        <button
                          className="btn btn--sm btn--primary"
                          type="button"
                          disabled={
                            outstanding <= 0 || !teamAmounts[leader.id] || busyLeader === leader.id
                          }
                          onClick={() => void saveTeamPayout(leader.id)}
                        >
                          {busyLeader === leader.id ? "Kaydediliyor…" : "Ödeme kaydet"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {filteredComms.length > 0 && (
            <div className="table-wrap" style={{ marginTop: 14 }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Tarih</th>
                    <th>Ekip lideri</th>
                    <th>Satışı yapan</th>
                    <th>Matrah</th>
                    <th>Oran</th>
                    <th>Komisyon</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredComms.map((tc) => (
                    <tr key={tc.id}>
                      <td data-label="Tarih" className="small text-muted">
                        {formatDateTime(tc.createdAt)}
                      </td>
                      <td data-label="Ekip lideri">{getRepById(tc.leaderRepId)?.name ?? "—"}</td>
                      <td data-label="Satışı yapan">{getRepById(tc.repId)?.name ?? "—"}</td>
                      <td data-label="Matrah">{formatTRY(tc.baseAmount)}</td>
                      <td data-label="Oran">%{tc.rate}</td>
                      <td data-label="Komisyon"><strong>{formatTRY(tc.amount)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 className="small" style={{ marginTop: 16, marginBottom: 8 }}>
            <History size={14} strokeWidth={1.9} aria-hidden="true" style={{ verticalAlign: -2 }} />{" "}
            Ekip liderliği ödeme kayıtları
          </h3>
          {filteredTeamPayouts.length === 0 ? (
            <p className="text-muted small">Henüz ekip liderliği ödemesi kaydedilmedi.</p>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th>Tarih</th><th>Ekip lideri</th><th>Tutar</th><th>Banka referans no</th></tr>
                </thead>
                <tbody>
                  {filteredTeamPayouts.map((payout) => (
                    <tr key={payout.id}>
                      <td data-label="Tarih" className="small text-muted">
                        {formatDateTime(payout.paidAt)}
                      </td>
                      <td data-label="Ekip lideri">{getRepById(payout.leaderRepId)?.name ?? "—"}</td>
                      <td data-label="Tutar">{formatTRY(payout.amount)}</td>
                      <td data-label="Banka referans no">{payout.referenceNo || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
