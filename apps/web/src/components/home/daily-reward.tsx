"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Gift } from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { Button } from "@/components/ui/button";

export function DailyRewardCard() {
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
    <div className="flex items-center gap-4 rounded-xl border border-violet/30 bg-gradient-to-r from-violet/15 to-cyan/5 p-4">
      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-violet/20 text-violet-soft"><Gift size={22} /></div>
      <div className="min-w-0 flex-1">
        <p className="font-display font-semibold">{data.claimedToday ? "Daily reward claimed" : "Your daily reward is ready"}</p>
        <p className="text-sm text-muted">
          {data.claimedToday ? `Come back tomorrow to keep your ${data.streak}-day streak.` : `Claim +${data.reward} XP${data.streak ? ` · ${data.streak}-day streak` : ""}`}
        </p>
      </div>
      {!data.claimedToday && <Button size="sm" onClick={() => claim.mutate()} loading={claim.isPending}>Claim</Button>}
    </div>
  );
}
