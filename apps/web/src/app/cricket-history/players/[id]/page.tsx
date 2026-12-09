import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { GitCompare } from "lucide-react";
import { HistHeading, MatchLink, Monogram, NotInSource, Panel, SectionNav, Stat, TableWrap, td, tdR, th, thR, TeamLink } from "@/components/cricket-history/ui";
import { FiguresTable, ScoresTable } from "@/components/cricket-history/leader-tables";
import { fmtDate, histPath, type PlayerProfile } from "@/lib/history-api";
import { histGet } from "@/lib/server-api";

// ISR: historical data only changes on an admin import; served from cache and refreshed daily.
export const revalidate = 86400;
export function generateStaticParams() { return []; } // rendered on first request, then cached

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const d = /^[0-9a-f]{8}$/.test(id) ? await histGet<PlayerProfile>(`/players/${id}`).catch(() => null) : null;
  return { title: d?.player.name ?? "Player" };
}

export default async function PlayerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f]{8}$/.test(id)) notFound();
  const d = await histGet<PlayerProfile>(`/players/${id}`);
  if (!d) notFound();
  const { batting: bat, bowling: bowl, fielding: fld } = d.career;
  return (
    <>
      <SectionNav active="players" />
      <HistHeading title={d.player.name} crumbs={[{ href: "/cricket-history", label: "IPL history" }, { href: "/cricket-history/players", label: "Players" }]}
        eyebrow="Player profile"
        subtitle={<span className="flex flex-wrap items-center gap-x-2">{d.teams.map((t, i) => <span key={t.team}>{i > 0 && "· "}<TeamLink name={t.team} /> <span className="text-muted">({t.seasons.length === 1 ? t.seasons[0] : `${t.seasons[0]}–${t.seasons[t.seasons.length - 1]}`})</span></span>)}</span>}
        action={<div className="flex items-center gap-3"><Monogram name={d.player.name} size={56} /><Link href={`/cricket-history/players/compare?a=${d.player.id}`} className="inline-flex items-center gap-1.5 rounded-lg border border-line px-3 py-2 text-sm hover:border-violet/50"><GitCompare size={15} aria-hidden /> Compare</Link></div>} />

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Matches" value={d.career.matches} />
        <Stat label="Runs" value={bat?.runs ?? 0} hint={bat ? `HS ${bat.highest}` : undefined} />
        <Stat label="Bat avg / SR" value={bat ? `${bat.average ?? "–"} / ${bat.strikeRate ?? "–"}` : "–"} />
        <Stat label="Wickets" value={bowl?.wickets ?? 0} hint={bowl?.best ? `Best ${bowl.best}` : undefined} />
        <Stat label="Economy" value={bowl?.economy ?? "–"} />
        <Stat label="Player of the match" value={d.career.playerOfMatch} hint="awards in the data" />
      </div>

      <div className="space-y-6">
        <Panel title="Season by season" subtitle="Computed from Cricsheet data; super overs excluded. Teams as named in the data that season.">
          <TableWrap label="Season by season">
            <thead><tr><th className={th}>Season</th><th className={th}>Team</th><th className={thR}>M</th><th className={thR}>Runs</th><th className={thR}>HS</th><th className={thR}>Avg</th><th className={thR}>SR</th><th className={thR}>50/100</th><th className={thR}>4s/6s</th><th className={thR}>Wkts</th><th className={thR}>Best</th><th className={thR}>Econ</th><th className={thR}>Ct</th><th className={thR}>St</th><th className={thR}>RO</th></tr></thead>
            <tbody>{d.seasons.map((s) => (
              <tr key={s.season}>
                <td className={td}><Link href={histPath.season(s.season)} className="font-semibold hover:underline">{s.season}</Link></td>
                <td className={td + " text-muted"}>{s.teams.join(", ")}</td><td className={tdR}>{s.matches}</td>
                <td className={tdR + " font-semibold"}>{s.batting?.runs ?? "–"}</td><td className={tdR}>{s.batting?.highest ?? "–"}</td><td className={tdR}>{s.batting?.average ?? "–"}</td><td className={tdR}>{s.batting?.strikeRate ?? "–"}</td>
                <td className={tdR}>{s.batting ? `${s.batting.fifties}/${s.batting.hundreds}` : "–"}</td><td className={tdR}>{s.batting ? `${s.batting.fours}/${s.batting.sixes}` : "–"}</td>
                <td className={tdR + " font-semibold"}>{s.bowling?.wickets ?? "–"}</td><td className={tdR}>{s.bowling?.best ?? "–"}</td><td className={tdR}>{s.bowling?.economy ?? "–"}</td>
                <td className={tdR}>{s.fielding.catches}</td><td className={tdR}>{s.fielding.stumpings}</td><td className={tdR}>{s.fielding.runOuts}</td>
              </tr>
            ))}</tbody>
          </TableWrap>
        </Panel>

        <div className="grid gap-6 lg:grid-cols-3">
          <Panel title="Batting career">{bat ? <Dl rows={[["Innings", bat.innings], ["Not outs", bat.notOuts], ["Runs", bat.runs], ["Balls", bat.balls], ["Highest", bat.highest ?? "–"], ["Average", bat.average ?? "–"], ["Strike rate", bat.strikeRate ?? "–"], ["50s / 100s", `${bat.fifties} / ${bat.hundreds}`], ["4s / 6s", `${bat.fours} / ${bat.sixes}`]]} /> : <p className="text-sm text-muted">Did not bat in the data.</p>}</Panel>
          <Panel title="Bowling career">{bowl ? <Dl rows={[["Innings", bowl.innings], ["Overs", bowl.overs], ["Wickets", bowl.wickets], ["Best", bowl.best ?? "–"], ["Average", bowl.average ?? "–"], ["Economy", bowl.economy ?? "–"], ["Strike rate", bowl.strikeRate ?? "–"], ["Maidens", bowl.maidens], ["4w / 5w+", `${bowl.fourW} / ${bowl.fiveW}`]]} /> : <p className="text-sm text-muted">Did not bowl in the data.</p>}</Panel>
          <Panel title="Fielding & other">
            <Dl rows={[["Catches", fld.catches], ["Stumpings", fld.stumpings], ["Run outs (involved)", fld.runOuts]]} />
            <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-t border-line pt-3 text-sm">
              {["Role", "Date of birth", "Auction price", "Jersey number"].map((k) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd><NotInSource what={k} /></dd></div>)}
            </dl>
          </Panel>
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Best scores"><ScoresTable rows={d.best.scores} label="Best scores" /></Panel>
          <Panel title="Best bowling figures"><FiguresTable rows={d.best.figures} label="Best figures" /></Panel>
        </div>

        <Panel title="Most recent matches in the data">
          <TableWrap label="Recent matches">
            <thead><tr><th className={th}>Date</th><th className={th}>For</th><th className={th}>Against</th><th className={th}>Batting</th><th className={th}>Bowling</th><th className={th}>Result</th></tr></thead>
            <tbody>{d.recent.map((r) => (
              <tr key={r.matchId}><td className={td}><MatchLink id={r.matchId}>{fmtDate(r.date)}</MatchLink></td><td className={td}>{r.team}</td><td className={td}>{r.opponent}</td><td className={td}>{r.batting ?? "–"}</td><td className={td}>{r.bowling ?? "–"}</td><td className={td + " text-muted"}>{r.result}</td></tr>
            ))}</tbody>
          </TableWrap>
        </Panel>
      </div>
    </>
  );
}

function Dl({ rows }: { rows: [string, string | number][] }) {
  return (
    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-sm">
      {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="text-right font-medium tabular-nums">{v}</dd></div>)}
    </dl>
  );
}
