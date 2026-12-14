"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDuration, formatNumber } from "@/lib/format";
import { errorText } from "@/lib/admin";
import { BarChart } from "@/components/bar-chart";
import { Alert, SectionHeader, Skeleton, StatBlock, StatGroup } from "@/components/ui/primitives";
import { Table, Td, Th } from "@/components/ui/table";
import { AdminHeading } from "@/components/admin/admin-shell";

interface Overview {
  totals: {
    users: number; activeUsers24h: number; games: number; activeGames: number; sessions: number; sessionsToday: number;
    multiplayerMatches: number; matchesToday: number; openReports: number; tournamentEntries: number; onlineNow: number; mau: number; avgSessionSec: number;
  };
  retention: { cohort: number; retained: number; rate: number | null };
  signups: { date: string; value: number }[];
  dau: { date: string; value: number }[];
  topGames: { slug: string; title: string; plays: number; players: number }[];
  categories: { name: string; plays: number }[];
}

const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { month: "short", day: "numeric", timeZone: "UTC" });

export default function AdminOverviewPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["admin", "overview"], queryFn: () => api<Overview>("/admin/overview"), refetchInterval: 60_000 });
  if (error) return <Alert>{errorText(error)}</Alert>;
  if (isLoading || !data) return <div className="grid grid-cols-2 gap-6 sm:grid-cols-4" role="status" aria-busy="true"><span className="sr-only">Loading…</span>{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-20" />)}</div>;
  const t = data.totals;
  const topCat = data.categories[0]?.plays || 1;
  return (
    <div>
      <AdminHeading title="Overview" subtitle="Counted live from the database. Refreshes every minute." />
      <section aria-label="Totals" className="border-y border-line py-6">
        <StatGroup className="gap-y-8">
          <StatBlock label="Players" value={formatNumber(t.users)} hint={`${formatNumber(t.activeUsers24h)} active in the last 24 h`} accent />
          <StatBlock label="Online now" value={formatNumber(t.onlineNow)} hint="Open realtime connections" />
          <StatBlock label="Monthly active" value={formatNumber(t.mau)} hint="Played in the last 30 days" />
          <StatBlock label="7-day retention" value={data.retention.rate === null ? "–" : `${data.retention.rate}%`} hint={`${data.retention.retained} of ${data.retention.cohort} came back`} />
          <StatBlock label="Game sessions" value={formatNumber(t.sessions)} hint={`${formatNumber(t.sessionsToday)} today`} />
          <StatBlock label="Average session" value={t.avgSessionSec ? formatDuration(t.avgSessionSec) : "–"} hint="Completed, last 30 days" />
          <StatBlock label="Multiplayer matches" value={formatNumber(t.multiplayerMatches)} hint={`${formatNumber(t.matchesToday)} started today`} />
          <StatBlock label="Open reports" value={formatNumber(t.openReports)} hint={`${t.activeGames} of ${t.games} games live`} />
        </StatGroup>
      </section>
      <div className="grid gap-10 border-b border-line py-8 xl:grid-cols-2">
        <section aria-labelledby="ov-signups" className="min-w-0">
          <SectionHeader id="ov-signups" title="Sign-ups per day" subtitle="Last 30 days, UTC." />
          <BarChart title="New sign-ups per day, last 30 days" labelEvery={5} bars={data.signups.map((d) => ({ key: d.date, label: day(d.date), value: d.value }))} unit=" sign-ups" />
        </section>
        <section aria-labelledby="ov-dau" className="min-w-0">
          <SectionHeader id="ov-dau" title="Daily active players" subtitle="Last 30 days, UTC." />
          <BarChart title="Daily active players, last 30 days" labelEvery={5} bars={data.dau.map((d) => ({ key: d.date, label: day(d.date), value: d.value }))} unit=" players" />
        </section>
      </div>
      <div className="grid gap-10 pt-8 xl:grid-cols-[3fr_2fr]">
        <section aria-labelledby="ov-top" className="min-w-0">
          <SectionHeader id="ov-top" title="Most played" subtitle="Last 30 days." />
          {data.topGames.length === 0 ? <p className="border-y border-line py-5 text-sm text-muted">No sessions yet.</p> : (
            <Table caption="Most played games, last 30 days">
              <thead><tr><Th>Game</Th><Th numeric>Plays</Th><Th numeric title="Guests aren't counted">Signed-in players</Th></tr></thead>
              <tbody>
                {data.topGames.map((g) => (
                  <tr key={g.slug}>
                    <Td><Link className="font-medium hover:text-accent" href={`/games/${g.slug}`}>{g.title}</Link></Td>
                    <Td numeric>{formatNumber(g.plays)}</Td>
                    <Td numeric>{formatNumber(g.players)}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          )}
        </section>
        <section aria-labelledby="ov-cat" className="min-w-0">
          <SectionHeader id="ov-cat" title="Plays by category" subtitle="Primary category, last 30 days." />
          {data.categories.length === 0 ? <p className="border-y border-line py-5 text-sm text-muted">No sessions yet.</p> : (
            <ul className="space-y-3">
              {data.categories.map((c) => (
                <li key={c.name} className="text-sm">
                  <div className="mb-1 flex justify-between gap-3"><span>{c.name}</span><span className="tabular-nums text-muted">{formatNumber(c.plays)}</span></div>
                  <div className="h-1.5 rounded-full bg-white/[0.08]" aria-hidden><div className="h-1.5 rounded-full bg-accent" style={{ width: `${(c.plays / topCat) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
