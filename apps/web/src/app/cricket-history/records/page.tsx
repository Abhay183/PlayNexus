import type { Metadata } from "next";
import { HistHeading, MatchLink, NotImported, Panel, PlayerLink, SectionNav, TableWrap, td, tdR, th, thR, TeamLink } from "@/components/cricket-history/ui";
import { BatLeaderTable, BowlLeaderTable, FiguresTable, ScoresTable, TotalsTable } from "@/components/cricket-history/leader-tables";
import { fmtDate, type Records } from "@/lib/history-api";
import { histGet } from "@/lib/server-api";

// ISR: historical data only changes on an admin import; served from cache and refreshed daily.
export const revalidate = 86400;
export const metadata: Metadata = { title: "Records" };

export default async function RecordsPage() {
  const d = await histGet<Records>("/records");
  return (
    <>
      <SectionNav active="records" />
      <HistHeading title="All-time records" crumbs={[{ href: "/cricket-history", label: "IPL history" }]} subtitle="Computed from every match in the data (super overs excluded). Records can differ from official lists where matches are missing from the source." />
      {!d?.imported || !d.mostRuns.length ? <NotImported /> : (
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Most runs"><BatLeaderTable rows={d.mostRuns} label="Most runs" /></Panel>
          <Panel title="Most wickets" subtitle="Bowler-credited dismissals only"><BowlLeaderTable rows={d.mostWickets} label="Most wickets" /></Panel>
          <Panel title="Highest individual scores"><ScoresTable rows={d.highestScores} label="Highest scores" /></Panel>
          <Panel title="Best bowling figures"><FiguresTable rows={d.bestFigures} label="Best figures" /></Panel>
          <Panel title="Highest team totals"><TotalsTable rows={d.highestTotals} label="Highest totals" /></Panel>
          <Panel title="Lowest team totals" subtitle={d.qualifications.lowestTotals}><TotalsTable rows={d.lowestTotals} label="Lowest totals" /></Panel>
          <Panel title="Most sixes (career)"><BatLeaderTable rows={d.mostSixes} label="Most sixes" metric="sixes" /></Panel>
          <Panel title="Most sixes in an innings"><ScoresTable rows={d.mostSixesInnings} label="Most sixes in an innings" metric="sixes" /></Panel>
          {([["Fastest fifties", d.fastestFifties], ["Fastest hundreds", d.fastestHundreds]] as const).map(([title, rows]) => (
            <Panel key={title} title={title} subtitle={d.qualifications.fastest}>
              <TableWrap label={title}>
                <thead><tr><th className={th}>#</th><th className={th}>Player</th><th className={thR}>Balls</th><th className={thR}>Final score</th><th className={th}>Team</th><th className={th}>Against</th><th className={th}>Match</th></tr></thead>
                <tbody>{rows.map((r, i) => (
                  <tr key={`${r.playerId}-${r.matchId}`}><td className={td}>{i + 1}</td><td className={td}><PlayerLink id={r.playerId} name={r.name} /></td><td className={tdR + " font-semibold"}>{r.balls}</td><td className={tdR}>{r.finalScore}</td><td className={td}><TeamLink name={r.team} /></td><td className={td}><TeamLink name={r.opponent} /></td><td className={td}><MatchLink id={r.matchId}>{fmtDate(r.date)}</MatchLink></td></tr>
                ))}</tbody>
              </TableWrap>
            </Panel>
          ))}
          <Panel title="Most catches" subtitle="Fielding catches incl. caught & bowled; substitutes not credited">
            <TableWrap label="Most catches">
              <thead><tr><th className={th}>#</th><th className={th}>Player</th><th className={thR}>Catches</th><th className={thR}>Stumpings</th></tr></thead>
              <tbody>{d.mostCatches.map((r, i) => <tr key={r.playerId}><td className={td}>{i + 1}</td><td className={td}><PlayerLink id={r.playerId} name={r.name} /></td><td className={tdR + " font-semibold"}>{r.catches}</td><td className={tdR}>{r.stumpings}</td></tr>)}</tbody>
            </TableWrap>
          </Panel>
          <Panel title="Best economy" subtitle={d.qualifications.bestEconomy}>
            <TableWrap label="Best economy">
              <thead><tr><th className={th}>#</th><th className={th}>Player</th><th className={thR}>Econ</th><th className={thR}>Overs</th><th className={thR}>Wkts</th></tr></thead>
              <tbody>{d.bestEconomy.map((r, i) => <tr key={r.playerId}><td className={td}>{i + 1}</td><td className={td}><PlayerLink id={r.playerId} name={r.name} /></td><td className={tdR + " font-semibold"}>{r.economy}</td><td className={tdR}>{r.overs}</td><td className={tdR}>{r.wickets}</td></tr>)}</tbody>
            </TableWrap>
          </Panel>
          <Panel title="Highest strike rate" subtitle={d.qualifications.bestStrikeRate}>
            <TableWrap label="Highest strike rate">
              <thead><tr><th className={th}>#</th><th className={th}>Player</th><th className={thR}>SR</th><th className={thR}>Runs</th><th className={thR}>Balls</th></tr></thead>
              <tbody>{d.bestStrikeRate.map((r, i) => <tr key={r.playerId}><td className={td}>{i + 1}</td><td className={td}><PlayerLink id={r.playerId} name={r.name} /></td><td className={tdR + " font-semibold"}>{r.strikeRate}</td><td className={tdR}>{r.runs}</td><td className={tdR}>{r.balls}</td></tr>)}</tbody>
            </TableWrap>
          </Panel>
        </div>
      )}
    </>
  );
}
