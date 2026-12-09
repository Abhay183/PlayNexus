import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Crown, Medal } from "lucide-react";
import { cn } from "@/lib/format";
import { HistHeading, MatchLink, NotInSource, Panel, PlayerLink, SectionNav, Stat, TableWrap, td, tdR, th, thR, TeamLink } from "@/components/cricket-history/ui";
import { BatLeaderTable, BowlLeaderTable, FiguresTable, ScoresTable, TotalsTable } from "@/components/cricket-history/leader-tables";
import { fmtDate, fmtNrr, histPath, type SeasonDetail } from "@/lib/history-api";
import { histGet } from "@/lib/server-api";

export const dynamic = "force-dynamic";
const TABS = [{ k: "overview", label: "Overview" }, { k: "table", label: "Points table" }, { k: "results", label: "Results" }, { k: "stats", label: "Stats leaders" }] as const;
type Tab = (typeof TABS)[number]["k"];

export async function generateMetadata({ params }: { params: Promise<{ season: string }> }): Promise<Metadata> {
  const { season } = await params;
  return { title: /^\d{4}$/.test(season) ? `${season} season` : "Season" };
}

export default async function SeasonPage({ params, searchParams }: { params: Promise<{ season: string }>; searchParams: Promise<{ tab?: string }> }) {
  const [{ season }, sp] = await Promise.all([params, searchParams]);
  if (!/^\d{4}$/.test(season)) notFound();
  const d = await histGet<SeasonDetail>(`/seasons/${season}`);
  if (!d) notFound();
  const tab: Tab = (TABS.find((t) => t.k === sp.tab)?.k ?? "overview") as Tab;
  const playoffs = d.fixtures.filter((f) => f.stage);
  const sameLabel = d.label === String(d.season);

  return (
    <>
      <SectionNav />
      <HistHeading title={`${d.season} season`} crumbs={[{ href: "/cricket-history", label: "IPL history" }]}
        subtitle={<>{d.coverage.matchesInData} matches in the data, {fmtDate(d.coverage.firstDate)} – {fmtDate(d.coverage.lastDate)} · {d.teams.length} teams{!sameLabel && <> · Cricsheet season label “{d.label}”</>}</>} />

      <nav aria-label="Season sections" className="no-scrollbar -mx-4 mb-5 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
        {TABS.map((t) => (
          <Link key={t.k} href={`${histPath.season(d.season)}${t.k === "overview" ? "" : `?tab=${t.k}`}`} aria-current={tab === t.k ? "page" : undefined} scroll={false}
            className={cn("-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-medium", tab === t.k ? "border-violet text-fg" : "border-transparent text-muted hover:text-fg")}>{t.label}</Link>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="space-y-6">
          <div className="grid gap-4 md:grid-cols-2">
            <Panel>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted">Champion</p>
              {d.champion ? (
                <p className="mt-1 flex items-center gap-2 font-display text-2xl font-bold"><Crown className="shrink-0 text-warning" size={22} aria-hidden /><TeamLink name={d.champion} /></p>
              ) : <p className="mt-1 text-muted">{d.championNote}</p>}
              {d.runnerUp && <p className="mt-1 text-sm text-muted">Runner-up: <TeamLink name={d.runnerUp} className="text-fg" /></p>}
              {d.final && <p className="mt-3 text-sm">Final: <MatchLink id={d.final.matchId}>{d.final.result}</MatchLink> <span className="text-muted">· {d.final.venue} · {fmtDate(d.final.date)}</span></p>}
            </Panel>
            <div className="grid grid-cols-2 gap-3">
              <Stat label="Matches in data" value={d.coverage.matchesInData} />
              <Stat label="League matches" value={d.coverage.leagueMatchesInData} />
              <Stat label="Play-off matches" value={d.coverage.playoffMatchesInData} />
              <Stat label="Final in data" value={d.coverage.finalInData ? "Yes" : "No"} />
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <CapCard title="Most runs (Orange Cap)" icon="orange" leader={d.leaders.runs[0] ? { id: d.leaders.runs[0].playerId, name: d.leaders.runs[0].name, value: `${d.leaders.runs[0].runs} runs`, detail: `${d.leaders.runs[0].innings} inns · SR ${d.leaders.runs[0].strikeRate ?? "–"}` } : null} />
            <CapCard title="Most wickets (Purple Cap)" icon="purple" leader={d.leaders.wickets[0] ? { id: d.leaders.wickets[0].playerId, name: d.leaders.wickets[0].name, value: `${d.leaders.wickets[0].wickets} wickets`, detail: `${d.leaders.wickets[0].innings} inns · econ ${d.leaders.wickets[0].economy ?? "–"}` } : null} />
          </div>
          <p className="text-xs text-muted">Run and wicket leaders are computed from the Cricsheet data for the matches present (super overs excluded; wickets are bowler-credited dismissals only), so they may differ from official figures if matches are missing. “Orange Cap” and “Purple Cap” are IPL award names belonging to their owners; PlayNexus is not affiliated with the IPL or BCCI.</p>
          <Panel title="Awards not in the data">
            <dl className="grid gap-2 text-sm sm:grid-cols-3">
              {["Most Valuable Player", "Emerging Player", "Fair Play award"].map((a) => (<div key={a}><dt className="text-muted">{a}</dt><dd><NotInSource what={a} /></dd></div>))}
            </dl>
          </Panel>
          {playoffs.length > 0 && (
            <Panel title="Play-offs" subtitle="Stage names as recorded in the data.">
              <FixtureList fixtures={playoffs} />
            </Panel>
          )}
        </div>
      )}

      {tab === "table" && (
        <Panel title="Points table" subtitle={<>Computed from available match data: {d.coverage.leagueMatchesInData} league-stage matches. Win 2, no result 1; a tie goes to the super-over winner. NRR uses legal balls, full quota when bowled out, and the D/L target rule. Sorted by points, then NRR – official tie-breakers may differ.</>}>
          <TableWrap label={`${d.season} points table`}>
            <thead><tr><th className={th}>#</th><th className={th}>Team</th><th className={thR}>P</th><th className={thR}>W</th><th className={thR}>L</th><th className={thR}>T</th><th className={thR}>NR</th><th className={thR}>Pts</th><th className={thR}>NRR</th><th className={thR}>For</th><th className={thR}>Against</th></tr></thead>
            <tbody>{d.table.map((r, i) => (
              <tr key={r.team}>
                <td className={td}>{i + 1}</td><td className={td}><TeamLink name={r.team} className="font-medium" /></td>
                <td className={tdR}>{r.played}</td><td className={tdR}>{r.won}</td><td className={tdR}>{r.lost}</td><td className={tdR}>{r.tied}</td><td className={tdR}>{r.noResult}</td>
                <td className={tdR + " font-bold"}>{r.points}</td><td className={tdR}>{fmtNrr(r.nrr)}</td>
                <td className={tdR + " text-muted"}>{r.runsFor}/{overs(r.ballsFaced)}</td><td className={tdR + " text-muted"}>{r.runsAgainst}/{overs(r.ballsBowled)}</td>
              </tr>
            ))}</tbody>
          </TableWrap>
        </Panel>
      )}

      {tab === "results" && <Panel title="Results" subtitle="All matches of the season in the data, in date order."><FixtureList fixtures={d.fixtures} /></Panel>}

      {tab === "stats" && (
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Most runs (Orange Cap)" subtitle="Computed from Cricsheet data"><BatLeaderTable rows={d.leaders.runs} label="Most runs" /></Panel>
          <Panel title="Most wickets (Purple Cap)" subtitle="Computed from Cricsheet data"><BowlLeaderTable rows={d.leaders.wickets} label="Most wickets" /></Panel>
          <Panel title="Most sixes"><BatLeaderTable rows={d.leaders.sixes} label="Most sixes" metric="sixes" /></Panel>
          <Panel title="Best bowling figures"><FiguresTable rows={d.leaders.bestFigures} label="Best figures" /></Panel>
          <Panel title="Highest individual scores"><ScoresTable rows={d.leaders.highestScores} label="Highest scores" /></Panel>
          <Panel title="Highest team totals"><TotalsTable rows={d.leaders.highestTotals} label="Highest totals" /></Panel>
        </div>
      )}
    </>
  );
}

const overs = (balls: number) => `${Math.floor(balls / 6)}${balls % 6 ? `.${balls % 6}` : ""}`;

function CapCard({ title, leader, icon }: { title: string; icon: "orange" | "purple"; leader: { id: string; name: string; value: string; detail: string } | null }) {
  return (
    <Panel>
      <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted"><Medal size={14} className={icon === "orange" ? "text-warning" : "text-violet-soft"} aria-hidden />{title}</p>
      {leader ? (
        <>
          <p className="mt-1 font-display text-xl font-bold"><PlayerLink id={leader.id} name={leader.name} /></p>
          <p className="text-sm"><span className="font-semibold">{leader.value}</span> <span className="text-muted">· {leader.detail}</span></p>
        </>
      ) : <p className="mt-1 text-muted">No data</p>}
    </Panel>
  );
}

function FixtureList({ fixtures }: { fixtures: SeasonDetail["fixtures"] }) {
  return (
    <TableWrap label="Matches">
      <thead><tr><th className={th}>Date</th><th className={th}>Match</th><th className={th}>Teams & scores</th><th className={th}>Result</th><th className={th}>Player of the match</th><th className={th}>Venue</th></tr></thead>
      <tbody>{fixtures.map((f) => (
        <tr key={f.id} className="align-top">
          <td className={td + " text-muted"}>{fmtDate(f.date)}</td>
          <td className={td}>{f.stage ?? (f.matchNumber ? `#${f.matchNumber}` : "League")}</td>
          <td className={td}>
            {f.teams.map((t) => { const i = f.innings.find((x) => x.team === t); return (
              <div key={t} className="flex justify-between gap-4"><span className={cn(f.winner === t && "font-semibold")}>{t}</span><span className="tabular-nums text-muted">{i ? `${i.runs}/${i.wickets} (${i.overs})` : "–"}</span></div>
            ); })}
          </td>
          <td className={td}><MatchLink id={f.id}>{f.result}</MatchLink>{f.superOver && <span className="ml-1 text-xs text-muted">(super over)</span>}</td>
          <td className={td}>{f.playerOfMatch.length ? f.playerOfMatch.map((p) => <PlayerLink key={p.name} id={p.playerId} name={p.name} />) : <span className="text-muted">–</span>}</td>
          <td className={td + " text-muted"}>{f.venue}</td>
        </tr>
      ))}</tbody>
    </TableWrap>
  );
}
