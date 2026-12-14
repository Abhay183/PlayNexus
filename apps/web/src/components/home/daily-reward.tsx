"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { cn } from "@/lib/format";
import { Button } from "@/components/ui/button";

/** Daily login reward (signed-in only). Renders nothing for guests or while loading. */
export function DailyRewardCard({ className }: { className?: string }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["daily-reward"],
    queryFn: () => api<{ claimedToday: boolean; streak: number; reward: number }>("/me/daily-reward"),
    enabled: !!me,
  });
  const claim = useMutation({
    mutationFn: () => api<{ granted: number; streak: number }>("/me/daily-reward", { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["daily-reward"] });
      void qc.invalidateQueries({ queryKey: ["me"] });
      void qc.invalidateQueries({ queryKey: ["notifications"] });
    },
  });
  if (!me || !data) return null;
  return (
    <div className={cn("flex items-center gap-4 rounded-md border border-line bg-card px-4 py-3", !data.claimedToday && "border-l-[3px] border-l-accent", className)}>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{data.claimedToday ? "Today's reward is claimed" : `Today's reward: ${data.reward} XP`}</p>
        <p className="text-sm text-muted">
          {data.claimedToday
            ? data.streak > 1 ? `${data.streak} days in a row. Come back tomorrow to keep it going.` : "Come back tomorrow for the next one."
            : data.streak ? `You're on a ${data.streak}-day streak.` : "Claim it once a day to build a streak."}
        </p>
      </div>
      {!data.claimedToday && <Button size="sm" onClick={() => claim.mutate()} loading={claim.isPending}>Claim</Button>}
    </div>
  );
}
