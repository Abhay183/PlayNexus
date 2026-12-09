"use client";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { errorText, type Paged } from "@/lib/admin";
import { Alert, Card, Skeleton } from "@/components/ui/primitives";
import { AdminHeading, PageButtons } from "@/components/admin/admin-shell";

interface Entry { id: string; action: string; entity: string | null; entityId: string | null; metadata: unknown; ip: string | null; createdAt: string; actor: { username: string } | null }

export default function AdminAuditPage() {
  const [page, setPage] = useState(1);
  const log = useQuery({ queryKey: ["admin", "audit", page], queryFn: () => api<Paged<Entry>>(`/admin/audit?page=${page}`), placeholderData: keepPreviousData });
  return (
    <div>
      <AdminHeading title="Audit log" subtitle="Every staff action and security-relevant account event, newest first." />
      {log.error && <Alert>{errorText(log.error)}</Alert>}
      {log.isLoading ? <Skeleton className="h-96" /> : log.data && (
        <>
          <Card className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="border-b border-line text-left text-xs text-muted"><th className="p-3 font-medium">When</th><th className="p-3 font-medium">Actor</th><th className="p-3 font-medium">Action</th><th className="p-3 font-medium">Target</th><th className="p-3 font-medium">Details</th></tr></thead>
              <tbody>
                {log.data.items.map((e) => (
                  <tr key={e.id} className="border-b border-line/60 align-top last:border-0">
                    <td className="whitespace-nowrap p-3 text-muted">{new Date(e.createdAt).toLocaleString()}</td>
                    <td className="p-3">{e.actor?.username ?? <span className="text-muted">system</span>}</td>
                    <td className="p-3"><code className="text-xs">{e.action}</code></td>
                    <td className="p-3 text-xs text-muted">{e.entity ? `${e.entity} ${e.entityId?.slice(-8) ?? ""}` : "—"}</td>
                    <td className="max-w-80 p-3"><code className="block truncate text-xs text-muted" title={e.metadata ? JSON.stringify(e.metadata) : undefined}>{e.metadata ? JSON.stringify(e.metadata) : ""}</code></td>
                  </tr>
                ))}
                {log.data.items.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted">Nothing logged yet.</td></tr>}
              </tbody>
            </table>
          </Card>
          <PageButtons page={page} totalPages={log.data.totalPages} onPage={setPage} />
        </>
      )}
    </div>
  );
}
