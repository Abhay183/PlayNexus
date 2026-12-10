import type { Metadata } from "next";
import { HistHeading, NotImported, Panel, SectionNav, TableWrap, td, tdR, th, thR } from "@/components/cricket-history/ui";
import { type VenuesList } from "@/lib/history-api";
import { histGet } from "@/lib/server-api";

// ISR: historical data only changes on an admin import; served from cache and refreshed daily.
export const revalidate = 86400;
export const metadata: Metadata = { title: "Venues" };

export default async function VenuesPage() {
  const d = await histGet<VenuesList>("/venues");
  return (
    <>
      <SectionNav active="venues" />
      <HistHeading title="Venues" crumbs={[{ href: "/cricket-history", label: "IPL history" }]} subtitle={d?.note ?? "Grounds as recorded in the data."} />
      {!d?.imported || !d.venues.length ? <NotImported /> : (
        <Panel>
          <TableWrap label="Venues">
            <thead><tr><th className={th}>Venue</th><th className={th}>City</th><th className={thR}>Matches</th><th className={th}>Seasons</th><th className={thR}>Avg 1st inns</th><th className={thR}>Highest 1st inns</th><th className={thR}>Won batting 1st</th><th className={thR}>Won chasing</th><th className={thR}>Toss: chose bat / field</th><th className={thR}>Toss winner won</th></tr></thead>
            <tbody>{d.venues.map((v) => (
              <tr key={v.venue}>
                <td className={td + " font-medium"}>{v.venue}</td><td className={td + " text-muted"}>{v.city ?? "–"}</td><td className={tdR}>{v.matches}</td>
                <td className={td + " text-muted"}>{v.firstSeason === v.lastSeason ? v.firstSeason : `${v.firstSeason}–${v.lastSeason}`}</td>
                <td className={tdR}>{v.averageFirstInnings ?? "–"}</td><td className={tdR}>{v.highestFirstInnings ?? "–"}</td><td className={tdR}>{v.battingFirstWins}</td><td className={tdR}>{v.chasingWins}</td>
                <td className={tdR}>{v.toss ? `${v.toss.choseBat} / ${v.toss.choseField}` : "–"}</td>
                <td className={tdR}>{v.toss && v.toss.decided ? `${v.toss.tossWinnerWon} of ${v.toss.decided} (${Math.round((100 * v.toss.tossWinnerWon) / v.toss.decided)}%)` : "–"}</td>
              </tr>
            ))}</tbody>
          </TableWrap>
          <p className="mt-3 text-xs text-muted">Average first-innings score excludes no-results and rain-rule (D/L) matches. Wins exclude ties and no results. Toss columns: decisions by the toss winner, and how often the toss winner won among matches with a result.</p>
        </Panel>
      )}
    </>
  );
}
