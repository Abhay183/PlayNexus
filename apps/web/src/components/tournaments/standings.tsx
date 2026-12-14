import { cn } from "@/lib/format";
import type { StandingRow, TournamentMatch } from "@/lib/tournaments";
import { Avatar } from "@/components/ui/primitives";
import { Table, Td, Th } from "@/components/ui/table";
import { MatchCard } from "./bracket";

export function StandingsTable({ rows, viewerId, done }: { rows: StandingRow[]; viewerId?: string; done: boolean }) {
  return (
    <Table caption="Round-robin standings">
      <thead>
        <tr>
          <Th className="w-12">#</Th>
          <Th>Player</Th>
          <Th numeric title="Played">P</Th>
          <Th numeric title="Wins">W</Th>
          <Th numeric title="Draws">D</Th>
          <Th numeric title="Losses">L</Th>
          <Th numeric>Pts</Th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.user?.id ?? r.rank} className={cn(r.user?.id === viewerId && "bg-accent-soft")}>
            <Td className={cn("font-display text-lg font-semibold tabular-nums", done && r.rank === 1 ? "text-accent" : "text-subtle")}>{r.rank}</Td>
            <Td className="w-full max-w-0">
              <span className="flex min-w-0 items-center gap-2.5">
                <Avatar src={r.user?.avatarUrl} name={r.user?.displayName ?? "?"} size={26} />
                <span className="truncate font-medium">{r.user?.displayName ?? "Unknown player"}</span>
                {r.user?.id === viewerId && <span className="shrink-0 text-xs text-muted">you</span>}
              </span>
            </Td>
            <Td numeric>{r.played}</Td>
            <Td numeric>{r.wins}</Td>
            <Td numeric>{r.draws}</Td>
            <Td numeric>{r.losses}</Td>
            <Td numeric className="font-semibold">{r.points}</Td>
          </tr>
        ))}
      </tbody>
    </Table>
  );
}

/** Round-robin fixtures grouped by round. */
export function Fixtures({ matches, viewerId, slug, canPlay }: { matches: TournamentMatch[]; viewerId?: string; slug: string; canPlay: boolean }) {
  const rounds = [...new Set(matches.map((m) => m.round))].sort((a, b) => a - b);
  return (
    <div className="space-y-5">
      {rounds.map((r) => (
        <section key={r} aria-label={`Round ${r}`}>
          <h3 className="mb-2 text-sm font-semibold text-muted">Round {r}</h3>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {matches.filter((m) => m.round === r).map((m) => <li key={m.id}><MatchCard m={m} viewerId={viewerId} slug={slug} canPlay={canPlay} /></li>)}
          </ul>
        </section>
      ))}
    </div>
  );
}
