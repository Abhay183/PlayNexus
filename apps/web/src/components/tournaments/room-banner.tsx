"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Trophy } from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { FORMAT_LABEL, type TournamentFormat } from "@/lib/tournaments";

interface Info { tournament: { slug: string; title: string; format: TournamentFormat; status: string; label: string } | null }

/** Shown above a multiplayer room when it hosts a tournament match (only to its two players). */
export function TournamentRoomBanner({ code }: { code: string }) {
  const { data: me } = useMe();
  const { data } = useQuery({
    queryKey: ["tournament-room", code],
    queryFn: () => api<Info>(`/tournaments/room/${code}`),
    enabled: !!me,
    refetchInterval: (q) => (q.state.data?.tournament && q.state.data.tournament.status !== "COMPLETED" ? 15_000 : false),
  });
  const t = data?.tournament;
  if (!t) return null;
  const decided = t.status === "COMPLETED";
  return (
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded-xl border border-warning/30 bg-gradient-to-r from-warning/10 to-card px-4 py-3 text-sm" role="note">
      <Trophy size={18} className="shrink-0 text-warning" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold">Tournament match · {t.label}</span> <span className="text-muted">in {t.title} ({FORMAT_LABEL[t.format]}).</span>{" "}
        <span className="text-muted">
          {decided ? "The result is in and has been recorded." : t.format === "SINGLE_ELIMINATION" ? "The server records the result; a draw must be replayed – use Rematch." : "The server records the result; a draw is worth 1 point each."}
        </span>
      </p>
      <Link href={`/tournaments/${t.slug}`} className="shrink-0 font-semibold text-violet-soft hover:text-fg">Tournament page →</Link>
    </div>
  );
}
