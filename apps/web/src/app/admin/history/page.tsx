"use client";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { DownloadCloud, ExternalLink } from "lucide-react";
import { api } from "@/lib/api";
import { errorText } from "@/lib/admin";
import { fmtDate, type AdminImports } from "@/lib/history-api";
import { Alert, Badge, Card, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { AdminHeading } from "@/components/admin/admin-shell";

const TONE = { RUNNING: "cyan", SUCCEEDED: "success", FAILED: "danger", NOOP: "default" } as const;
const th = "whitespace-nowrap border-b border-line px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-muted";
const td = "whitespace-nowrap border-b border-line/50 px-3 py-2";
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "–");

export default function AdminHistoryPage() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin", "history"], queryFn: () => api<AdminImports>("/admin/history/imports"),
    refetchInterval: (query) => (query.state.data?.imports.some((i) => i.status === "RUNNING") ? 3000 : false),
  });
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const run = useMutation({
    mutationFn: () => api<{ importId: string }>("/admin/history/imports", { method: "POST" }),
    onSuccess: (r) => setMsg({ tone: "success", text: `Import ${r.importId} started. This page refreshes until it finishes.` }),
    onError: (e) => setMsg({ tone: "danger", text: errorText(e) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["admin", "history"] }),
  });
  const d = q.data;
  const running = d?.imports.some((i) => i.status === "RUNNING");

  return (
    <div>
      <AdminHeading title="Historical data (Cricsheet)" subtitle="IPL ball-by-ball data from cricsheet.org (ODC-By 1.0), shown at /cricket-history. Separate from games, XP and leaderboards."
        action={<Button disabled={run.isPending || running} onClick={() => {
          if (!window.confirm("Download the latest ipl_json.zip from cricsheet.org (one request, ~5 MB) and import it? An unchanged archive is a no-op.")) return;
          setMsg(null); run.mutate();
        }}><DownloadCloud size={16} aria-hidden /> {running ? "Import running…" : "Run import"}</Button>} />
      {msg && <div className="mb-4"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      {q.isLoading ? <Skeleton className="h-64" /> : q.isError ? <Alert>{errorText(q.error)}</Alert> : !d ? null : (
        <div className="min-w-0 space-y-6">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {[["Matches stored", d.totals.matches], ["Players", d.totals.players], ["Seasons", d.coverage.length], ["Last import", d.source.importedAt ? fmtDate(d.source.importedAt) : "Never"]].map(([k, v]) => (
              <Card key={k} className="p-4"><p className="text-xs text-muted">{k}</p><p className="mt-1 font-display text-xl font-bold">{v}</p></Card>
            ))}
          </div>
          {d.source.archiveSha256 && <p className="break-all text-xs text-muted">Current archive SHA-256: <code>{d.source.archiveSha256}</code> · format {d.source.dataVersion ?? "–"} · <Link href="/cricket-history" className="text-violet-soft hover:underline">View public pages <ExternalLink size={11} className="inline" aria-hidden /></Link></p>}

          <Card className="p-4">
            <h2 className="mb-3 font-display text-lg font-semibold">Imports</h2>
            {d.imports.length ? (
              <div className="max-w-full overflow-x-auto"><table className="w-full min-w-max text-sm">
                <thead><tr><th className={th}>Started</th><th className={th}>Status</th><th className={th}>Trigger</th><th className={th}>Files</th><th className={th}>New / updated / unchanged / skipped</th><th className={th}>Duration</th><th className={th}>Notes</th></tr></thead>
                <tbody>{d.imports.map((i) => (
                  <tr key={i.id}>
                    <td className={td}>{when(i.startedAt)}</td><td className={td}><Badge tone={TONE[i.status]}>{i.status}</Badge></td><td className={td}>{i.trigger}</td>
                    <td className={td}>{i.fileCount ?? "–"}{i.byteSize ? ` · ${(i.byteSize / 1048576).toFixed(1)} MB` : ""}</td>
                    <td className={td + " tabular-nums"}>{i.matchesCreated} / {i.matchesUpdated} / {i.matchesUnchanged} / <span className={i.matchesSkipped ? "text-danger" : ""}>{i.matchesSkipped}</span></td>
                    <td className={td}>{i.finishedAt ? `${((new Date(i.finishedAt).getTime() - new Date(i.startedAt).getTime()) / 1000).toFixed(1)} s` : "–"}</td>
                    <td className={td + " max-w-[320px] truncate text-muted"} title={i.errorSummary ?? ""}>{i.errorSummary ?? "–"}</td>
                  </tr>
                ))}</tbody>
              </table></div>
            ) : <EmptyState mascot="sleep" title="No imports yet" description="Run the first import to populate /cricket-history." />}
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="min-w-0 p-4">
              <h2 className="mb-1 font-display text-lg font-semibold">Coverage by season</h2>
              <p className="mb-3 text-xs text-muted">Counts of matches present in the data (no external totals are assumed).</p>
              <div className="max-w-full overflow-x-auto"><table className="w-full min-w-max text-sm">
                <thead><tr><th className={th}>Season</th><th className={th}>Matches</th><th className={th}>League</th><th className={th}>Final in data</th></tr></thead>
                <tbody>{d.coverage.map((c) => <tr key={c.season}><td className={td}>{c.season}</td><td className={td}>{c.matches}</td><td className={td}>{c.leagueMatches}</td><td className={td}>{c.finalInData ? "Yes" : <span className="text-warning">No</span>}</td></tr>)}</tbody>
              </table></div>
            </Card>
            <Card className="min-w-0 p-4">
              <h2 className="mb-1 font-display text-lg font-semibold">Validation & reconciliation failures</h2>
              <p className="mb-3 text-xs text-muted">From the latest completed import. Failing matches are not stored – never silently fixed.</p>
              {!d.latestFailures ? <p className="text-sm text-muted">No completed import yet.</p>
                : d.latestFailures.items.length === 0 ? <Alert tone="success">No failures in import {d.latestFailures.importId}: every match passed schema validation and reconciliation.</Alert>
                : <ul className="max-h-96 space-y-2 overflow-auto text-sm">{d.latestFailures.items.map((f, i) => (
                    <li key={i} className="rounded-lg border border-line p-2"><p className="font-medium">{f.file}</p><ul className="mt-1 list-disc pl-5 text-xs text-muted">{f.issues.slice(0, 5).map((x, j) => <li key={j} className="break-words">{x}</li>)}</ul></li>
                  ))}</ul>}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
