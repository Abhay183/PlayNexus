"use client";
import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { difficultyLabel, formatDuration, formatNumber, timeAgo } from "@/lib/format";
import type { Difficulty, Paginated } from "@/lib/types";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { Button, LinkButton } from "@/components/ui/button";

interface Row { id: string; startedAt: string; durationSec: number | null; score: number | null; won: boolean | null; status: "COMPLETED" | "REJECTED"; difficulty: Difficulty; game: { slug: string; title: string; thumbnailUrl: string | null } }

export default function HistoryPage() {
  const [page, setPage] = useState(1);
  const { data, isLoading } = useQuery({ queryKey: ["history", page], queryFn: () => api<Paginated<Row>>(`/me/history?page=${page}`) });
  return (
    <div>
      <h1 className="mb-6 font-display text-3xl font-bold">Gaming history</h1>
      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-14 rounded-xl" />)}</div>
      ) : !data?.items.length ? (
        <EmptyState mascot="play" title="No games played yet" description="Every finished game you play while logged in shows up here." action={<LinkButton href="/games">Play something</LinkButton>} />
      ) : (
        <>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[600px] text-sm">
              <thead className="bg-bg-2 text-left text-xs uppercase tracking-wider text-muted">
                <tr><th className="px-4 py-3">Game</th><th className="px-4 py-3">When</th><th className="px-4 py-3">Duration</th><th className="px-4 py-3">Difficulty</th><th className="px-4 py-3">Result</th><th className="px-4 py-3 text-right">Score</th></tr>
              </thead>
              <tbody className="divide-y divide-line bg-card">
                {data.items.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-2.5"><Link href={`/games/${r.game.slug}`} className="flex items-center gap-3 font-medium hover:text-violet-soft">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={r.game.thumbnailUrl ?? ""} alt="" className="h-8 w-14 rounded object-cover" />{r.game.title}</Link></td>
                    <td className="px-4 py-2.5 text-muted">{timeAgo(r.startedAt)}</td>
                    <td className="px-4 py-2.5 text-muted">{r.durationSec != null ? formatDuration(r.durationSec) : "—"}</td>
                    <td className="px-4 py-2.5 text-muted">{difficultyLabel[r.difficulty]}</td>
                    <td className="px-4 py-2.5">
                      {r.status === "REJECTED" ? <Badge tone="warning">Not recorded</Badge> : r.won === true ? <Badge tone="success">Won</Badge> : r.won === false ? <Badge tone="danger">Lost</Badge> : <Badge>Finished</Badge>}
                    </td>
                    <td className="px-4 py-2.5 text-right font-gaming text-base font-bold">{r.score != null ? formatNumber(r.score) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {data.totalPages > 1 && (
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
