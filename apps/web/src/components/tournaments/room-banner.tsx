"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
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
    <div className="mb-4 flex flex-wrap items-center gap-3 rounded border border-line border-l-[3px] border-l-accent bg-bg-2 px-4 py-3 text-sm" role="note">
      <p className="min-w-0 flex-1">
        <span className="font-semibold">Tournament match · {t.label}</span> <span className="text-muted">in {t.title} ({FORMAT_LABEL[t.format]}).</span>{" "}
        <span className="text-muted">
          {decided ? "The result is in and has been recorded." : t.format === "SINGLE_ELIMINATION" ? "The server records the result. A draw doesn't count here, so use Rematch." : "The server records the result. A draw is worth a point each."}
        </span>
      </p>
      <Link href={`/tournaments/${t.slug}`} className="shrink-0 font-medium text-fg underline underline-offset-4 hover:text-accent pointer-coarse:py-2">Back to the tournament</Link>
    </div>
  );
}
