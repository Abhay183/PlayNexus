"use client";
import Image from "next/image";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Search } from "lucide-react";
import { api } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { errorText } from "@/lib/admin";
import { Alert, Badge, Input, Skeleton } from "@/components/ui/primitives";
import { Table, Td, Th } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { AdminHeading } from "@/components/admin/admin-shell";
import { GameEditor, type AdminGame } from "@/components/admin/game-editor";

const STATUS_TONE = { ACTIVE: "success", DRAFT: "warning", INACTIVE: "neutral" } as const;

export default function AdminGamesPage() {
  const games = useQuery({ queryKey: ["admin", "games"], queryFn: () => api<AdminGame[]>("/admin/games") });
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const list = useMemo(() => (games.data ?? []).filter((g) => `${g.title} ${g.slug}`.toLowerCase().includes(q.trim().toLowerCase())), [games.data, q]);
  const current = games.data?.find((g) => g.id === editing) ?? null;

  return (
    <div>
      <AdminHeading title="Games" subtitle="Listings, visibility, categories, thumbnails and anti-cheat limits. Every change goes in the audit log." />
      {games.error && <Alert>{errorText(games.error)}</Alert>}
      {current && <div className="mb-8"><GameEditor key={current.id} game={current} onClose={() => setEditing(null)} /></div>}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div className="relative w-full max-w-sm">
          <label htmlFor="g-filter" className="sr-only">Filter games by title or slug</label>
          <Search size={16} strokeWidth={1.75} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" aria-hidden />
          <Input id="g-filter" type="search" placeholder="Filter by title or slug" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" autoComplete="off" />
        </div>
        {games.data && <p className="text-sm tabular-nums text-muted" aria-live="polite">{list.length} of {games.data.length}</p>}
      </div>
      {games.isLoading ? <Skeleton className="h-96" /> : (
        <Table caption="Games" className="[&_table]:min-w-[760px]">
          <thead><tr>
            <Th>Game</Th><Th>Status</Th><Th>Primary category</Th>
            <Th numeric>Plays</Th><Th numeric>Rating</Th><Th numeric title="Score submissions the server rejected">Rejected runs</Th><Th className="relative"><span className="sr-only">Actions</span></Th>
          </tr></thead>
          <tbody>
            {list.map((g) => (
              <tr key={g.id} className={g.id === editing ? "bg-accent-soft" : undefined}>
                <Td>
                  <div className="flex items-center gap-3">
                    <Image src={g.thumbnailUrl} alt="" width={56} height={35} unoptimized className="h-[35px] w-14 shrink-0 rounded object-cover" />
                    <div className="min-w-0"><p className="font-medium">{g.title} {g.featured && <Badge tone="accent" className="ml-1">Featured</Badge>}</p><p className="text-xs text-muted">{g.slug}</p></div>
                  </div>
                </Td>
                <Td><Badge tone={STATUS_TONE[g.status]}>{g.status.toLowerCase()}</Badge></Td>
                <Td className="text-muted">{g.categories.find((c) => c.primary)?.category.name ?? "–"}</Td>
                <Td numeric>{formatNumber(g.playCount)}</Td>
                <Td numeric>{g.ratingCount ? `${(g.ratingSum / g.ratingCount).toFixed(1)} (${g.ratingCount})` : "–"}</Td>
                <Td numeric>{g.rejectedSessions}</Td>
                <Td className="text-right"><Button size="sm" variant="secondary" aria-label={`Edit ${g.title}`} onClick={() => { setEditing(g.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil size={14} aria-hidden /> Edit</Button></Td>
              </tr>
            ))}
            {list.length === 0 && <tr><Td colSpan={7} className="py-6 text-center text-muted">No games match “{q}”.</Td></tr>}
          </tbody>
        </Table>
      )}
    </div>
  );
}
