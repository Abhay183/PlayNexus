"use client";
import Link from "next/link";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { api } from "@/lib/api";
import { errorText } from "@/lib/admin";
import { FORMAT_LABEL, type AdminTournament } from "@/lib/tournaments";
import { Alert, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Table, Td, Th } from "@/components/ui/table";
import { useConfirm } from "@/components/social/confirm";
import { Button, buttonClass } from "@/components/ui/button";
import { AdminHeading } from "@/components/admin/admin-shell";
import { AdminTournamentForm } from "@/components/tournaments/admin-tournament-form";
import { LocalTime } from "@/components/tournaments/local-time";
import { StatusBadge } from "@/components/tournaments/status-badge";

type Action = "open" | "start" | "cancel" | "delete";
const CONFIRM: Record<Action, (t: AdminTournament) => { title: string; body: string; confirmLabel: string; danger?: boolean } | null> = {
  open: () => null,
  start: (t) => ({ title: `Start ${t.title}?`, body: `${t.participantCount} players are registered. Registration closes and the server draws the ${t.format === "ROUND_ROBIN" ? "schedule" : "bracket"}. This can't be undone.`, confirmLabel: "Start tournament" }),
  cancel: (t) => ({ title: `Cancel ${t.title}?`, body: "Registered players are notified, and any live tournament rooms close without a result.", confirmLabel: "Cancel tournament", danger: true }),
  delete: (t) => ({ title: `Delete ${t.title}?`, body: "It's removed for good.", confirmLabel: "Delete", danger: true }),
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
  const [confirmUi, confirm] = useConfirm();
  const run = async (t: AdminTournament, a: Action) => {
    const c = CONFIRM[a](t);
    if (c && !(await confirm({ ...c, cancelLabel: "Keep it" }))) return;
    setMsg(null);
    act.mutate({ t, a });
  };

  return (
    <div>
      {confirmUi}
      <AdminHeading
        title="Tournaments"
        subtitle="Create a draft, open registration, then start it to draw the bracket. Results only come from the game server."
        action={!editing && <Button onClick={() => setEditing("new")}><Plus size={16} aria-hidden /> New tournament</Button>}
      />
      {editing && (
        <div className="mb-6">
          <AdminTournamentForm key={editing === "new" ? "new" : editing.id} tournament={editing === "new" ? null : editing} onDone={() => setEditing(null)} />
        </div>
      )}
      {msg && <div className="mb-4"><Alert tone={msg.tone}>{msg.text}</Alert></div>}
      {list.error && <Alert>{errorText(list.error)}</Alert>}
      {list.isLoading ? <Skeleton className="h-80" /> : list.data && list.data.length === 0 ? (
        <EmptyState mascot="wave" title="No tournaments yet" description="A new one stays a private draft until you open registration." />
      ) : list.data && (
        <Table caption="Tournaments" className="[&_table]:min-w-[860px]">
            <thead><tr>
              <Th>Tournament</Th><Th>Status</Th><Th>Format</Th>
              <Th numeric>Players</Th><Th>Starts</Th><Th numeric>Actions</Th>
            </tr></thead>
            <tbody>
              {list.data.map((t) => {
                const busy = act.isPending && act.variables?.t.id === t.id;
                return (
                  <tr key={t.id} className="align-top">
                    <Td>
                      <p className="font-medium">{t.title}</p>
                      <p className="text-xs text-muted">{t.game.title}{t.winner && <> · won by <span className="text-accent">{t.winner.displayName}</span></>}</p>
                    </Td>
                    <Td><StatusBadge status={t.status} registrationOpen={t.status === "REGISTRATION"} /></Td>
                    <Td className="text-muted">{FORMAT_LABEL[t.format]}</Td>
                    <Td numeric>{t.participantCount}/{t.maxParticipants}</Td>
                    <Td className="whitespace-nowrap text-muted"><LocalTime iso={t.startsAt} /></Td>
                    <Td>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {(t.status === "DRAFT" || t.status === "REGISTRATION") && <Button size="sm" variant="secondary" disabled={busy} onClick={() => { setEditing(t); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edit</Button>}
                        {t.status === "DRAFT" && <Button size="sm" disabled={busy} onClick={() => run(t, "open")}>Open registration</Button>}
                        {t.status === "REGISTRATION" && <Button size="sm" disabled={busy || t.participantCount < 2} title={t.participantCount < 2 ? "Needs at least 2 registered players" : undefined} onClick={() => run(t, "start")}>Start</Button>}
                        {t.status !== "DRAFT" && <Link href={`/tournaments/${t.slug}`} className={buttonClass("ghost", "sm")}>View</Link>}
                        {(t.status === "DRAFT" || t.status === "REGISTRATION" || t.status === "IN_PROGRESS") && <Button size="sm" variant="danger" disabled={busy} onClick={() => run(t, "cancel")}>Cancel</Button>}
                        {(t.status === "DRAFT" || t.status === "CANCELLED") && <Button size="sm" variant="danger" disabled={busy} onClick={() => run(t, "delete")}>Delete</Button>}
                      </div>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
        </Table>
      )}
      <p className="mt-4 text-xs text-muted">Double elimination isn&apos;t offered yet because the server doesn&apos;t support it.</p>
    </div>
  );
}
