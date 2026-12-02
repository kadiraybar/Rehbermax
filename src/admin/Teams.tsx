import { useState } from "react";
import { Link } from "react-router-dom";
import { ChevronRight, Pencil, Users } from "lucide-react";
import { PanelHead } from "./AdminLayout";
import { EarningsInfo } from "./EarningsInfo";
import { StaffTabs } from "./PageTabs";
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
  renameTeam,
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
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");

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

      <EarningsInfo />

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
              const isEditing = editingId === team.id;
              return (
                <div key={team.id} className="team-card">
                  <div className="team-card__head">
                    <span className="team-card__icon" aria-hidden="true">
                      <Users size={17} strokeWidth={1.9} />
                    </span>
                    {isEditing ? (
                      <form
                        className="team-card__editform"
                        onSubmit={(e) => {
                          e.preventDefault();
                          void (async () => {
                            setError(null);
                            setSaved(false);
                            setBusyId(team.id);
                            try {
                              await renameTeam(team.id, editName, actor);
                              setSaved(true);
                              setEditingId(null);
                            } catch (err) {
                              setError(
                                err instanceof Error ? err.message : "İşlem başarısız.",
                              );
                            } finally {
                              setBusyId(null);
                            }
                          })();
                        }}
                      >
                        <input
                          className="input"
                          value={editName}
                          onChange={(e) => setEditName(e.target.value)}
                          aria-label="Yeni ekip adı"
                          maxLength={60}
                          autoFocus
                        />
                        <button
                          type="submit"
                          className="btn btn--sm btn--primary"
                          disabled={busyId === team.id || !editName.trim()}
                        >
                          {busyId === team.id ? "Kaydediliyor…" : "Kaydet"}
                        </button>
                        <button
                          type="button"
                          className="btn btn--sm btn--ghost"
                          onClick={() => setEditingId(null)}
                        >
                          İptal
                        </button>
                      </form>
                    ) : (
                      <>
                        <div className="team-card__title">
                          <h3>
                            <Link to={`/yonetim/ekipler/${team.id}`}>{team.name}</Link>
                          </h3>
                          <p>Lider: {leader?.name ?? "—"}</p>
                        </div>
                        <button
                          type="button"
                          className="team-card__edit"
                          aria-label={`${team.name} adını düzenle`}
                          title="Ekip adını düzenle"
                          onClick={() => {
                            setEditName(team.name);
                            setEditingId(team.id);
                          }}
                        >
                          <Pencil size={14} strokeWidth={1.9} aria-hidden="true" />
                        </button>
                        <Link
                          to={`/yonetim/ekipler/${team.id}`}
                          className="team-card__chevron"
                          aria-label={`${team.name} detayını aç`}
                        >
                          <ChevronRight size={17} strokeWidth={2} aria-hidden="true" />
                        </Link>
                      </>
                    )}
                  </div>
                  <div className="team-card__meta">
                    <span
                      className={`team-card__cap${members.length >= capacity ? " is-full" : ""}`}
                    >
                      {members.length} / {capacity} kişi
                      {members.length >= capacity ? " · kapasite dolu" : ""}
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
                </div>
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
                  const memberCount = team
                    ? reps.filter((r) => r.teamId === team.id).length
                    : 0;
                  // Kapasite doluysa onay butonu açılmaz (sunucu da yeniden doğrular).
                  const full = !!team && memberCount + 1 > capacity;
                  return (
                    <tr key={app.id}>
                      <td data-label="Personel">
                        <Link to="/yonetim/temsilciler">
                          <strong>{rep?.name ?? "—"}</strong>
                        </Link>
                        <div className="text-muted small">{rep?.code ?? ""}</div>
                      </td>
                      <td data-label="Talep edilen ekip">
                        {team ? (
                          <Link to={`/yonetim/ekipler/${team.id}`}>{team.name}</Link>
                        ) : (
                          "Ekip bulunamadı"
                        )}
                        <div className="text-muted small">
                          {memberCount} / {capacity} kişi
                          {full && (
                            <span className="badge-warn"> · kapasite dolu</span>
                          )}
                        </div>
                      </td>
                      <td data-label="Başvuru tarihi" className="small">
                        {formatDate(app.createdAt)}
                      </td>
                      <td data-label="Durum">
                        <JoinStatusBadge status={app.status} />
                      </td>
                      <td data-label="İşlem" className="actions-cell">
                        {app.status !== "beklemede" ? (
                          <span className="text-muted small">
                            {app.decidedAt ? formatDate(app.decidedAt) : "—"}
                          </span>
                        ) : (
                          <span style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                            <button
                              className="btn btn--sm btn--primary"
                              type="button"
                              disabled={busyId === app.id || full}
                              title={
                                full
                                  ? `Kapasite dolu: ${memberCount}/${capacity} kişi — onaylanamaz`
                                  : undefined
                              }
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
                            {full && (
                              <span className="badge-warn" role="status">
                                Kapasite dolu ({memberCount}/{capacity})
                              </span>
                            )}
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
                  <td data-label="Personel">
                    <Link to="/yonetim/temsilciler">{rep.name}</Link>
                  </td>
                  <td data-label="Kod">{rep.code}</td>
                  <td data-label="Ekip">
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
