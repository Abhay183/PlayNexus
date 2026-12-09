import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { HistHeading, NotInSource, Panel, PlayerLink, SectionNav, TableWrap, td, tdR, th, thR, TeamLink } from "@/components/cricket-history/ui";
import { MatchCharts } from "@/components/cricket-history/match-charts";
import { fmtDate, histPath, type MatchDetail, type MatchInnings } from "@/lib/history-api";
import { histGet } from "@/lib/server-api";

// ISR: historical data only changes on an admin import; served from cache and refreshed daily.
export const revalidate = 86400;
export function generateStaticParams() { return []; } // rendered on first request, then cached

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const d = /^\d{1,9}$/.test(id) ? await histGet<MatchDetail>(`/matches/${id}`).catch(() => null) : null;
  return { title: d ? `${d.match.team1} v ${d.match.team2}, ${d.match.season}` : "Match" };
}

export default async function MatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,9}$/.test(id)) notFound();
  const d = await histGet<MatchDetail>(`/matches/${id}`);
  if (!d) notFound();
  const m = d.match;
  const main = d.innings.filter((i) => !i.superOver);
  const supers = d.innings.filter((i) => i.superOver);
  return (
    <>
      <SectionNav />
      <HistHeading title={`${m.team1} v ${m.team2}`}
        crumbs={[{ href: "/cricket-history", label: "IPL history" }, { href: histPath.season(m.season), label: `${m.season}` }]}
        eyebrow={m.stage ?? (m.matchNumber ? `Match ${m.matchNumber}` : "League match")}
        subtitle={<>{m.dates.map((x) => fmtDate(x)).join(", ")} · {m.venue}{m.city ? `, ${m.city}` : ""}</>} />

      <div className="mb-6 grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Panel>
          <p className="font-display text-xl font-bold">{m.result}</p>
          <div className="mt-3 space-y-1.5">
            {main.map((i) => (
              <p key={i.number} className="flex flex-wrap items-baseline justify-between gap-2">
                <TeamLink name={i.team} className="font-medium" />
                <span className="tabular-nums"><span className="font-display text-lg font-bold">{i.runs}/{i.wickets}</span> <span className="text-sm text-muted">({i.oversText} ov{i.targetRuns && i.number === 2 ? `, target ${i.targetRuns}` : ""})</span></span>
              </p>
            ))}
            {supers.length > 0 && <p className="text-sm text-muted">Super over: {supers.map((i) => `${i.team} ${i.runs}/${i.wickets}`).join(" · ")}</p>}
          </div>
        </Panel>
        <Panel>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
            <dt className="text-muted">Toss</dt><dd>{m.tossWinner ? `${m.tossWinner}, chose to ${m.tossDecision}` : "–"}</dd>
            <dt className="text-muted">Player of the match</dt><dd>{m.playerOfMatch.length ? m.playerOfMatch.map((p) => <PlayerLink key={p.name} id={p.playerId} name={p.name} />) : <NotInSource what="Player of the match" />}</dd>
            {m.method && <><dt className="text-muted">Method</dt><dd>{m.method}</dd></>}
            <dt className="text-muted">Captains</dt><dd><NotInSource what="Captain" /></dd>
            <dt className="text-muted">Season</dt><dd><Link href={histPath.season(m.season)} className="hover:underline">{m.season}</Link></dd>
          </dl>
        </Panel>
      </div>

      {main.length > 0 && <Panel title="Run progression" className="mb-6"><MatchCharts innings={main.map((i) => ({ team: i.team, overs: i.overs }))} /></Panel>}

      <div className="space-y-6">
        {d.innings.map((inn) => <InningsCard key={inn.number} inn={inn} />)}
        {!d.innings.length && <Panel><p className="text-muted">No innings were played in this match according to the data.</p></Panel>}
      </div>

      <Panel title="Playing squads" subtitle="As listed in the data." className="mt-6">
        <div className="grid gap-4 sm:grid-cols-2">
          {d.squads.map((s) => (
            <div key={s.team}><h3 className="mb-1.5 text-sm font-semibold"><TeamLink name={s.team} /></h3>
              <ul className="flex flex-wrap gap-x-3 gap-y-1 text-sm">{s.players.map((p) => <li key={p.playerId}><PlayerLink id={p.playerId} name={p.name} className="font-normal" /></li>)}</ul></div>
          ))}
        </div>
      </Panel>

      <nav aria-label="Other matches this season" className="mt-6 flex flex-wrap justify-between gap-3 text-sm">
        {d.prev ? <Link href={histPath.match(d.prev.id)} className="inline-flex items-center gap-1 text-muted hover:text-fg"><ChevronLeft size={16} aria-hidden />{d.prev.team1} v {d.prev.team2}</Link> : <span />}
        {d.next && <Link href={histPath.match(d.next.id)} className="inline-flex items-center gap-1 text-muted hover:text-fg">{d.next.team1} v {d.next.team2}<ChevronRight size={16} aria-hidden /></Link>}
      </nav>
    </>
  );
}

