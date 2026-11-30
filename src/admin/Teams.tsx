import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Users } from "lucide-react";
import { PanelHead } from "./AdminLayout";
import { StaffTabs } from "./StaffTabs";
import { Badge, EmptyState, ErrorBanner } from "../components/ui";
import { useActor } from "../lib/auth";
import { useLiveDataRevision } from "../lib/liveData";
import { formatDate, formatTRY } from "../lib/format";
import { summarizeSales } from "../lib/teamSales";
import {
  approveTeamJoinApplication,
  getSettings,
  listReps,
  listSales,
  listTeamJoinApplications,
  listTeams,
  rejectTeamJoinApplication,
  setRepTeam,
  updateSettings,
} from "../lib/repo";
import type { TeamJoinApplication } from "../lib/types";

function JoinStatusBadge({ status }: { status: TeamJoinApplication["status"] }) {
  if (status === "onaylandi") return <Badge tone="green">Onaylandı</Badge>;
  if (status === "reddedildi") return <Badge tone="red">Reddedildi</Badge>;
  return <Badge tone="orange">Bekliyor</Badge>;
}

/**
 * Ekip altyapısı (0011): ekip kartları, kapasite ayarı, katılım başvuruları
 * ve personelin ekip bağlantısı. Ekip KURMA personel panelindedir (createTeam);
 * liderlik değişikliği ekip detayında, transfer ise burada (admin) yapılır.
 */
