import { cn } from "@/lib/format";
import type { StandingRow, TournamentMatch } from "@/lib/tournaments";
import { Avatar, Card } from "@/components/ui/primitives";
import { MatchCard } from "./bracket";

export function StandingsTable({ rows, viewerId, done }: { rows: StandingRow[]; viewerId?: string; done: boolean }) {
  return (
    <Card className="overflow-x-auto">
      <table className="w-full min-w-[520px] text-sm">
        <caption className="sr-only">Round-robin standings</caption>
        <thead>
          <tr className="border-b border-line text-left text-xs uppercase tracking-wider text-muted">
            <th scope="col" className="w-12 p-3 font-medium">#</th>
            <th scope="col" className="p-3 font-medium">Player</th>
            <th scope="col" className="p-3 text-right font-medium" title="Played">P</th>
            <th scope="col" className="p-3 text-right font-medium" title="Wins">W</th>
            <th scope="col" className="p-3 text-right font-medium" title="Draws">D</th>
            <th scope="col" className="p-3 text-right font-medium" title="Losses">L</th>
            <th scope="col" className="p-3 text-right font-medium">Pts</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.user?.id ?? r.rank} className={cn("border-b border-line/60 last:border-0", r.user?.id === viewerId && "bg-cyan/5")}>
              <td className={cn("p-3 font-display font-bold tabular-nums", done && r.rank === 1 ? "text-warning" : "text-muted")}>{r.rank}</td>
              <td className="p-3">
                <span className="flex items-center gap-2.5">
                  <Avatar src={r.user?.avatarUrl} name={r.user?.displayName ?? "?"} size={26} />
                  <span className="truncate font-medium">{r.user?.displayName ?? "Unknown player"}</span>
                  {r.user?.id === viewerId && <span className="text-xs font-semibold text-cyan">(you)</span>}
                </span>
              </td>
              <td className="p-3 text-right tabular-nums">{r.played}</td>
              <td className="p-3 text-right tabular-nums">{r.wins}</td>
              <td className="p-3 text-right tabular-nums">{r.draws}</td>
              <td className="p-3 text-right tabular-nums">{r.losses}</td>
              <td className="p-3 text-right font-display font-bold tabular-nums">{r.points}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

/** Round-robin fixtures grouped by round. */
export function Fixtures({ matches, viewerId, slug, canPlay }: { matches: TournamentMatch[]; viewerId?: string; slug: string; canPlay: boolean }) {
  const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  return (
    <div className="space-y-5">
      {rounds.map((r) => (
        <section key={r} aria-label={`Round ${r}`}>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-widest text-muted">Round {r}</h3>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {matches.filter((m) => m.round === r).map((m) => <li key={m.id}><MatchCard m={m} viewerId={viewerId} slug={slug} canPlay={canPlay} /></li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}
