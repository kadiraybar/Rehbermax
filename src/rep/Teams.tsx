import { Link } from "react-router-dom";
import { Clock3, Users } from "lucide-react";
import { useActor } from "../lib/auth";
import { formatDate, formatDateTime } from "../lib/format";
import {
  getMyTeam,
  getSettings,
  listTeamJoinApplications,
  listTeamsOverview,
} from "../lib/repo";
import type { TeamJoinApplication } from "../lib/types";

/**
 * Temsilcinin kendi ekip durumunu ve yaptığı başvuruları gösterir.
 */
function JoinStatusBadge({ status }: { status: TeamJoinApplication["status"] }) {
  if (status === "onaylandi") return <span className="rep-badge rep-badge--green">Onaylandı</span>;
  if (status === "reddedildi") return <span className="rep-badge rep-badge--red">Reddedildi</span>;
  return <span className="rep-badge rep-badge--amber">Bekliyor</span>;
}

export default function RepTeams() {
  const actor = useActor();
  const overview = listTeamsOverview();
  const myTeam = getMyTeam(actor);
  const apps = listTeamJoinApplications(actor);
  const pending = apps.find((a) => a.status === "beklemede");
  const capacity = getSettings().teamCapacity;

  return (
    <div className="rep-stack">
      {/* Durumum: ekibim (üyeler + kapasite) */}
      <section className="rep-card">
        <div className="rep-card__head">
          <h2>
            <Users size={17} strokeWidth={2} aria-hidden="true" />{" "}
            {myTeam ? "Ekibim" : "Ekip durumum"}
          </h2>
        </div>

        {myTeam ? (
          <>
            <div className="rep-team-summary">
              <div className="rep-team-summary__identity">
                <span className="rep-team-summary__eyebrow">EKİBİNİZ</span>
                <strong>{myTeam.team.name}</strong>
                <span className="rep-team-summary__leader">
                  Lider: {myTeam.members.find((m) => m.id === myTeam.team.leaderRepId)?.name ?? "—"}
                </span>
              </div>
              <span className="rep-team-summary__count">
                {myTeam.members.length}/{capacity} üye
              </span>
            </div>
            <ul className="rep-list">
              {myTeam.members.map((m) => (
                <li key={m.id}>
                  <div className="rep-row">
                    <span className="rep-row__main">
                      <strong>{m.name}</strong>
                      <span>{m.code}</span>
                    </span>
                    <span className="rep-row__side">
                      {m.id === actor.repId ? (
                        <span className="rep-badge rep-badge--green">Siz</span>
                      ) : null}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="rep-note" style={{ marginTop: 12 }}>
              <Users size={16} strokeWidth={1.9} aria-hidden="true" />
              <span>
                Ekip değişikliği yönetici onayıyla yapılır; başka bir ekibe geçiş için başvuru
                yapamazsınız. Kendi ekibinizi kurma yetkiniz korunur.
              </span>
            </div>
          </>
        ) : (
          <p className="text-muted small">
            Henüz bir ekibe bağlı değilsiniz. <Link to="/temsilci">Ana Sayfa</Link>&apos;ndaki
            &quot;Ekibim&quot; bölümünden kendi ekibinizi kurabilirsiniz (lider siz olursunuz).
          </p>
        )}
      </section>

      {/* Başvurularım */}
      <section className="rep-card">
        <div className="rep-card__head">
          <h2>
            <Clock3 size={17} strokeWidth={2} aria-hidden="true" /> Başvurularım
          </h2>
        </div>
        {apps.length === 0 ? (
          <p className="text-muted small">Henüz ekip katılım başvurunuz yok.</p>
        ) : (
          <ul className="rep-list">
            {apps.map((app) => (
              <li key={app.id}>
                <div className="rep-row">
                  <span className="rep-row__main">
                    <strong>
                      {overview.find((o) => o.teamId === app.teamId)?.teamName ?? "Ekip"}
                    </strong>
                    <span>
                      {formatDate(app.createdAt)}
                      {app.decidedAt ? ` · karar: ${formatDateTime(app.decidedAt)}` : " · yönetici onayı bekliyor"}
                    </span>
                  </span>
                  <span className="rep-row__side">
                    <JoinStatusBadge status={app.status} />
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {pending && (
          <div className="rep-note" style={{ marginTop: 12 }}>
            <Clock3 size={16} strokeWidth={1.9} aria-hidden="true" />
            <span>Bekleyen başvurunuz varken yenisini açamazsınız; sonuçlandıktan sonra tekrar deneyebilirsiniz.</span>
          </div>
        )}
      </section>

    </div>
  );
}