function InningsCard({ inn }: { inn: MatchInnings }) {
  const e = inn.extras;
  return (
    <Panel title={`${inn.superOver ? "Super over – " : ""}${inn.team}`} subtitle={`Innings ${inn.number}${inn.runRate !== null ? ` · run rate ${inn.runRate}` : ""}`}
      action={<span className="font-display text-xl font-bold tabular-nums">{inn.runs}/{inn.wickets} <span className="text-sm font-normal text-muted">({inn.oversText} ov)</span></span>}>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-2">
          <TableWrap label={`${inn.team} batting`}>
            <thead><tr><th className={th}>Batter</th><th className={th}>Dismissal</th><th className={thR}>R</th><th className={thR}>B</th><th className={thR}>4s</th><th className={thR}>6s</th><th className={thR}>SR</th></tr></thead>
            <tbody>
              {inn.batting.map((b) => (
                <tr key={b.playerId}><td className={td}><PlayerLink id={b.playerId} name={b.name} /></td><td className={td + " text-muted"}>{b.dismissalText}</td><td className={tdR + " font-semibold"}>{b.runs}</td><td className={tdR}>{b.balls}</td><td className={tdR}>{b.fours}</td><td className={tdR}>{b.sixes}</td><td className={tdR}>{b.strikeRate ?? "–"}</td></tr>
              ))}
              <tr><td className={td}>Extras</td><td className={td + " text-muted"}>b {e.byes}, lb {e.legbyes}, w {e.wides}, nb {e.noballs}{e.penalty ? `, pen ${e.penalty}` : ""}</td><td className={tdR + " font-semibold"}>{e.total}</td><td className={td} colSpan={4} /></tr>
              <tr><td className={td + " font-semibold"}>Total</td><td className={td + " text-muted"}>{inn.wickets} wkts, {inn.oversText} ov</td><td className={tdR + " font-bold"}>{inn.runs}</td><td className={td} colSpan={4} /></tr>
            </tbody>
          </TableWrap>
          {inn.didNotBat.length > 0 && <p className="text-xs text-muted">Did not bat: {inn.didNotBat.join(", ")}</p>}
          {inn.absentHurt.length > 0 && <p className="text-xs text-muted">Absent hurt: {inn.absentHurt.join(", ")}</p>}
          <TableWrap label={`${inn.bowlingTeam} bowling`}>
            <thead><tr><th className={th}>Bowler ({inn.bowlingTeam})</th><th className={thR}>O</th><th className={thR}>M</th><th className={thR}>R</th><th className={thR}>W</th><th className={thR}>Econ</th><th className={thR}>0s</th><th className={thR}>Wd</th><th className={thR}>NB</th></tr></thead>
            <tbody>{inn.bowling.map((b) => (
              <tr key={b.playerId}><td className={td}><PlayerLink id={b.playerId} name={b.name} /></td><td className={tdR}>{b.overs}</td><td className={tdR}>{b.maidens}</td><td className={tdR}>{b.runs}</td><td className={tdR + " font-semibold"}>{b.wickets}</td><td className={tdR}>{b.economy ?? "–"}</td><td className={tdR}>{b.dots}</td><td className={tdR}>{b.wides}</td><td className={tdR}>{b.noballs}</td></tr>
            ))}</tbody>
          </TableWrap>
        </div>
        <div className="min-w-0 space-y-4">
          <div>
            <h3 className="mb-1.5 text-sm font-semibold">Fall of wickets</h3>
            {inn.fow.length ? (
              <ol className="flex flex-wrap gap-1.5 text-xs">
                {inn.fow.map((f, i) => (
                  <li key={i} className="rounded-md border border-line bg-bg-2/60 px-2 py-1"><span className="font-semibold tabular-nums">{f.n === null ? "–" : `${f.runs}-${f.n}`}</span> <PlayerLink id={f.playerId} name={f.player} className="font-normal" /> <span className="text-muted">({f.over} ov{f.n === null ? `, ${f.kind}` : ""})</span></li>
                ))}
              </ol>
            ) : <p className="text-xs text-muted">No wickets fell.</p>}
          </div>
          {inn.partnerships.length > 0 && (
            <div>
              <h3 className="mb-1.5 text-sm font-semibold">Partnerships</h3>
              <ul className="space-y-1.5">
                {inn.partnerships.map((p) => {
                  const max = Math.max(...inn.partnerships.map((x) => x.runs), 1);
                  return (
                    <li key={p.n} className="text-xs">
                      <div className="flex justify-between gap-2"><span className="truncate">{p.batters.map((b) => `${b.name} ${b.runs}`).join(" & ")}</span><span className="shrink-0 font-semibold tabular-nums">{p.runs}{p.unbroken ? "*" : ""} <span className="font-normal text-muted">({p.balls} b)</span></span></div>
                      <div className="mt-0.5 h-1.5 rounded-full bg-white/5"><div className="h-full rounded-full bg-violet-soft/70" style={{ width: `${(p.runs / max) * 100}%` }} /></div>
                    </li>
                  );
                })}
              </ul>
              <p className="mt-1 text-[11px] text-muted">* unbroken. Partnership runs include extras.</p>
            </div>
          )}
        </div>
      </div>
    </Panel>
  );
}
