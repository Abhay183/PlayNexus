import Link from "next/link";
import { Crown, Play } from "lucide-react";
import { cn } from "@/lib/format";
import type { TournamentMatch, TUser } from "@/lib/tournaments";
import { Avatar } from "@/components/ui/primitives";
import { buttonClass } from "@/components/ui/button";

const SLOT_H = 112; // px of vertical space per first-round match

function PlayerRow({ user, state, bye, you }: { user: TUser | null; state: "won" | "lost" | "none"; bye?: boolean; you?: boolean }) {
  return (
    <div className={cn("flex h-9 items-center gap-2 px-2.5 text-sm", state === "won" && "text-fg", state === "lost" && "text-muted line-through decoration-muted/40")}>
      {user ? <Avatar src={user.avatarUrl} name={user.displayName} size={22} /> : <span className="h-[22px] w-[22px] shrink-0 rounded-full border border-dashed border-line" aria-hidden />}
      <span className={cn("min-w-0 flex-1 truncate", !user && "italic text-muted/70")}>
        {user ? user.displayName : bye ? "Bye" : "TBD"}
        {you && <span className="ml-1 text-xs font-semibold not-italic text-cyan">(you)</span>}
      </span>
      {state === "won" && <Crown size={14} className="shrink-0 text-warning" aria-label="Winner" />}
    </div>
  );
}

export function MatchCard({ m, viewerId, slug, canPlay }: { m: TournamentMatch; viewerId?: string; slug: string; canPlay: boolean }) {
  const mine = !!viewerId && (m.playerA?.id === viewerId || m.playerB?.id === viewerId);
  const st = (u: TUser | null) => (!u || !m.winnerId ? "none" : u.id === m.winnerId ? "won" : "lost") as "won" | "lost" | "none";
  const statusText = m.status === "BYE" ? "Bye" : m.status === "COMPLETED" ? "Played" : m.status === "READY" ? (m.roomOpen ? "Room open" : "Ready") : "Waiting";
  return (
    <div className={cn("w-full overflow-hidden rounded-xl border bg-card", mine ? "border-cyan/50 shadow-[0_0_0_1px_rgb(0_212_255/0.25)]" : "border-line", m.status === "BYE" && "opacity-70")}>
      <div className="flex items-center justify-between border-b border-line/70 px-2.5 py-1 text-[11px] uppercase tracking-wider text-muted">
        <span>Match {m.position + 1}</span>
        <span className={cn(m.status === "READY" && "text-success", m.status === "COMPLETED" && "text-violet-soft")}>{statusText}</span>
      </div>
      <PlayerRow user={m.playerA} state={st(m.playerA)} bye={m.status === "BYE"} you={!!viewerId && m.playerA?.id === viewerId} />
      <div className="h-px bg-line/70" />
      <PlayerRow user={m.playerB} state={st(m.playerB)} bye={m.status === "BYE"} you={!!viewerId && m.playerB?.id === viewerId} />
      {mine && canPlay && m.status === "READY" && (
        <div className="border-t border-line/70 p-1.5">
          <Link href={`/tournaments/${slug}/play/${m.id}`} className={buttonClass("primary", "sm", "w-full")}><Play size={14} /> Play your match</Link>
        </div>
      )}
    </div>
  );
}

/**
 * Single-elimination bracket: one column per round, connector lines between rounds.
 * Wider than a phone screen by design – the wrapper scrolls horizontally.
 */
export function Bracket({ matches, rounds, viewerId, slug, canPlay, champion }: { matches: TournamentMatch[]; rounds: number; viewerId?: string; slug: string; canPlay: boolean; champion: TUser | null }) {
  const firstRound = matches.filter((m) => m.round === 1).length;
  const height = Math.max(1, firstRound) * SLOT_H;
  const cols = Array.from({ length: rounds }, (_, i) => matches.filter((m) => m.round === i + 1).sort((a, b) => a.position - b.position));
  return (
    <div className="scrollbar-thin -mx-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:px-0" role="region" aria-label="Tournament bracket" tabIndex={0}>
      <div className="flex min-w-max gap-6">
        {cols.map((col, ri) => (
          <div key={ri} className="w-[220px] shrink-0">
            <p className="mb-3 text-center text-xs font-semibold uppercase tracking-widest text-muted">{col[0]?.label ?? `Round ${ri + 1}`}</p>
            <ol className="flex flex-col" style={{ height }}>
              {col.map((m) => (
                <li key={m.id} className="relative flex flex-1 items-center">
                  {ri > 0 && <span className="absolute -left-3 top-1/2 w-3 border-t border-white/20" aria-hidden />}
                  {ri === rounds - 1 && <span className="absolute -right-3 top-1/2 w-3 border-t border-white/20" aria-hidden />}
                  {ri < rounds - 1 && (
                    <span
                      aria-hidden
                      className={cn("absolute -right-3 w-3 border-white/20", m.position % 2 === 0 ? "top-1/2 h-1/2 border-r border-t" : "bottom-1/2 h-1/2 border-b border-r")}
                    />
                  )}
                  <MatchCard m={m} viewerId={viewerId} slug={slug} canPlay={canPlay} />
                </li>
              ))}
            </ol>
          </div>
        ))}
        <div className="flex w-[180px] shrink-0 flex-col">
          <p className="mb-3 text-center text-xs font-semibold uppercase tracking-widest text-muted">Champion</p>
          <div className="flex flex-1 items-center">
            <div className={cn("relative w-full rounded-xl border p-4 text-center", champion ? "border-warning/40 bg-gradient-to-b from-warning/15 to-card" : "border-dashed border-line bg-card/50")}>
              <span className="absolute -left-[13px] top-1/2 w-3 border-t border-white/20" aria-hidden />

              <Crown size={22} className={cn("mx-auto mb-1.5", champion ? "text-warning" : "text-muted/50")} />
              {champion ? <><Avatar src={champion.avatarUrl} name={champion.displayName} size={36} className="mx-auto mb-1.5" /><p className="truncate font-display font-bold">{champion.displayName}</p></> : <p className="text-sm text-muted">To be decided</p>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
