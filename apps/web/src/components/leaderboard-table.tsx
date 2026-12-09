"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Crown } from "lucide-react";
import { api } from "@/lib/api";
import { cn, formatNumber } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import type { Leaderboard, LeaderboardEntry } from "@/lib/types";
import { Avatar, EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";

const PERIODS = [["all", "All time"], ["monthly", "Monthly"], ["weekly", "Weekly"], ["daily", "Today"]] as const;

/** Reusable leaderboard. `source` is "global" | "friends" | a game slug. */
export function LeaderboardTable({ source, compact, initialPeriod = "all" }: { source: string; compact?: boolean; initialPeriod?: string }) {
  const { data: me } = useMe();
  const [period, setPeriod] = useState(initialPeriod);
  const [page, setPage] = useState(1);
  const friends = source === "friends";
  const path = friends ? "/leaderboards/friends" : source === "global" ? `/leaderboards/global?period=${period}&page=${page}` : `/leaderboards/games/${source}?period=${period}&page=${page}`;
  const { data, isLoading, isError } = useQuery({ queryKey: ["lb", path], queryFn: () => api<Leaderboard>(path), enabled: !friends || !!me });
  const metric = data?.metric === "score" ? "Score" : "XP";

  return (
    <div>
      {!friends && (
        <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Time period">
          {PERIODS.map(([v, label]) => (
            <button key={v} role="tab" aria-selected={period === v} onClick={() => { setPeriod(v); setPage(1); }}
              className={cn("rounded-lg px-3 py-1.5 text-sm font-medium transition-colors", period === v ? "bg-violet/20 text-fg" : "text-muted hover:bg-white/5 hover:text-fg")}>
              {label}
            </button>
          ))}
        </div>
      )}
      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: compact ? 5 : 8 }, (_, i) => <div key={i} className="skeleton h-12 rounded-lg" />)}</div>
      ) : isError ? (
        <EmptyState mascot="oops" title="Couldn't load the leaderboard" />
      ) : !data?.items.length ? (
        <EmptyState mascot="cheer" title="No rankings yet" description={friends ? "Add friends to compare progress." : "Nobody has a recorded score for this period yet. Play now and take #1."} />
      ) : (
        <>
          {!compact && data.page === 1 && data.items.length >= 3 && <Podium top={data.items.slice(0, 3)} metric={metric} meId={me?.id} />}
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="bg-bg-2 text-left text-xs uppercase tracking-wider text-muted">
                <tr>
                  <th className="w-16 px-4 py-3">Rank</th>
                  <th className="px-4 py-3">Player</th>
                  <th className="px-4 py-3 text-right">{metric}</th>
                  {!compact && <th className="hidden px-4 py-3 text-right sm:table-cell">Level</th>}
                  {!compact && <th className="hidden px-4 py-3 text-right md:table-cell">Wins</th>}
                  {!compact && <th className="hidden px-4 py-3 text-right md:table-cell">Badges</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-card">
                {(compact ? data.items.slice(0, 10) : data.items).map((e) => (
                  <tr key={e.userId} className={cn("transition-colors hover:bg-white/[0.03]", me?.id === e.userId && "bg-violet/10")}>
                    <td className="px-4 py-2.5">
                      <span className={cn("font-gaming text-lg font-bold", e.rank === 1 ? "text-warning" : e.rank === 2 ? "text-fg" : e.rank === 3 ? "text-[#d08b5b]" : "text-muted")}>#{e.rank}</span>
                    </td>
                    <td className="px-4 py-2.5">
                      <Link href={`/u/${e.username}`} className="flex items-center gap-3 hover:text-violet-soft">
                        <Avatar src={e.avatarUrl} name={e.username} size={30} />
                        <span className="truncate font-medium">{e.displayName}{me?.id === e.userId && <span className="ml-1.5 text-xs text-muted">(you)</span>}</span>
                      </Link>
                    </td>
                    <td className="px-4 py-2.5 text-right font-gaming text-base font-bold text-violet-soft">{formatNumber(e.value)}</td>
                    {!compact && <td className="hidden px-4 py-2.5 text-right sm:table-cell">{e.level}</td>}
                    {!compact && <td className="hidden px-4 py-2.5 text-right md:table-cell">{e.wins}</td>}
                    {!compact && <td className="hidden px-4 py-2.5 text-right md:table-cell">{e.achievements}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!compact && data.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-center gap-3 text-sm">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <span className="text-muted">Page {data.page} of {data.totalPages}</span>
              <Button size="sm" variant="secondary" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const PODIUM = {
  1: { ring: "#FFB547", h: "h-28", label: "text-warning" },
  2: { ring: "#C9D1E0", h: "h-20", label: "text-fg" },
  3: { ring: "#D08B5B", h: "h-14", label: "text-[#d08b5b]" },
} as const;

/** Top-three podium shown above page 1 of a full leaderboard (same data as the table below it). */
function Podium({ top, metric, meId }: { top: LeaderboardEntry[]; metric: string; meId?: string }) {
  const order = [top[1], top[0], top[2]];
  return (
    <ol className="mb-5 grid grid-cols-3 items-end gap-2 sm:gap-4" aria-label="Top three">
      {order.map((e) => {
        const p = PODIUM[e.rank as 1 | 2 | 3] ?? PODIUM[3];
        return (
          <li key={e.userId} className="flex min-w-0 flex-col items-center animate-rise">
            <Link href={`/u/${e.username}`} className="group flex min-w-0 max-w-full flex-col items-center px-1 text-center">
              <span className="relative mb-2">
                {e.rank === 1 && <Crown size={22} className="absolute -top-6 left-1/2 -translate-x-1/2 text-warning drop-shadow-[0_0_8px_#FFB54788]" fill="currentColor" aria-hidden />}
                <span className="block rounded-full p-[3px] transition-transform group-hover:scale-105" style={{ background: `linear-gradient(135deg, ${p.ring}, ${p.ring}55)` }}>
                  <Avatar src={e.avatarUrl} name={e.username} size={e.rank === 1 ? 64 : 52} />
                </span>
              </span>
              <span className="max-w-full truncate text-sm font-semibold group-hover:text-violet-soft">{e.displayName}{meId === e.userId && <span className="ml-1 text-xs text-muted">(you)</span>}</span>
              <span className="font-gaming text-base font-bold text-violet-soft">{formatNumber(e.value)} <span className="text-xs font-medium text-muted">{metric}</span></span>
            </Link>
            <div className={cn("mt-2 grid w-full place-items-center rounded-t-xl border border-b-0 border-white/10", p.h)}
              style={{ background: `linear-gradient(180deg, ${p.ring}33, ${p.ring}08)` }}>
              <span className={cn("font-gaming text-2xl font-bold sm:text-3xl", p.label)}>{e.rank}</span>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
