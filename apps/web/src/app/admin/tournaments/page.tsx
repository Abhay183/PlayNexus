"use client";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Pencil, Plus } from "lucide-react";
import { api } from "@/lib/api";
import { errorText } from "@/lib/admin";
import { FORMAT_LABEL, type AdminTournament } from "@/lib/tournaments";
import { Alert, Card, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { AdminHeading } from "@/components/admin/admin-shell";
import { AdminTournamentForm } from "@/components/tournaments/admin-tournament-form";
import { LocalTime } from "@/components/tournaments/local-time";
import { StatusBadge } from "@/components/tournaments/status-badge";

type Action = "open" | "start" | "cancel" | "delete";
const CONFIRM: Record<Action, (t: AdminTournament) => string | null> = {
  open: () => null,
  start: (t) => `Start “${t.title}” with ${t.participantCount} players? Registration closes and the server draws the ${t.format === "ROUND_ROBIN" ? "schedule" : "bracket"}. This can't be undone.`,
  cancel: (t) => `Cancel “${t.title}”? Registered players are notified and any live tournament rooms are closed without a result.`,
  delete: (t) => `Delete “${t.title}” permanently?`,
};

export default function AdminTournamentsPage() {
  const qc = useQueryClient();
  const list = useQuery({ queryKey: ["admin", "tournaments"], queryFn: () => api<AdminTournament[]>("/admin/tournaments") });
  const [editing, setEditing] = useState<AdminTournament | "new" | null>(null);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const act = useMutation({
    mutationFn: ({ t, a }: { t: AdminTournament; a: Action }) =>
      a === "delete" ? api(`/admin/tournaments/${t.id}`, { method: "DELETE" }) : api(`/admin/tournaments/${t.id}/${a}`, { method: "POST" }),
    onSuccess: (_, { t, a }) => setMsg({ tone: "success", text: `${t.title}: ${a === "open" ? "registration opened" : a === "start" ? "started – players were notified" : a === "cancel" ? "cancelled" : "deleted"}.` }),
    onError: (e) => setMsg({ tone: "danger", text: errorText(e) }),
    onSettled: () => qc.invalidateQueries({ queryKey: ["admin", "tournaments"] }),
  });
  const run = (t: AdminTournament, a: Action) => {
    const c = CONFIRM[a](t);
    if (c && !window.confirm(c)) return;
    setMsg(null);
    act.mutate({ t, a });
  };

  return (
    <div>
      <AdminHeading
        title="Tournaments"
        subtitle="Create a draft, open registration, then start it to draw the bracket. Results come only from the game server."
        action={!editing && <Button onClick={() => setEditing("new")}><Plus size={16} /> New tournament</Button>}
      />
      {editing && (
        <div className="mb-6">
          <AdminTournamentForm key={editing === "new" ? "new" : editing.id} tournament={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
        </div>
      )}
      {msg && <div className="mb-4"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      {list.error && <Alert>{errorText(list.error)}</Alert>}
      {list.isLoading ? <Skeleton className="h-80" /> : list.data && list.data.length === 0 ? (
        <EmptyState mascot="wave" title="No tournaments yet" description="Create your first one – it stays a private draft until you open registration." />
      ) : list.data && (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead><tr className="border-b border-line text-left text-xs text-muted">
              <th className="p-3 font-medium">Tournament</th><th className="p-3 font-medium">Status</th><th className="p-3 font-medium">Format</th>
              <th className="p-3 text-right font-medium">Players</th><th className="p-3 font-medium">Starts</th><th className="p-3 text-right font-medium">Actions</th>
            </tr></thead>
            <tbody>
              {list.data.map((t) => {
                const busy = act.isPending && act.variables?.t.id === t.id;
                return (
                  <tr key={t.id} className="border-b border-line/60 align-top last:border-0">
                    <td className="p-3">
                      <p className="font-medium">{t.title}</p>
                      <p className="text-xs text-muted">{t.game.title}{t.winner && <> · won by <span className="text-warning">{t.winner.displayName}</span></>}</p>
                    </td>
                    <td className="p-3"><StatusBadge status={t.status} registrationOpen={t.status === "REGISTRATION"} /></td>
                    <td className="p-3 text-muted">{FORMAT_LABEL[t.format]}</td>
                    <td className="p-3 text-right tabular-nums">{t.participantCount}/{t.maxParticipants}</td>
                    <td className="p-3 text-muted"><LocalTime iso={t.startsAt} /></td>
                    <td className="p-3">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {(t.status === "DRAFT" || t.status === "REGISTRATION") && <Button size="sm" variant="secondary" disabled={busy} onClick={() => { setEditing(t); window.scrollTo({ top: 0, behavior: "smooth" }); }}><Pencil size={14} /> Edit</Button>}
                        {t.status === "DRAFT" && <Button size="sm" disabled={busy} onClick={() => run(t, "open")}>Open registration</Button>}
                        {t.status === "REGISTRATION" && <Button size="sm" disabled={busy || t.participantCount < 2} title={t.participantCount < 2 ? "Needs at least 2 registered players" : undefined} onClick={() => run(t, "start")}>Start</Button>}
                        {t.status !== "DRAFT" && <Link href={`/tournaments/${t.slug}`} className="inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm text-muted hover:bg-white/5 hover:text-fg"><ExternalLink size={14} /> View</Link>}
                        {(t.status === "DRAFT" || t.status === "REGISTRATION" || t.status === "IN_PROGRESS") && <Button size="sm" variant="danger" disabled={busy} onClick={() => run(t, "cancel")}>Cancel</Button>}
                        {(t.status === "DRAFT" || t.status === "CANCELLED") && <Button size="sm" variant="danger" disabled={busy} onClick={() => run(t, "delete")}>Delete</Button>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
      <p className="mt-4 text-xs text-muted">Double elimination isn&apos;t offered: it isn&apos;t implemented server-side yet.</p>
    </div>
  );
}
