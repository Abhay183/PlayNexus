"use client";
import Image from "next/image";
import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pencil, Search } from "lucide-react";
import { api } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { errorText } from "@/lib/admin";
import { Alert, Badge, Card, Input, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { AdminHeading } from "@/components/admin/admin-shell";
import { GameEditor, type AdminGame } from "@/components/admin/game-editor";

const STATUS_TONE = { ACTIVE: "success", DRAFT: "warning", INACTIVE: "default" } as const;

export default function AdminGamesPage() {
  const games = useQuery({ queryKey: ["admin", "games"], queryFn: () => api<AdminGame[]>("/admin/games") });
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const list = useMemo(() => (games.data ?? []).filter((g) => `${g.title} ${g.slug}`.toLowerCase().includes(q.trim().toLowerCase())), [games.data, q]);
  const current = games.data?.find((g) => g.id === editing) ?? null;

  return (
    <div>
      <AdminHeading title="Games" subtitle="Edit listings, visibility, categories, thumbnails and anti-cheat limits. Every change is audited." />
      {games.error && <Alert>{errorText(games.error)}</Alert>}
      {current && <div className="mb-6"><GameEditor key={current.id} game={current} onClose={() => setEditing(null)} /></div>}
      <div className="relative mb-4 max-w-sm">
        <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
        <Input aria-label="Filter games" placeholder="Filter by title or slug" value={q} onChange={(e) => setQ(e.target.value)} className="pl-9" />
      </div>
      {games.isLoading ? <Skeleton className="h-96" /> : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-muted">
              <th className="p-3 font-medium">Game</th><th className="p-3 font-medium">Status</th><th className="p-3 font-medium">Primary category</th>
              <th className="p-3 text-right font-medium">Plays</th><th className="p-3 text-right font-medium">Rating</th><th className="p-3 text-right font-medium" title="Score submissions the server rejected">Rejected runs</th><th className="p-3" />
            </tr></thead>
            <tbody>
              {list.map((g) => (
                <tr key={g.id} className="border-b border-line/60 last:border-0">
                  <td className="p-3">
                    <div className="flex items-center gap-3">
                      <Image src={g.thumbnailUrl} alt="" width={56} height={32} unoptimized className="h-8 w-14 rounded object-cover" />
                      <div><p className="font-medium">{g.title} {g.featured && <Badge tone="violet" className="ml-1">Featured</Badge>}</p><p className="text-xs text-muted">{g.slug}</p></div>
                    </div>
                  </td>
                  <td className="p-3"><Badge tone={STATUS_TONE[g.status]}>{g.status.toLowerCase()}</Badge></td>
                  <td className="p-3 text-muted">{g.categories.find((c) => c.primary)?.category.name ?? "—"}</td>
                  <td className="p-3 text-right tabular-nums">{formatNumber(g.playCount)}</td>
                  <td className="p-3 text-right tabular-nums">{g.ratingCount ? `${(g.ratingSum / g.ratingCount).toFixed(1)} (${g.ratingCount})` : "—"}</td>
                  <td className="p-3 text-right tabular-nums">{g.rejectedSessions}</td>
                  <td className="p-3 text-right"><Button size="sm" variant="secondary" onClick={() => { setEditing(g.id); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil size={14} /> Edit</Button></td>
                </tr>
              ))}
              {list.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-muted">No games match “{q}”.</td></tr>}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
