"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CopyPlus, Pencil, Eye, Upload } from "lucide-react";
import { adminLeagueApi, type DatasetListItem } from "@/lib/league-api";
import { errorText } from "@/lib/admin";
import { Alert, Card, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { AdminHeading } from "@/components/admin/admin-shell";
import { DatasetStatusBadge, PUBLISH_CONFIRM, RightsNotice } from "./shared";
import { ImportPanel } from "./import-panel";

const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "–");

type Action = "draft" | "publish" | "archive" | "delete";

export function LeagueDataOverview() {
  const qc = useQueryClient();
  const router = useRouter();
  const list = useQuery({ queryKey: ["admin", "league", "datasets"], queryFn: adminLeagueApi.list });
  const [importing, setImporting] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const act = useMutation({
    mutationFn: async ({ d, a }: { d: DatasetListItem; a: Action }) => {
      if (a === "draft") return adminLeagueApi.createDraft({ fromId: d.id });
      if (a === "publish") return adminLeagueApi.publish(d.id);
      if (a === "archive") return adminLeagueApi.archive(d.id);
      return adminLeagueApi.remove(d.id);
    },
    onSuccess: (res, { d, a }) => {
      if (a === "draft" && res && "id" in res) { router.push(`/admin/league/${res.id}`); return; }
      setMsg({ tone: "success", text: `v${d.version} ${a === "publish" ? "published – new seasons use it from now on" : a === "archive" ? "archived" : "deleted"}.` });
    },
    onError: (e) => setMsg({ tone: "danger", text: errorText(e) }),
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ["admin", "league"] });
      qc.invalidateQueries({ queryKey: ["league", "meta"] });
    },
  });
  const run = (d: DatasetListItem, a: Action) => {
    const c = a === "publish" ? PUBLISH_CONFIRM : a === "delete" ? `Delete v${d.version} “${d.name}” permanently?` : a === "archive" ? `Archive draft v${d.version}? It becomes read-only.` : null;
    if (c && !window.confirm(c)) return;
    setMsg(null);
    act.mutate({ d, a });
  };

  const published = list.data?.find((d) => d.status === "PUBLISHED");

  return (
    <div>
      <AdminHeading
        title="League data"
        subtitle="Versioned team, player and award names for the T20 league. Seasons keep the version they started with."
        action={!importing && (
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => setImporting(true)}><Upload size={16} /> Import JSON / CSV</Button>
            {published && <Button disabled={act.isPending} onClick={() => run(published, "draft")}><CopyPlus size={16} /> Create draft from published</Button>}
          </div>
        )}
      />
      {importing && <div className="mb-6"><ImportPanel onClose={() => setImporting(false)} /></div>}
      {msg && <div className="mb-4"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      {list.error && <Alert>{errorText(list.error)}</Alert>}

      {list.isLoading ? <Skeleton className="h-80" /> : list.data && list.data.length === 0 ? (
        <EmptyState mascot="wave" title="No datasets yet" description="The built-in dataset is created automatically when the API starts." />
      ) : list.data && (
        <div className="space-y-6">
          {published && (
            <Card className="p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-success">Live now</p>
                  <h2 className="font-display text-[1.375rem] font-semibold leading-tight">{published.name}</h2>
                  <p className="text-sm text-muted">League: <span className="text-fg">{published.leagueName}</span> · version {published.version} · published {fmt(published.publishedAt)}</p>
                </div>
                <Link href={`/admin/league/${published.id}`} className="inline-flex h-8 items-center gap-1 rounded-md px-3 text-sm text-muted hover:bg-white/5 hover:text-fg"><Eye size={14} /> View</Link>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[["Teams", published.counts.teams], ["Players", published.counts.players], ["Overseas players", published.counts.overseas], ["Seasons using it", published.seasons]].map(([k, v]) => (
                  <div key={k} className="min-w-0"><dt className="text-xs font-medium uppercase tracking-wide text-subtle">{k}</dt><dd className="mt-1 font-display text-[1.75rem] font-semibold leading-none tabular-nums">{v}</dd></div>
                ))}
              </dl>
            </Card>
          )}

          <section>
            <h2 className="mb-2 font-display text-xl font-semibold">Versions</h2>
            <Card className="overflow-x-auto">
              <table className="w-full min-w-[820px] text-sm">
                <thead><tr className="border-b border-line text-left text-xs text-muted">
                  <th className="p-3 font-medium">Version</th><th className="p-3 font-medium">Status</th><th className="p-3 text-right font-medium">Teams / players</th>
                  <th className="p-3 text-right font-medium">Seasons</th><th className="p-3 font-medium">Updated</th><th className="p-3 text-right font-medium">Actions</th>
                </tr></thead>
                <tbody>
                  {list.data.map((d) => {
                    const busy = act.isPending && act.variables?.d.id === d.id;
                    return (
                      <tr key={d.id} className="border-b border-line/60 align-top last:border-0">
                        <td className="p-3">
                          <Link href={`/admin/league/${d.id}`} className="font-medium hover:underline">v{d.version} · {d.name}</Link>
                          <p className="text-xs text-muted">{d.leagueName || "(no league name)"}{d.createdBy ? ` · by ${d.createdBy}` : " · built-in"}</p>
                        </td>
                        <td className="p-3">
                          <div className="flex flex-wrap items-center gap-1.5"><DatasetStatusBadge status={d.status} />{d.status === "DRAFT" && d.errors > 0 && <span className="text-xs text-danger">{d.errors} error{d.errors === 1 ? "" : "s"}</span>}</div>
                        </td>
                        <td className="p-3 text-right tabular-nums">{d.counts.teams} / {d.counts.players}</td>
                        <td className="p-3 text-right tabular-nums">{d.seasons}</td>
                        <td className="p-3 text-muted">{fmt(d.status === "DRAFT" ? d.updatedAt : d.publishedAt ?? d.updatedAt)}</td>
                        <td className="p-3">
                          <div className="flex flex-wrap justify-end gap-1.5">
                            <Link href={`/admin/league/${d.id}`} className="inline-flex h-8 items-center gap-1 rounded-md px-2 text-sm text-muted hover:bg-white/5 hover:text-fg">{d.status === "DRAFT" ? <><Pencil size={14} /> Edit</> : <><Eye size={14} /> View</>}</Link>
                            <Button size="sm" variant="secondary" disabled={busy} onClick={() => run(d, "draft")}><CopyPlus size={14} /> New draft</Button>
                            {d.status !== "PUBLISHED" && <Button size="sm" disabled={busy || (d.status === "DRAFT" && d.errors > 0)} title={d.errors > 0 ? "Fix validation errors first" : undefined} onClick={() => run(d, "publish")}>{d.status === "ARCHIVED" ? "Re-publish" : "Publish"}</Button>}
                            {d.status === "DRAFT" && <Button size="sm" variant="ghost" disabled={busy} onClick={() => run(d, "archive")}>Archive</Button>}
                            {d.status !== "PUBLISHED" && <Button size="sm" variant="danger" disabled={busy || d.seasons > 0} title={d.seasons > 0 ? "Seasons use this version" : undefined} onClick={() => run(d, "delete")}>Delete</Button>}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </Card>
          </section>
          <RightsNotice />
          <p className="text-xs text-muted">Published and archived versions are read-only. Versions used by any season can&apos;t be deleted. Publish, import, archive and delete are recorded in the audit log.</p>
        </div>
      )}
    </div>
  );
}
