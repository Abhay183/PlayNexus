"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { cn, timeAgo } from "@/lib/format";
import type { Notification } from "@/lib/types";
import { Alert, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/components/auth-forms";

export default function NotificationsPage() {
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ["notifications", "list"], queryFn: () => api<{ items: Notification[]; unread: number }>("/notifications") });
  const refresh = () => qc.invalidateQueries({ queryKey: ["notifications"] });
  const readAll = useMutation({ mutationFn: () => api("/notifications/read-all", { method: "POST" }), onSuccess: refresh });
  const readOne = useMutation({ mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: "POST" }), onSuccess: refresh });
  const markRead = (n: Notification) => { if (!n.readAt) readOne.mutate(n.id); };

  return (
    <div className="max-w-3xl">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[2.25rem] font-semibold leading-none">Notifications</h1>
          <p className="mt-2 text-sm text-muted" aria-live="polite">
            {data ? (data.unread ? `${data.unread} unread` : "Nothing unread.") : "Achievements, level-ups, friend requests and invites."}
          </p>
        </div>
        {!!data?.unread && <Button size="sm" variant="secondary" onClick={() => readAll.mutate()} loading={readAll.isPending}>Mark all as read</Button>}
      </header>
      {(readAll.error || readOne.error) && <div className="mb-4"><Alert>{errorMessage(readAll.error ?? readOne.error)}</Alert></div>}
      {error ? <Alert>{errorMessage(error)}</Alert> : isLoading ? (
        <div className="space-y-2" role="status" aria-busy="true"><span className="sr-only">Loading…</span>{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : !data?.items.length ? (
        <EmptyState mascot="sleep" title="Nothing yet" description="Achievements, level-ups, friend requests and game invites will land here." />
      ) : (
        <ul className="border-t border-line">
          {data.items.map((n) => {
            const unread = !n.readAt;
            const body = (
              <>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm", unread ? "font-semibold text-fg" : "font-medium text-fg/85")}>{unread && <span className="sr-only">Unread: </span>}{n.title}</span>
                  {n.body && <span className="mt-0.5 block text-sm text-muted">{n.body}</span>}
                </span>
                <span className="shrink-0 pt-0.5 text-xs text-subtle">{timeAgo(n.createdAt)}</span>
              </>
            );
            const row = cn("flex w-full items-start gap-4 border-l-[3px] py-3.5 pl-4 pr-2 text-left transition-colors duration-150 hover:bg-card", unread ? "border-l-accent" : "border-l-transparent");
            return (
              <li key={n.id} className="border-b border-line">
                {n.link ? (
                  <Link href={n.link} className={row} onClick={() => markRead(n)}>{body}</Link>
                ) : unread ? (
                  <button type="button" className={row} onClick={() => markRead(n)}>{body}<span className="sr-only">(select to mark as read)</span></button>
                ) : (
                  <div className={row}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
