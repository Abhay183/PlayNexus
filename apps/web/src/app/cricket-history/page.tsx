import Link from "next/link";
import { Crown, Trophy } from "lucide-react";
import { HistHeading, MatchLink, NotImported, Panel, PlayerLink, SectionNav, Stat, TableWrap, td, tdR, th, thR, TeamLink } from "@/components/cricket-history/ui";
import { PlayerSearch } from "@/components/cricket-history/player-search";
import { fmtDate, histPath, type Overview } from "@/lib/history-api";
import { histGet } from "@/lib/server-api";

// ISR: historical data only changes on an admin import; served from cache and refreshed daily.
export const revalidate = 86400;

export default async function CricketHistoryHub() {
  const o = await histGet<Overview>("/overview");
  const seasons = o?.seasons ?? [];
  return (
    <>
      <SectionNav active="hub" />
      <HistHeading title="IPL history" subtitle="Every season in the Cricsheet ball-by-ball archive: champions, points tables, scorecards and records – all computed from the data, nothing added." />
      {!o?.imported || !seasons.length ? <NotImported /> : (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Seasons" value={o.totals!.seasons} hint={`${seasons[0].season}–${seasons[seasons.length - 1].season}`} />
            <Stat label="Matches" value={o.totals!.matches.toLocaleString("en")} hint="in the source data" />
            <Stat label="Players" value={o.totals!.players.toLocaleString("en")} />
            <Stat label="Finals in data" value={seasons.filter((s) => s.final).length} hint={`of ${seasons.length} seasons`} />
          </div>

          <Panel title="Player search"><PlayerSearch /></Panel>

          <Panel title="Seasons" subtitle="Champion = winner of the season's final as recorded in the data.">
            <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {[...seasons].reverse().map((s) => (
                <li key={s.season}>
                  <Link href={histPath.season(s.season)} className="group block h-full rounded-xl border border-line bg-bg-2/60 p-3.5 transition-colors hover:border-violet/50">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-display text-2xl font-bold">{s.season}</span>
                      <span className="text-xs text-muted">{s.matches} matches · {s.teams} teams</span>
                    </div>
                    {s.champion ? (
                      <p className="mt-2 flex items-center gap-1.5 text-sm"><Crown size={15} className="shrink-0 text-warning" aria-hidden /><span className="sr-only">Champion:</span><span className="truncate font-semibold">{s.champion}</span></p>
                    ) : <p className="mt-2 text-sm text-muted">{s.championNote}</p>}
                    {s.runnerUp && <p className="mt-0.5 truncate text-xs text-muted">Runner-up: {s.runnerUp}</p>}
                    <p className="mt-2 text-[11px] text-muted">{fmtDate(s.firstDate)} – {fmtDate(s.lastDate)}</p>
                  </Link>
                </li>
              ))}
            </ol>
          </Panel>

          <div className="grid gap-6 lg:grid-cols-2">
            <Panel title="All-time most runs" subtitle="Computed from Cricsheet data (super overs excluded)." action={<Link href="/cricket-history/records" className="text-sm text-violet-soft hover:underline">All records</Link>}>
              <TableWrap label="All-time most runs">
                <thead><tr><th className={th}>#</th><th className={th}>Player</th><th className={thR}>Inns</th><th className={thR}>Runs</th><th className={thR}>HS</th><th className={thR}>Avg</th><th className={thR}>SR</th></tr></thead>
                <tbody>{o.leaders!.runs.map((p, i) => (
                  <tr key={p.playerId}><td className={td}>{i + 1}</td><td className={td}><PlayerLink id={p.playerId} name={p.name} /></td><td className={tdR}>{p.innings}</td><td className={tdR + " font-semibold"}>{p.runs}</td><td className={tdR}>{p.highest}</td><td className={tdR}>{p.average ?? "–"}</td><td className={tdR}>{p.strikeRate ?? "–"}</td></tr>
                ))}</tbody>
              </TableWrap>
            </Panel>
            <Panel title="All-time most wickets" subtitle="Bowler-credited dismissals only (run outs excluded).">
              <TableWrap label="All-time most wickets">
                <thead><tr><th className={th}>#</th><th className={th}>Player</th><th className={thR}>Inns</th><th className={thR}>Wkts</th><th className={thR}>Best</th><th className={thR}>Econ</th><th className={thR}>Avg</th></tr></thead>
                <tbody>{o.leaders!.wickets.map((p, i) => (
                  <tr key={p.playerId}><td className={td}>{i + 1}</td><td className={td}><PlayerLink id={p.playerId} name={p.name} /></td><td className={tdR}>{p.innings}</td><td className={tdR + " font-semibold"}>{p.wickets}</td><td className={tdR}>{p.best}</td><td className={tdR}>{p.economy ?? "–"}</td><td className={tdR}>{p.average ?? "–"}</td></tr>
                ))}</tbody>
              </TableWrap>
            </Panel>
          </div>

          <Panel title="Finals" subtitle="As recorded in the data.">
            <TableWrap label="Finals by season">
              <thead><tr><th className={th}>Season</th><th className={th}>Champion</th><th className={th}>Runner-up</th><th className={th}>Result</th><th className={th}>Venue</th></tr></thead>
              <tbody>{[...seasons].reverse().map((s) => (
                <tr key={s.season}>
                  <td className={td}><Link href={histPath.season(s.season)} className="font-semibold hover:underline">{s.season}</Link></td>
                  <td className={td}>{s.champion ? <span className="inline-flex items-center gap-1.5"><Trophy size={14} className="text-warning" aria-hidden /><TeamLink name={s.champion} /></span> : <span className="text-muted">–</span>}</td>
                  <td className={td}>{s.runnerUp ? <TeamLink name={s.runnerUp} /> : "–"}</td>
                  <td className={td}>{s.final ? <MatchLink id={s.final.matchId}>{s.final.result}</MatchLink> : <span className="text-muted">Final not in source data</span>}</td>
                  <td className={td + " text-muted"}>{s.final?.venue ?? "–"}</td>
                </tr>
              ))}</tbody>
            </TableWrap>
          </Panel>
        </div>
      )}
    </>
  );
}
