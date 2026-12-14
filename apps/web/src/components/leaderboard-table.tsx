"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { cn, formatNumber } from "@/lib/format";
import type { Leaderboard, LeaderboardEntry } from "@/lib/types";
import { Avatar, EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { Table, Td, Th } from "@/components/ui/table";
import { useViewer } from "@/components/games/use-viewer";

const PERIODS = [
  { value: "all", label: "All time" },
  { value: "monthly", label: "This month" },
  { value: "weekly", label: "This week" },
  { value: "daily", label: "Today" },
];

/** Reusable leaderboard. `source` is "global" | "friends" | a game slug. */
export function LeaderboardTable({ source, compact, initialPeriod = "all" }: { source: string; compact?: boolean; initialPeriod?: string }) {
  const { me } = useViewer();
  const [period, setPeriod] = useState(initialPeriod);
  const [page, setPage] = useState(1);
  const friends = source === "friends";
  const path = friends ? "/leaderboards/friends" : source === "global" ? `/leaderboards/global?period=${period}&page=${page}` : `/leaderboards/games/${source}?period=${period}&page=${page}`;
  const { data, isLoading, isError, refetch } = useQuery({ queryKey: ["lb", path], queryFn: () => api<Leaderboard>(path), enabled: !friends || !!me });
  const metric = data?.metric === "score" ? "Score" : "XP";
  const rows = data ? (compact ? data.items.slice(0, 10) : data.items) : [];
  const showTop = !compact && data?.page === 1 && rows.length >= 3;

  return (
    <div className="min-w-0">
      {!friends && <Tabs items={PERIODS} value={period} onChange={(v) => { setPeriod(v); setPage(1); }} label="Time period" className="mb-4" />}
      {isLoading || (friends && !me) ? (
        <div className="space-y-px" aria-hidden>{Array.from({ length: compact ? 5 : 8 }, (_, i) => <div key={i} className="skeleton h-12 rounded-none first:rounded-t-md last:rounded-b-md" />)}</div>
      ) : isError ? (
        <EmptyState mascot="oops" compact title="We can't load this leaderboard" description="The server didn't answer. Try again in a moment." action={<Button variant="secondary" size="sm" onClick={() => void refetch()}>Try again</Button>} />
      ) : !rows.length ? (
        <EmptyState mascot="cheer" compact title="Nobody on the board yet"
          description={friends ? "Add some friends and their XP shows up here next to yours." : period === "all" ? "No one has a recorded result here yet." : "No recorded results in this period yet."} />
      ) : (
        <>
          {showTop && <TopThree top={rows.slice(0, 3)} metric={metric} meId={me?.id} />}
          <Table caption={`${friends ? "Friends" : source === "global" ? "Global XP" : "Game"} leaderboard`}>
            <thead>
              <tr>
                <Th className="w-14">#</Th>
                <Th>Player</Th>
                <Th numeric>{metric}</Th>
                {!compact && <Th numeric className="hidden sm:table-cell">Level</Th>}
                {!compact && <Th numeric className="hidden md:table-cell">Wins</Th>}
                {!compact && <Th numeric className="hidden md:table-cell">Badges</Th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((e) => {
                const mine = me?.id === e.userId;
                return (
                  <tr key={e.userId} className={cn(mine && "bg-accent-soft")}>
                    <Td className={cn("font-display text-lg font-semibold tabular-nums", e.rank === 1 ? "text-accent" : "text-subtle")}>{e.rank}</Td>
                    <Td className="max-w-0 w-full">
                      <Link href={`/u/${e.username}`} className="flex min-w-0 items-center gap-3 hover:text-accent pointer-coarse:min-h-11">
                        <Avatar src={e.avatarUrl} name={e.username} size={28} />
                        <span className="truncate font-medium">{e.displayName}</span>
                        {mine && <span className="shrink-0 text-xs text-muted">you</span>}
                      </Link>
                    </Td>
                    <Td numeric className="font-semibold">{formatNumber(e.value)}</Td>
                    {!compact && <Td numeric className="hidden text-muted sm:table-cell">{e.level}</Td>}
                    {!compact && <Td numeric className="hidden text-muted md:table-cell">{e.wins}</Td>}
                    {!compact && <Td numeric className="hidden text-muted md:table-cell">{e.achievements}</Td>}
                  </tr>
                );
              })}
            </tbody>
          </Table>
          {!compact && data && data.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-center gap-3 text-sm">
              <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <span className="tabular-nums text-muted">Page {data.page} of {data.totalPages}</span>
              <Button size="sm" variant="secondary" disabled={page >= data.totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

/** The first three places, set large above page 1 of a full board (same rows as the table). */
function TopThree({ top, metric, meId }: { top: LeaderboardEntry[]; metric: string; meId?: string }) {
  return (
    <ol className="mb-5 grid grid-cols-3 gap-3 sm:gap-6" aria-label="Top three">
      {top.map((e) => (
        <li key={e.userId} className="min-w-0 border-t-2 pt-3" style={{ borderColor: e.rank === 1 ? "var(--color-accent)" : "var(--color-line-strong)" }}>
          <Link href={`/u/${e.username}`} className="group block min-w-0">
            <span className={cn("block font-display text-4xl font-bold leading-none tabular-nums sm:text-5xl", e.rank === 1 ? "text-accent" : "text-fg")}>{e.rank}</span>
            <span className="mt-3 flex min-w-0 items-center gap-2">
              <Avatar src={e.avatarUrl} name={e.username} size={32} className="max-sm:hidden" />
              <span className="min-w-0">
                <span className="block truncate text-sm font-semibold group-hover:text-accent">{e.displayName}{meId === e.userId && <span className="ml-1 font-normal text-muted">(you)</span>}</span>
                <span className="block truncate text-xs tabular-nums text-muted">{formatNumber(e.value)} {metric}</span>
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ol>
  );
}
