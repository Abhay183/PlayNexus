"use client";
import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { errorText, type Paged } from "@/lib/admin";
import { Alert, Skeleton } from "@/components/ui/primitives";
import { Table, Td, Th } from "@/components/ui/table";
import { AdminHeading, PageButtons } from "@/components/admin/admin-shell";

interface Entry { id: string; action: string; entity: string | null; entityId: string | null; metadata: unknown; ip: string | null; createdAt: string; actor: { username: string } | null }

export default function AdminAuditPage() {
  const [page, setPage] = useState(1);
  const log = useQuery({ queryKey: ["admin", "audit", page], queryFn: () => api<Paged<Entry>>(`/admin/audit?page=${page}`), placeholderData: keepPreviousData });
  return (
    <div>
      <AdminHeading title="Audit log" subtitle="Every staff action and security-related account event, newest first." />
      {log.error && <Alert>{errorText(log.error)}</Alert>}
      {log.isLoading ? <Skeleton className="h-96" /> : log.data && (
        <>
          <Table caption="Audit log" className="[&_table]:min-w-[760px]">
              <thead><tr><Th>When</Th><Th>Who</Th><Th>Action</Th><Th>Target</Th><Th>Details</Th></tr></thead>
              <tbody>
                {log.data.items.map((e) => (
                  <tr key={e.id} className="align-top">
                    <Td className="whitespace-nowrap tabular-nums text-muted">{new Date(e.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</Td>
                    <Td>{e.actor?.username ?? <span className="text-muted">system</span>}</Td>
                    <Td><code className="text-xs">{e.action}</code></Td>
                    <Td className="text-xs text-muted">{e.entity ? `${e.entity} ${e.entityId?.slice(-8) ?? ""}` : "–"}</Td>
                    <Td className="max-w-80"><code className="block truncate text-xs text-muted" title={e.metadata ? JSON.stringify(e.metadata) : undefined}>{e.metadata ? JSON.stringify(e.metadata) : ""}</code></Td>
                  </tr>
                ))}
                {log.data.items.length === 0 && <tr><Td colSpan={5} className="py-6 text-center text-muted">Nothing logged yet.</Td></tr>}
              </tbody>
          </Table>
          <PageButtons page={page} totalPages={log.data.totalPages} onPage={setPage} busy={log.isFetching} />
        </>
      )}
    </div>
  );
}