export default function AdminTeams() {
  useLiveDataRevision();
  const actor = useActor();
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const teams = listTeams(actor);
  const reps = listReps(actor);
  const sales = listSales(actor);
  const capacity = getSettings().teamCapacity;
  const joinApps = listTeamJoinApplications(actor);

  async function act(fn: () => void | Promise<void>): Promise<void> {
    setError(null);
    setSaved(false);
    try {
      await fn();
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "İşlem başarısız.");
    }
  }

  /** Katılım başvurusu onay/red — sonuç satırda hâlâ beklemedeyse uygulanır. */
  async function runJoin(id: string, fn: () => Promise<void>): Promise<void> {
    setError(null);
    setSaved(false);
    setBusyId(id);
    try {
      await fn();
      setSaved(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "İşlem başarısız.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="panel-content staff-page">
      <PanelHead
        title="Personel"
        desc="Ekip yapısı, kapasite ve gerçek satış özetleri."
      />
      <StaffTabs />
      {error && <ErrorBanner message={error} />}
      {saved && <div className="info-banner">Güncellendi.</div>}

      <section className="staff-section">
        <div className="staff-section__head">
          <h2>Ekipler ({teams.length})</h2>
          <p className="text-muted small">
            Karta tıklayınca ekip detayı ve dönem bazlı satışlar açılır. Ekip kurma personel
            panelindedir; liderlik ve transfer yönetici yetkisindedir.
          </p>
        </div>
        {teams.length === 0 ? (
          <EmptyState
            icon={<Users size={30} strokeWidth={1.5} aria-hidden="true" />}
            title="Henüz ekip yok"
            description="Personel panelindeki “Ekibim” bölümünden kurulan ekipler burada listelenir."
          />
        ) : (
          <div className="team-grid">
            {teams.map((team) => {
              const members = reps.filter((rep) => rep.teamId === team.id);
              const leader = reps.find((rep) => rep.id === team.leaderRepId);
              const month = summarizeSales(
                sales,
                members.map((rep) => rep.id),
                "month",
              );
              const total = summarizeSales(
                sales,
                members.map((rep) => rep.id),
                "all",
              );
              return (
                <Link key={team.id} to={`/yonetim/ekipler/${team.id}`} className="team-card">
                  <div className="team-card__head">
                    <span className="team-card__icon" aria-hidden="true">
                      <Users size={17} strokeWidth={1.9} />
                    </span>
                    <div className="team-card__title">
                      <h3>{team.name}</h3>
                      <p>Lider: {leader?.name ?? "—"}</p>
                    </div>
                    <ChevronRight
                      className="team-card__chevron"
                      size={17}
                      strokeWidth={2}
                      aria-hidden="true"
                    />
                  </div>
                  <div className="team-card__meta">
                    <span>
                      {members.length}/{capacity} kişi
                    </span>
                    <span>Kuruluş {formatDate(team.createdAt)}</span>
                  </div>
                  <div className="team-card__sales">
                    <div>
                      <span>Bu ay</span>
                      <strong>{month.count} satış</strong>
                      <em>{formatTRY(month.amount)}</em>
                    </div>
                    <div>
                      <span>Toplam</span>
                      <strong>{total.count} satış</strong>
                      <em>{formatTRY(total.amount)}</em>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <section className="card card__pad mt-18">
        <h2 className="staff-section__title">Genel ekip kapasitesi</h2>
        <CapacityForm
          key={`cap-${capacity}`}
          value={capacity}
          onSubmit={(n) => void act(() => { updateSettings({ teamCapacity: n }, actor); })}
        />
      </section>

      <section className="card card__pad mt-18">
        <h2 className="staff-section__title">Ekip katılım başvuruları ({joinApps.length})</h2>
        <p className="text-muted small">
          Personelin ekip seçimine dayalı katılım başvuruları. Onayda kapasite ve personelin başka
          ekibe bağlı olmadığı sunucuda yeniden kontrol edilir; onaylanan satır ekip üyeliğini
          kurar, reddedilen kayıt silinmez.
        </p>
        {joinApps.length === 0 ? (
          <p className="text-muted small mt-14">Katılım başvurusu yok.</p>
        ) : (
          <div className="table-wrap">
            <table className="table" style={{ minWidth: 720, marginTop: 10 }}>
              <thead>
                <tr>
                  <th>Personel</th>
                  <th>Talep edilen ekip</th>
                  <th>Başvuru tarihi</th>
                  <th>Durum</th>
                  <th>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {joinApps.map((app) => {
                  const rep = reps.find((r) => r.id === app.repId);
                  const team = teams.find((t) => t.id === app.teamId);
                  return (
                    <tr key={app.id}>
                      <td>
                        <strong>{rep?.name ?? "—"}</strong>
                        <div className="text-muted small">{rep?.code ?? ""}</div>
                      </td>
                      <td>{team?.name ?? "Ekip bulunamadı"}</td>
                      <td className="small">{formatDate(app.createdAt)}</td>
                      <td>
                        <JoinStatusBadge status={app.status} />
                      </td>
                      <td>
                        {app.status !== "beklemede" ? (
                          <span className="text-muted small">
                            {app.decidedAt ? formatDate(app.decidedAt) : "—"}
                          </span>
                        ) : (
                          <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button
                              className="btn btn--sm btn--primary"
                              type="button"
                              disabled={busyId === app.id}
                              onClick={() =>
                                void runJoin(app.id, () => approveTeamJoinApplication(app.id, actor))
                              }
                            >
                              {busyId === app.id ? "…" : "Onayla"}
                            </button>
                            <button
                              className="btn btn--sm"
                              type="button"
                              disabled={busyId === app.id}
                              onClick={() => {
                                if (
                                  !window.confirm(
                                    `"${rep?.name ?? "Personel"}" başvurusunu reddetmek istediğinize emin misiniz?`,
                                  )
                                )
                                  return;
                                void runJoin(app.id, () => rejectTeamJoinApplication(app.id, actor));
                              }}
                            >
                              Reddet
                            </button>
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card card__pad mt-18">
        <h2 className="staff-section__title">Personel ekip bağlantısı</h2>
        <p className="text-muted small">
          Transfer yalnızca yöneticiyle yapılır; ekip lideri kendi ekibinden ayrılamaz (önce
          liderlik değiştirilir).
        </p>
        <div className="table-wrap">
          <table className="table" style={{ minWidth: 520, marginTop: 10 }}>
            <thead>
              <tr>
                <th>Personel</th>
                <th>Kod</th>
                <th>Ekip</th>
              </tr>
            </thead>
            <tbody>
              {reps.map((rep) => (
                <tr key={rep.id}>
                  <td>{rep.name}</td>
                  <td>{rep.code}</td>
                  <td>
                    <select
                      aria-label={`${rep.name} ekip bağlantısı`}
                      value={rep.teamId ?? ""}
                      onChange={(e) =>
                        void act(() => setRepTeam(rep.id, e.target.value || null, actor))
                      }
                    >
                      <option value="">Ekipte değil</option>
                      {teams.map((team) => (
                        <option key={team.id} value={team.id}>
                          {team.name}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function CapacityForm({ value, onSubmit }: { value: number; onSubmit: (n: number) => void }) {
  const [v, setV] = useState(value);
  const n = Number(v) || 0;
  return (
    <form
      className="form-row"
      style={{ alignItems: "flex-end", marginTop: 10 }}
      onSubmit={(e) => {
        e.preventDefault();
        if (n >= 2) onSubmit(n);
      }}
    >
      <label className="field" style={{ maxWidth: 260 }}>
        <span className="field__label">Kapasite (kişi — lider dahil)</span>
        <input
          type="number"
          min={2}
          max={500}
          value={v}
          onChange={(e) => setV(Number(e.target.value))}
        />
        <span className="field__hint">
          Örnek: 15 → 1 lider + en fazla 14 üye
          {n < 2 ? " · en az 2" : ""}
        </span>
      </label>
      <button className="btn btn--primary" type="submit" disabled={n < 2}>
        <Users size={16} strokeWidth={2} aria-hidden="true" /> Kapasiteyi kaydet
      </button>
    </form>
  );
}
