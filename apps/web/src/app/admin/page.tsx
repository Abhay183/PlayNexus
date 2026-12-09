"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { formatDuration, formatNumber } from "@/lib/format";
import { errorText } from "@/lib/admin";
import { BarChart } from "@/components/bar-chart";
import { Alert, Card, Skeleton } from "@/components/ui/primitives";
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

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-muted">{hint}</p>}
    </Card>
  );
}

export default function AdminOverviewPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["admin", "overview"], queryFn: () => api<Overview>("/admin/overview"), refetchInterval: 60_000 });
  if (error) return <Alert>{errorText(error)}</Alert>;
  if (isLoading || !data) return <div className="grid gap-4 sm:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>;
  const t = data.totals;
  return (
    <div className="space-y-6">
      <AdminHeading title="Overview" subtitle="Live platform numbers, computed from the database. Refreshes every minute." />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Players" value={formatNumber(t.users)} hint={`${formatNumber(t.activeUsers24h)} active in 24h`} />
        <Tile label="Online now" value={formatNumber(t.onlineNow)} hint="Connected sockets" />
        <Tile label="Monthly active" value={formatNumber(t.mau)} hint="Played in last 30 days" />
        <Tile label="7-day retention" value={data.retention.rate === null ? "—" : `${data.retention.rate}%`} hint={`${data.retention.retained} of ${data.retention.cohort} returning`} />
        <Tile label="Game sessions" value={formatNumber(t.sessions)} hint={`${formatNumber(t.sessionsToday)} today`} />
        <Tile label="Avg. session" value={t.avgSessionSec ? formatDuration(t.avgSessionSec) : "—"} hint="Completed, last 30 days" />
        <Tile label="Multiplayer matches" value={formatNumber(t.multiplayerMatches)} hint={`${formatNumber(t.matchesToday)} started today`} />
        <Tile label="Open reports" value={formatNumber(t.openReports)} hint={`${t.activeGames}/${t.games} games active`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card className="p-4">
          <h2 className="mb-3 font-display font-semibold">New signups per day</h2>
          <BarChart title="New signups per day, last 30 days" labelEvery={5} bars={data.signups.map((d) => ({ key: d.date, label: day(d.date), value: d.value }))} unit=" signups" />
        </Card>
        <Card className="p-4">
          <h2 className="mb-3 font-display font-semibold">Daily active players</h2>
          <BarChart title="Daily active players, last 30 days" labelEvery={5} bars={data.dau.map((d) => ({ key: d.date, label: day(d.date), value: d.value }))} unit=" players" />
        </Card>
      </div>
      <div className="grid gap-4 xl:grid-cols-[3fr_2fr]">
        <Card className="overflow-x-auto p-4">
          <h2 className="mb-3 font-display font-semibold">Most played games · 30 days</h2>
          {data.topGames.length === 0 ? <p className="text-sm text-muted">No sessions yet.</p> : (
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-muted"><th className="py-2 font-medium">Game</th><th className="py-2 text-right font-medium">Plays</th><th className="py-2 text-right font-medium" title="Guests aren't counted">Signed-in players</th></tr></thead>
              <tbody>
                {data.topGames.map((g) => (
                  <tr key={g.slug} className="border-t border-line">
                    <td className="py-2"><Link className="hover:text-violet-soft" href={`/games/${g.slug}`}>{g.title}</Link></td>
                    <td className="py-2 text-right tabular-nums">{formatNumber(g.plays)}</td>
                    <td className="py-2 text-right tabular-nums">{formatNumber(g.players)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
        <Card className="p-4">
          <h2 className="mb-3 font-display font-semibold">Plays by primary category · 30 days</h2>
          {data.categories.length === 0 ? <p className="text-sm text-muted">No sessions yet.</p> : (
            <ul className="space-y-2.5">
              {data.categories.map((c) => (
                <li key={c.name} className="text-sm">
                  <div className="mb-1 flex justify-between"><span>{c.name}</span><span className="tabular-nums text-muted">{formatNumber(c.plays)}</span></div>
                  <div className="h-2 rounded-full bg-white/5"><div className="h-2 rounded-full bg-violet" style={{ width: `${(c.plays / data.categories[0].plays) * 100}%` }} /></div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
