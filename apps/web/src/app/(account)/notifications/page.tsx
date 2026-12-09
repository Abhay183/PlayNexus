"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCheck } from "lucide-react";
import { api } from "@/lib/api";
import { cn, timeAgo } from "@/lib/format";
import type { Notification } from "@/lib/types";
import { EmptyState } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";

export default function NotificationsPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({ queryKey: ["notifications", "list"], queryFn: () => api<{ items: Notification[]; unread: number }>("/notifications") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["notifications"] });
  const readAll = useMutation({ mutationFn: () => api("/notifications/read-all", { method: "POST" }), onSuccess: refresh });
  const readOne = useMutation({ mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: "POST" }), onSuccess: refresh });
  return (
    <div>
      <div className="mb-6 flex items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-bold">Notifications</h1>
        {!!data?.unread && <Button size="sm" variant="secondary" onClick={() => readAll.mutate()} loading={readAll.isPending}><CheckCheck size={16} /> Mark all read</Button>}
      </div>
      {isLoading ? (
        <div className="space-y-2">{Array.from({ length: 5 }, (_, i) => <div key={i} className="skeleton h-16 rounded-xl" />)}</div>
      ) : !data?.items.length ? (
        <EmptyState mascot="sleep" tone="cyan" title="You're all caught up" description="Achievements, level-ups and invites will show up here." />
      ) : (
        <ul className="space-y-2">
          {data.items.map((n) => {
            const body = (
              <div className={cn("flex items-start gap-3 rounded-xl border px-4 py-3 transition-colors", n.readAt ? "border-line bg-card" : "border-violet/40 bg-violet/10")}>
                {!n.readAt && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-violet" aria-label="Unread" />}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold">{n.title}</p>
                  {n.body && <p className="text-sm text-muted">{n.body}</p>}
                </div>
                <span className="shrink-0 text-xs text-muted">{timeAgo(n.createdAt)}</span>
              </div>
            );
            return (
              <li key={n.id} onClick={() => !n.readAt && readOne.mutate(n.id)}>
                {n.link ? <Link href={n.link}>{body}</Link> : <button className="w-full text-left">{body}</button>}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
