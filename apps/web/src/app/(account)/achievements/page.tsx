"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { cn, formatNumber, timeAgo } from "@/lib/format";
import type { Achievement } from "@/lib/types";
import { Alert, ProgressBar, SectionHeader, Skeleton } from "@/components/ui/primitives";
import { errorMessage } from "@/components/auth-forms";

function List({ items }: { items: Achievement[] }) {
  return (
    <ul className="grid border-t border-line md:grid-cols-2 md:gap-x-10">
      {items.map((a) => (
        <li key={a.id} className="flex items-start justify-between gap-4 border-b border-line py-4">
          <div className="min-w-0">
            <p className={cn("font-semibold", !a.unlockedAt && "text-muted")}>{a.name}</p>
            <p className="text-sm text-muted">{a.description}</p>
            <p className="mt-1 text-xs tabular-nums text-subtle">
              +{a.xpReward} XP · {formatNumber(a.holders)} {a.holders === 1 ? "player has" : "players have"} it
            </p>
          </div>
          <span className={cn("shrink-0 text-right text-xs", a.unlockedAt ? "font-medium text-accent" : "text-subtle")}>
            {a.unlockedAt ? timeAgo(a.unlockedAt) : "Locked"}
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function AchievementsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["achievements"], queryFn: () => api<Achievement[]>("/achievements") });
  const unlocked = data?.filter((a) => a.unlockedAt) ?? [];
  const locked = data?.filter((a) => !a.unlockedAt) ?? [];
  return (
    <div>
      <header className="mb-8 flex flex-wrap items-end justify-between gap-6">
        <div>
          <h1 className="font-display text-[2.25rem] font-semibold leading-none">Achievements</h1>
          <p className="mt-2 text-sm text-muted">Each one adds XP the first time you unlock it.</p>
        </div>
        {data && (
          <div className="w-full max-w-xs">
            <p className="mb-2 text-sm tabular-nums"><span className="font-display text-2xl font-semibold text-accent">{unlocked.length}</span> <span className="text-muted">of {data.length} unlocked</span></p>
            <ProgressBar value={unlocked.length / Math.max(1, data.length)} label="Achievements unlocked" />
          </div>
        )}
      </header>
      {error ? <Alert>{errorMessage(error)}</Alert> : isLoading ? (
        <div className="grid gap-4 md:grid-cols-2" role="status" aria-busy="true"><span className="sr-only">Loading…</span>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : (
        <div className="space-y-10">
          {unlocked.length > 0 && <section aria-labelledby="ach-done"><SectionHeader id="ach-done" title="Unlocked" count={unlocked.length} /><List items={unlocked} /></section>}
          {locked.length > 0 && <section aria-labelledby="ach-left"><SectionHeader id="ach-left" title="Still to get" count={locked.length} /><List items={locked} /></section>}
        </div>
      )}
    </div>
  );
}
