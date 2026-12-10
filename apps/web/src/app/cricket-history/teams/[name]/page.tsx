import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Crown } from "lucide-react";
import { cn } from "@/lib/format";
import { HistHeading, MatchLink, Monogram, NotInSource, Panel, SectionNav, Stat, TableWrap, td, tdR, th, thR, TeamLink } from "@/components/cricket-history/ui";
import { BatLeaderTable, BowlLeaderTable, TotalsTable } from "@/components/cricket-history/leader-tables";
import { fmtDate, histPath, type TeamDetail } from "@/lib/history-api";
import { histGet } from "@/lib/server-api";

export const dynamic = "force-dynamic";
const decode = (s: string) => { try { return decodeURIComponent(s); } catch { return null; } };

export async function generateMetadata({ params }: { params: Promise<{ name: string }> }): Promise<Metadata> {
  const { name } = await params;
  return { title: decode(name)?.slice(0, 80) ?? "Team" };
}

export default async function TeamPage({ params, searchParams }: { params: Promise<{ name: string }>; searchParams: Promise<{ vs?: string }> }) {
  const [{ name: raw }, sp] = await Promise.all([params, searchParams]);
  const name = decode(raw);
  if (!name || name.length > 80) notFound();
  const vs = sp.vs && sp.vs.length <= 80 ? sp.vs : undefined;
  const d = await histGet<TeamDetail>(`/teams/${encodeURIComponent(name)}${vs ? `?vs=${encodeURIComponent(vs)}` : ""}`);
  if (!d) notFound();
  const t = d.team;
  return (
    <>
      <SectionNav active="teams" />
      <HistHeading title={t.team} crumbs={[{ href: "/cricket-history", label: "IPL history" }, { href: "/cricket-history/teams", label: "Teams" }]} eyebrow="Team (name as in data)"
        subtitle={<>{t.firstSeason === t.lastSeason ? t.firstSeason : `${t.firstSeason}–${t.lastSeason}`} · {t.seasons} season{t.seasons === 1 ? "" : "s"} in the data{t.alsoAppearsAs.length > 0 && <> · Also appears as {t.alsoAppearsAs.map((n) => <TeamLink key={n} name={n} className="text-fg" />)} <span className="text-xs">(PlayNexus grouping; stats not merged)</span></>}</>}
        action={<Monogram name={t.team} size={56} square />} />
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Stat label="Played" value={t.played} /><Stat label="Won" value={t.won} /><Stat label="Lost" value={t.lost} />
        <Stat label="Tied / NR" value={`${t.tied} / ${t.noResult}`} hint={t.superOverWins ? `${t.superOverWins} super-over win${t.superOverWins === 1 ? "" : "s"}` : undefined} />
        <Stat label="Finals" value={t.finals} /><Stat label="Titles" value={t.titles} />
      </div>
      <div className="space-y-6">
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Season by season">
            <TableWrap label="Seasons">
              <thead><tr><th className={th}>Season</th><th className={thR}>P</th><th className={thR}>W</th><th className={thR}>L</th><th className={th}>Play-off stages reached</th></tr></thead>
              <tbody>{d.seasons.map((s) => (
                <tr key={s.season}><td className={td}><Link href={histPath.season(s.season)} className="font-semibold hover:underline">{s.season}</Link></td><td className={tdR}>{s.played}</td><td className={tdR}>{s.won}</td><td className={tdR}>{s.lost}</td>
                  <td className={td}>{s.champion && <Crown size={14} className="mr-1 inline text-warning" aria-label="Champion" />}{s.playoffStages ?? <span className="text-muted">–</span>}</td></tr>
              ))}</tbody>
            </TableWrap>
          </Panel>
          <Panel title="Head to head" subtitle="Select an opponent to list the matches.">
            <TableWrap label="Head to head">
              <thead><tr><th className={th}>Opponent</th><th className={thR}>P</th><th className={thR}>W</th><th className={thR}>L</th><th className={thR}>T</th><th className={thR}>NR</th></tr></thead>
              <tbody>{d.headToHead.map((h) => (
                <tr key={h.opponent} className={cn(d.vs === h.opponent && "bg-violet/10")}>
                  <td className={td}><Link href={`${histPath.team(t.team)}?vs=${encodeURIComponent(h.opponent)}#matches`} scroll={false} className="hover:underline">{h.opponent}</Link></td>
                  <td className={tdR}>{h.played}</td><td className={tdR}>{h.won}</td><td className={tdR}>{h.lost}</td><td className={tdR}>{h.tied}</td><td className={tdR}>{h.noResult}</td>
                </tr>
              ))}</tbody>
            </TableWrap>
            <p className="mt-2 text-xs text-muted">Here W/L include ties settled by a super over.</p>
          </Panel>
        </div>
        {d.vs && (
          <Panel title={`Matches v ${d.vs}`} className="scroll-mt-24">
            <div id="matches" />
            {d.vsMatches.length ? (
              <TableWrap label={`Matches against ${d.vs}`}>
                <thead><tr><th className={th}>Date</th><th className={th}>Stage</th><th className={th}>Result</th><th className={th}>Venue</th></tr></thead>
                <tbody>{d.vsMatches.map((m) => (
                  <tr key={m.id}><td className={td}>{fmtDate(m.date)}</td><td className={td}>{m.stage ?? "League"}</td><td className={td}><MatchLink id={m.id}>{m.result}</MatchLink></td><td className={td + " text-muted"}>{m.venue}</td></tr>
                ))}</tbody>
              </TableWrap>
            ) : <p className="text-sm text-muted">No matches between these names in the data.</p>}
          </Panel>
        )}
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Top run-scorers for this team"><BatLeaderTable rows={d.topRunScorers} label="Top run-scorers" /></Panel>
          <Panel title="Top wicket-takers for this team"><BowlLeaderTable rows={d.topWicketTakers} label="Top wicket-takers" /></Panel>
        </div>
        {d.toss && d.toss.matches > 0 && (
          <Panel title="Toss" subtitle="Computed from the toss recorded for each match in the data. Results count matches with a winner (ties and no results excluded).">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Tosses won" value={`${d.toss.won.tosses} of ${d.toss.matches}`} />
              <Stat label="Chose to bat / field" value={`${d.toss.won.choseBat} / ${d.toss.won.choseField}`} />
              <Stat label="Won match after winning toss" value={`${d.toss.won.tossWinnerWon} of ${d.toss.won.decided}`} hint={d.toss.won.decided ? `${Math.round((100 * d.toss.won.tossWinnerWon) / d.toss.won.decided)}%` : undefined} />
              <Stat label="Won match after losing toss" value={`${d.toss.lostTossWon} of ${d.toss.lostTossDecided}`} hint={d.toss.lostTossDecided ? `${Math.round((100 * d.toss.lostTossWon) / d.toss.lostTossDecided)}%` : undefined} />
            </div>
          </Panel>
        )}
        <div className="grid gap-6 xl:grid-cols-2">
          <Panel title="Highest totals"><TotalsTable rows={d.highestTotals} label="Highest totals" /></Panel>
          <Panel title="Not in the source data">
            <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-sm">
              {["Captains", "Coaches", "Owners", "Home ground", "Logo"].map((k) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd><NotInSource what={k} /></dd></div>)}
            </dl>
          </Panel>
        </div>
      </div>
    </>
  );
}
