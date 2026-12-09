"use client";
import { useQuery } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { api } from "@/lib/api";
import { cn, timeAgo } from "@/lib/format";
import type { Achievement } from "@/lib/types";
import { CategoryIcon } from "@/components/games/category-icon";
import { ProgressBar } from "@/components/ui/primitives";

export default function AchievementsPage() {
  const { data, isLoading } = useQuery({ queryKey: ["achievements"], queryFn: () => api<Achievement[]>("/achievements") });
  const unlocked = data?.filter((a) => a.unlockedAt).length ?? 0;
  return (
    <div>
      <h1 className="font-display text-3xl font-bold">Achievements</h1>
      {data && (
        <div className="mb-6 mt-3 max-w-md">
          <p className="mb-1.5 text-sm text-muted">{unlocked} of {data.length} unlocked</p>
          <ProgressBar value={unlocked / Math.max(1, data.length)} />
        </div>
      )}
      {isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-24 rounded-xl" />)}</div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data?.map((a) => (
            <li key={a.id} className={cn("flex gap-4 rounded-xl border p-4", a.unlockedAt ? "border-warning/30 bg-gradient-to-br from-warning/10 to-card" : "border-line bg-card opacity-75")}>
              <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-xl", a.unlockedAt ? "bg-warning/20 text-warning" : "bg-white/5 text-muted")}>
                {a.unlockedAt ? <CategoryIcon name={a.icon} /> : <Lock size={20} />}
              </span>
              <div className="min-w-0">
                <p className="font-semibold">{a.name}</p>
                <p className="text-sm text-muted">{a.description}</p>
                <p className="mt-1.5 text-xs text-muted">
                  +{a.xpReward} XP · {a.unlockedAt ? <span className="text-warning">Unlocked {timeAgo(a.unlockedAt)}</span> : "Locked"} · {a.holders} {a.holders === 1 ? "player has" : "players have"} it
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
