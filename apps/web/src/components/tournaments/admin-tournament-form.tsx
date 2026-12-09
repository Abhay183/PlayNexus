"use client";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { api } from "@/lib/api";
import { errorText } from "@/lib/admin";
import { FORMAT_LABEL, SELECTABLE_FORMATS, type AdminTournament, type TournamentFormat } from "@/lib/tournaments";
import { Alert, Card, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";

const MAX_BY_FORMAT: Record<string, number> = { SINGLE_ELIMINATION: 64, ROUND_ROBIN: 16 };

/** ISO → value for <input type="datetime-local"> in the admin's local time zone. */
function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);

export function AdminTournamentForm({ tournament, onDone }: { tournament: AdminTournament | null; onDone: () => void }) {
  const qc = useQueryClient();
  const games = useQuery({ queryKey: ["admin", "tournament-games"], queryFn: () => api<{ slug: string; title: string }[]>("/admin/tournaments/games"), staleTime: 300_000 });
  const [form, setForm] = useState(() => ({
    title: tournament?.title ?? "",
    description: tournament?.description ?? "",
    rules: tournament?.rules ?? "",
    gameSlug: tournament?.game.slug ?? "",
    format: (tournament?.format ?? "SINGLE_ELIMINATION") as TournamentFormat,
    maxParticipants: String(tournament?.maxParticipants ?? 8),
    startsAt: toLocalInput(tournament?.startsAt ?? null),
    registrationClosesAt: toLocalInput(tournament?.registrationClosesAt ?? null),
  }));
  const [msg, setMsg] = useState<string | null>(null);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));
  const max = MAX_BY_FORMAT[form.format] ?? 64;

  const save = useMutation({
    mutationFn: () => {
      const n = Number(form.maxParticipants);
      if (!form.gameSlug) throw new Error("Pick a game");
      if (!Number.isInteger(n) || n < 2 || n > max) throw new Error(`Max players must be between 2 and ${max} for ${FORMAT_LABEL[form.format].toLowerCase()}`);
      if (!form.startsAt) throw new Error("Pick a start time");
      const body = {
        title: form.title, description: form.description, rules: form.rules, gameSlug: form.gameSlug, format: form.format,
        maxParticipants: n, startsAt: fromLocalInput(form.startsAt), registrationClosesAt: fromLocalInput(form.registrationClosesAt),
      };
      return tournament ? api(`/admin/tournaments/${tournament.id}`, { method: "PATCH", json: body }) : api("/admin/tournaments", { json: body });
    },
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ["admin", "tournaments"] }); onDone(); },
    onError: (e) => setMsg(errorText(e)),
  });

  return (
    <Card className="p-5">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-display text-lg font-bold">{tournament ? `Edit “${tournament.title}”` : "New tournament"}</h2>
        <Button variant="ghost" size="icon" onClick={onDone} aria-label="Close form"><X size={18} /></Button>
      </div>
      <form className="grid gap-4 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); setMsg(null); save.mutate(); }}>
        <div className="md:col-span-2"><Field label="Title" htmlFor="t-title"><Input id="t-title" required minLength={3} maxLength={80} value={form.title} onChange={(e) => set("title", e.target.value)} /></Field></div>
        <Field label="Game" htmlFor="t-game" hint="Only games with live head-to-head play can host tournaments.">
          <Select id="t-game" required value={form.gameSlug} onChange={(e) => set("gameSlug", e.target.value)}>
            <option value="" disabled>{games.isLoading ? "Loading games…" : "Choose a game"}</option>
            {games.data?.map((g) => <option key={g.slug} value={g.slug}>{g.title}</option>)}
          </Select>
        </Field>
        <Field label="Format" htmlFor="t-format" hint={form.format === "ROUND_ROBIN" ? "Everyone plays everyone once (win 3 / draw 1 / loss 0), up to 16 players." : "Knockout with random seeding; byes go to top seeds. Up to 64 players."}>
          <Select id="t-format" value={form.format} onChange={(e) => set("format", e.target.value as TournamentFormat)}>
            {SELECTABLE_FORMATS.map((f) => <option key={f} value={f}>{FORMAT_LABEL[f]}</option>)}
          </Select>
        </Field>
        <Field label="Max players" htmlFor="t-max"><Input id="t-max" type="number" min={2} max={max} required value={form.maxParticipants} onChange={(e) => set("maxParticipants", e.target.value)} /></Field>
        <Field label="Scheduled start" htmlFor="t-start" hint="Shown to players. You start the tournament manually."><Input id="t-start" type="datetime-local" required value={form.startsAt} onChange={(e) => set("startsAt", e.target.value)} /></Field>
        <Field label="Registration closes (optional)" htmlFor="t-close" hint="Leave empty to keep it open until you start."><Input id="t-close" type="datetime-local" value={form.registrationClosesAt} onChange={(e) => set("registrationClosesAt", e.target.value)} /></Field>
        <div className="md:col-span-2"><Field label="Description" htmlFor="t-desc"><Textarea id="t-desc" required minLength={10} maxLength={2000} value={form.description} onChange={(e) => set("description", e.target.value)} /></Field></div>
        <div className="md:col-span-2"><Field label="Rules" htmlFor="t-rules" hint="Fair-play basics (server-decided results, forfeits, draws) are listed automatically."><Textarea id="t-rules" required minLength={10} maxLength={4000} value={form.rules} onChange={(e) => set("rules", e.target.value)} /></Field></div>
        {msg && <div className="md:col-span-2"><Alert>{msg}</Alert></div>}
        <div className="flex gap-2 md:col-span-2">
          <Button type="submit" loading={save.isPending}>{tournament ? "Save changes" : "Create draft"}</Button>
          <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}
