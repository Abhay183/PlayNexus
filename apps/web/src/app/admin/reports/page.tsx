"use client";
import Link from "next/link";
import { useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import { errorText, type Paged } from "@/lib/admin";
import { Alert, Badge, Select, Skeleton, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { AdminHeading, PageButtons } from "@/components/admin/admin-shell";

type RStatus = "OPEN" | "REVIEWING" | "RESOLVED" | "DISMISSED";
interface Report {
  id: string; reason: string; details: string | null; status: RStatus; resolution: string | null; createdAt: string; resolvedAt: string | null;
  reporter: { username: string }; targetUser: { id: string; username: string; status: string } | null;
  targetGame: { slug: string; title: string } | null; resolvedBy: { username: string } | null;
}
const TONE = { OPEN: "warning", REVIEWING: "info", RESOLVED: "success", DISMISSED: "neutral" } as const;
const REASON: Record<string, string> = {
  harassment: "Harassment or bullying", cheating: "Cheating", spam: "Spam", inappropriate_name: "Inappropriate username",
  inappropriate_avatar: "Inappropriate avatar", impersonation: "Impersonation", other: "Something else",
};

export default function AdminReportsPage() {
  const [status, setStatus] = useState("OPEN"), [page, setPage] = useState(1);
  const params = new URLSearchParams({ page: String(page), ...(status && { status }) });
  const reports = useQuery({ queryKey: ["admin", "reports", params.toString()], queryFn: () => api<Paged<Report>>(`/admin/reports?${params}`), placeholderData: keepPreviousData });
  return (
    <div>
      <AdminHeading title="Reports" subtitle="What players have reported about other players and games. To suspend or ban, use the Users page."
        action={<div className="w-full space-y-1.5 sm:w-44"><label htmlFor="r-status" className="block text-sm font-medium">Show</label><Select id="r-status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="OPEN">Open</option><option value="REVIEWING">Reviewing</option><option value="RESOLVED">Resolved</option><option value="DISMISSED">Dismissed</option><option value="">All</option>
        </Select></div>} />
      {reports.error && <Alert>{errorText(reports.error)}</Alert>}
      {reports.isLoading ? <Skeleton className="h-64" /> : reports.data && (
        <>
          <ul className="divide-y divide-line border-y border-line">
            {reports.data.items.map((r) => <ReportCard key={r.id} report={r} />)}
            {reports.data.items.length === 0 && <li className="py-8 text-sm text-muted">No {status ? status.toLowerCase() : ""} reports.</li>}
          </ul>
          <PageButtons page={page} totalPages={reports.data.totalPages} onPage={setPage} busy={reports.isFetching} />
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
    <li className="py-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="font-medium">
            <Badge tone={TONE[r.status]} className="mr-2">{r.status.toLowerCase()}</Badge>
            {REASON[r.reason] ?? r.reason}
          </p>
          <p className="mt-1 text-xs text-muted">
            Reported {r.targetUser ? <>user <Link className="font-medium text-fg hover:text-accent" href={`/u/${r.targetUser.username}`}>{r.targetUser.username}</Link> ({r.targetUser.status.toLowerCase()})</> : r.targetGame ? <>game <Link className="font-medium text-fg hover:text-accent" href={`/games/${r.targetGame.slug}`}>{r.targetGame.title}</Link></> : "a deleted item"}
            {" "}by {r.reporter.username} · {timeAgo(r.createdAt)}
          </p>
        </div>
        {r.targetUser && <Link href="/admin/users" className="inline-flex min-h-10 items-center text-sm text-muted underline-offset-4 hover:text-accent hover:underline">Open Users</Link>}
      </div>
      {r.details && <blockquote className="mt-3 whitespace-pre-wrap break-words border-l-2 border-line-strong pl-3 text-sm text-fg/90">{r.details}</blockquote>}
      {closed ? (
        <p className="mt-3 text-xs text-muted">Closed by {r.resolvedBy?.username ?? "staff"}{r.resolvedAt ? ` ${timeAgo(r.resolvedAt)}` : ""}{r.resolution ? `: ${r.resolution}` : ""}</p>
      ) : (
        <div className="mt-4 max-w-2xl space-y-2">
          <label htmlFor={`res-${r.id}`} className="block text-sm font-medium">Note <span className="font-normal text-muted">(optional, kept with the report)</span></label>
          <Textarea id={`res-${r.id}`} rows={2} maxLength={1000} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="What you did and why" />
          <div className="flex flex-wrap gap-2">
            {r.status === "OPEN" && <Button size="sm" variant="secondary" disabled={update.isPending} onClick={() => update.mutate("REVIEWING")}>Mark reviewing</Button>}
            <Button size="sm" disabled={update.isPending} onClick={() => update.mutate("RESOLVED")}>Mark resolved</Button>
            <Button size="sm" variant="ghost" disabled={update.isPending} onClick={() => update.mutate("DISMISSED")}>Dismiss</Button>
          </div>
          {update.error && <Alert>{errorText(update.error)}</Alert>}
        </div>
      )}
    </li>
  );
}
