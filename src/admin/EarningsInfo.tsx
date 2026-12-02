import { Receipt, Users } from "lucide-react";
import { useActor } from "../lib/auth";
import { formatTRY } from "../lib/format";
import {
  getSettings,
  listCommissionPayoutSummary,
  listTeamCommissionSummary,
} from "../lib/repo";

/** Ekip liderliği payı sunucuda sabittir (bkz. 0014_team_commissions.sql). */
const TEAM_LEADER_RATE = 20;

/**
 * Hakediş ekranlarındaki bilgilendirme kutuları: iki kazanç türünün nasıl
 * hesaplandığını ve güncel toplamlarını tek bakışta gösterir. Rakamlar
 * mevcut defterlerden okunur; burada yeni bir hesaplama yapılmaz.
 */
export function EarningsInfo() {
  const actor = useActor();
  const repRate = getSettings().repCommission;
  const repRows = listCommissionPayoutSummary(actor);
  const teamRows = listTeamCommissionSummary(actor);

  const repTotals = repRows.reduce(
    (acc, row) => ({
      earned: acc.earned + row.earned,
      paid: acc.paid + row.paid,
      outstanding: acc.outstanding + row.outstanding,
    }),
    { earned: 0, paid: 0, outstanding: 0 },
  );

  const teamTotals = teamRows.reduce(
    (acc, row) => ({
      earned: acc.earned + row.earned,
      paid: acc.paid + row.paid,
      outstanding: acc.outstanding + row.outstanding,
    }),
    { earned: 0, paid: 0, outstanding: 0 },
  );

  return (
    <section className="earnings-info" aria-label="Kazanç bilgilendirmesi">
      <article className="earnings-info__card">
        <div className="earnings-info__head">
          <span className="earnings-info__icon" aria-hidden="true">
            <Receipt size={18} strokeWidth={1.9} />
          </span>
          <div className="earnings-info__title">
            <strong>Temsilci hakedişi</strong>
            <span>Kendi satışlarından kazanç</span>
          </div>
        </div>
        <p className="earnings-info__formula">
          Satış tutarı × %{repRate}. Temsilciye özel oran tanımlıysa o oran geçerlidir; satış
          kesinleştiğinde hakediş otomatik oluşur.
        </p>
        <div className="earnings-info__metrics">
          <div className="earnings-info__metric">
            <span>Toplam hakediş</span>
            <strong>{formatTRY(repTotals.earned)}</strong>
          </div>
          <div className="earnings-info__metric">
            <span>Ödenen</span>
            <strong>{formatTRY(repTotals.paid)}</strong>
          </div>
          <div className="earnings-info__metric earnings-info__metric--out">
            <span>Kalan</span>
            <strong>{formatTRY(repTotals.outstanding)}</strong>
          </div>
        </div>
      </article>

      <article className="earnings-info__card earnings-info__card--team">
        <div className="earnings-info__head">
          <span className="earnings-info__icon" aria-hidden="true">
            <Users size={18} strokeWidth={1.9} />
          </span>
          <div className="earnings-info__title">
            <strong>Ekip başkanı kazancı</strong>
            <span>Ekibinin satışından liderlik primi</span>
          </div>
        </div>
        <p className="earnings-info__formula">
          Ekip üyesinin satışında, temsilci hakedişi düştükten sonra kalan tutarın %
          {TEAM_LEADER_RATE}&apos;si ekip başkanına yazılır. Temsilci bakiyesinden ayrı defterdir.
        </p>
        <div className="earnings-info__metrics">
          <div className="earnings-info__metric">
            <span>Toplam kazanç</span>
            <strong>{formatTRY(teamTotals.earned)}</strong>
          </div>
          <div className="earnings-info__metric">
            <span>Ödenen</span>
            <strong>{formatTRY(teamTotals.paid)}</strong>
          </div>
          <div className="earnings-info__metric earnings-info__metric--out">
            <span>Kalan</span>
            <strong>{formatTRY(teamTotals.outstanding)}</strong>
          </div>
        </div>
      </article>
    </section>
  );
}
