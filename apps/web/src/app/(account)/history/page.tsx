"use client";
import Link from "next/link";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { difficultyLabel, formatDuration, formatNumber, timeAgo } from "@/lib/format";
import type { Difficulty, Paginated } from "@/lib/types";
import { Alert, Badge, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Table, Td, Th } from "@/components/ui/table";
import { LinkButton } from "@/components/ui/button";
import { PageButtons } from "@/components/admin/admin-shell";
import { errorMessage } from "@/components/auth-forms";

interface Row { id: string; startedAt: string; durationSec: number | null; score: number | null; won: boolean | null; status: "COMPLETED" | "REJECTED"; difficulty: Difficulty; game: { slug: string; title: string; thumbnailUrl: string | null } }

export default function HistoryPage() {
  const [page, setPage] = useState(1);
  const { data, isLoading, error, isFetching } = useQuery({ queryKey: ["history", page], queryFn: () => api<Paginated<Row>>(`/me/history?page=${page}`), placeholderData: keepPreviousData });
  return (
    <div>
      <header className="mb-8">
        <h1 className="font-display text-[2.25rem] font-semibold leading-none">History</h1>
        <p className="mt-2 text-sm text-muted">Every game you&apos;ve finished while logged in, newest first.</p>
      </header>
      {error ? <Alert>{errorMessage(error)}</Alert> : isLoading ? (
        <div className="space-y-2" role="status" aria-busy="true"><span className="sr-only">Loading…</span>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-12" />)}</div>
      ) : !data?.items.length ? (
        <EmptyState mascot="play" title="No games yet" description="Finish a game while logged in and it shows up here, with the score and how long it took." action={<LinkButton href="/games" variant="secondary">Browse games</LinkButton>} />
      ) : (
        <>
          <Table caption="Your finished games" className="[&_table]:min-w-[640px]">
            <thead><tr><Th>Game</Th><Th>When</Th><Th>Length</Th><Th>Difficulty</Th><Th>Result</Th><Th numeric>Score</Th></tr></thead>
            <tbody>
              {data.items.map((r) => (
                <tr key={r.id}>
                  <Td>
                    <Link href={`/games/${r.game.slug}`} className="flex items-center gap-3 font-medium hover:text-accent">
                      {r.game.thumbnailUrl
                        // eslint-disable-next-line @next/next/no-img-element
                        ? <img src={r.game.thumbnailUrl} alt="" className="h-8 w-12 shrink-0 rounded object-cover" />
                        : <span className="h-8 w-12 shrink-0 rounded bg-card" aria-hidden />}
                      {r.game.title}
                    </Link>
                  </Td>
                  <Td className="whitespace-nowrap text-muted">{timeAgo(r.startedAt)}</Td>
                  <Td className="tabular-nums text-muted">{r.durationSec != null ? formatDuration(r.durationSec) : "–"}</Td>
                  <Td className="text-muted">{difficultyLabel[r.difficulty]}</Td>
                  <Td>
                    {r.status === "REJECTED" ? <Badge tone="warning">Not counted</Badge> : r.won === true ? <Badge tone="success">Won</Badge> : r.won === false ? <Badge tone="danger">Lost</Badge> : <Badge>Finished</Badge>}
                  </Td>
                  <Td numeric className="font-display text-lg font-semibold">{r.score != null ? formatNumber(r.score) : "–"}</Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <p className="mt-3 text-xs text-muted">“Not counted” means the server didn&apos;t accept the score – usually a run that was too short or a score too high for the time played.</p>
          <PageButtons page={data.page} totalPages={data.totalPages} onPage={setPage} busy={isFetching} />
        </>
      )}
    </div>
  );
}
