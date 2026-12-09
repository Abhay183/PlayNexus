"use client";
import Link from "next/link";
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { errorText, type Paged } from "@/lib/admin";
import { Alert, Badge, Card, Select, Skeleton, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { AdminHeading, PageButtons } from "@/components/admin/admin-shell";

type RStatus = "OPEN" | "REVIEWING" | "RESOLVED" | "DISMISSED";
interface Report {
  id: string; reason: string; details: string | null; status: RStatus; resolution: string | null; createdAt: string; resolvedAt: string | null;
  reporter: { username: string }; targetUser: { id: string; username: string; status: string } | null;
  targetGame: { slug: string; title: string } | null; resolvedBy: { username: string } | null;
}
const TONE = { OPEN: "warning", REVIEWING: "cyan", RESOLVED: "success", DISMISSED: "default" } as const;

export default function AdminReportsPage() {
  const [status, setStatus] = useState("OPEN"), [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), ...(status && { status }) });
  const reports = useQuery({ queryKey: ["admin", "reports", params.toString()], queryFn: () => api<Paged<Report>>(`/admin/reports?${params}`), placeholderData: keepPreviousData });
  return (
    <div>
      <AdminHeading title="Reports" subtitle="Player reports about users and games. Moderate the account from the Users page."
        action={<div className="w-44 shrink-0"><Select aria-label="Filter by status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="OPEN">Open</option><option value="REVIEWING">Reviewing</option><option value="RESOLVED">Resolved</option><option value="DISMISSED">Dismissed</option><option value="">All</option>
        </Select></div>} />
      {reports.error && <Alert>{errorText(reports.error)}</Alert>}
      {reports.isLoading ? <Skeleton className="h-64" /> : reports.data && (
        <>
          <div className="space-y-3">
            {reports.data.items.map((r) => <ReportCard key={r.id} report={r} />)}
            {reports.data.items.length === 0 && <Card className="p-8 text-center text-sm text-muted">No {status ? status.toLowerCase() : ""} reports.</Card>}
          </div>
          <PageButtons page={page} totalPages={reports.data.totalPages} onPage={setPage} />
        </>
      )}
    </div>
  );
}

function ReportCard({ report: r }: { report: Report }) {
  const qc = useQueryClient();
  const [resolution, setResolution] = useState(r.resolution ?? "");
  const update = useMutation({
    mutationFn: (status: RStatus) => api(`/admin/reports/${r.id}`, { method: "PATCH", json: { status, resolution: resolution.trim() || undefined } }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["admin", "reports"] }),
  });
  const closed = r.status === "RESOLVED" || r.status === "DISMISSED";
  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            <Badge tone={TONE[r.status]} className="mr-2">{r.status.toLowerCase()}</Badge>
            {r.reason}
          </p>
          <p className="mt-1 text-xs text-muted">
            Reported {r.targetUser ? <>user <Link className="text-fg hover:text-violet-soft" href={`/u/${r.targetUser.username}`}>{r.targetUser.username}</Link> ({r.targetUser.status.toLowerCase()})</> : r.targetGame ? <>game <Link className="text-fg hover:text-violet-soft" href={`/games/${r.targetGame.slug}`}>{r.targetGame.title}</Link></> : "a deleted item"}
            {" "}by {r.reporter.username} · {timeAgo(r.createdAt)}
          </p>
        </div>
        {r.targetUser && <Link href={`/admin/users`} className="text-xs text-muted hover:text-fg">Moderate in Users →</Link>}
      </div>
      {r.details && <p className="mt-3 whitespace-pre-wrap rounded-lg bg-bg-2 p-3 text-sm">{r.details}</p>}
      {closed ? (
        <p className="mt-3 text-xs text-muted">Closed by {r.resolvedBy?.username ?? "staff"}{r.resolvedAt ? ` ${timeAgo(r.resolvedAt)}` : ""}{r.resolution ? `: ${r.resolution}` : ""}</p>
      ) : (
        <div className="mt-3 space-y-2">
          <label htmlFor={`res-${r.id}`} className="sr-only">Resolution note</label>
          <Textarea id={`res-${r.id}`} rows={2} maxLength={1000} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Resolution note (optional)" />
          <div className="flex flex-wrap gap-2">
            {r.status === "OPEN" && <Button size="sm" variant="secondary" disabled={update.isPending} onClick={() => update.mutate("REVIEWING")}>Mark reviewing</Button>}
            <Button size="sm" disabled={update.isPending} onClick={() => update.mutate("RESOLVED")}>Resolve</Button>
            <Button size="sm" variant="ghost" disabled={update.isPending} onClick={() => update.mutate("DISMISSED")}>Dismiss</Button>
          </div>
          {update.error && <Alert>{errorText(update.error)}</Alert>}
        </div>
      )}
    </Card>
  );
}
