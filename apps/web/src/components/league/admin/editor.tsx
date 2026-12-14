"use client";
import Link from "next/link";
import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Archive, CopyPlus, Rocket, Save, Trash2 } from "lucide-react";
import { validateDataset, type LeagueDataset } from "@/league/engine";
import { adminLeagueApi, type DatasetDetail } from "@/lib/league-api";
import { errorText } from "@/lib/admin";
import { Alert, Card, EmptyState, Field, Input, Skeleton, Textarea } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { LeagueSection, SquadsSection, TeamsSection, type SetData } from "./editor-sections";
import { CsvHelp, DatasetStatusBadge, ExportButtons, PUBLISH_CONFIRM, RightsNotice } from "./shared";
import { ValidationPanel } from "./validation-panel";

type Tab = "league" | "teams" | "squads";
const TABS: { id: Tab; label: string }[] = [{ id: "league", label: "League & awards" }, { id: "teams", label: "Teams" }, { id: "squads", label: "Squads" }];

type Msg = { tone: "success" | "danger"; text: string } | null;

export function DatasetEditor({ id }: { id: string }) {
  // Lives here (not in the form) so the confirmation survives the remount after publish / archive.
  const [msg, setMsg] = useState<Msg>(null);
  const q = useQuery({ queryKey: ["admin", "league", "dataset", id], queryFn: () => adminLeagueApi.get(id) });
  if (q.isLoading) return <div className="space-y-4"><Skeleton className="h-24" /><Skeleton className="h-96" /></div>;
  if (q.error || !q.data) {
    return <EmptyState mascot="lost" title="Dataset not found" description={q.error ? errorText(q.error) : undefined} action={<Link href="/admin/league" className="text-sm font-semibold text-accent hover:underline">Back to league data</Link>} />;
  }
  // Remount the form when the status changes (e.g. after publish). Not on every save: the form already
  // holds the saved data, and remounting would drop the "Draft saved" confirmation.
  return <EditorForm key={`${q.data.id}:${q.data.status}`} initial={q.data} msg={msg} setMsg={setMsg} />;
}

function EditorForm({ initial, msg, setMsg }: { initial: DatasetDetail; msg: Msg; setMsg: (m: Msg) => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const readOnly = initial.status !== "DRAFT";
  const [data, setDataState] = useState<LeagueDataset>(initial.data);
  const [name, setName] = useState(initial.name);
  const [notes, setNotes] = useState(initial.notes ?? "");
  const [dirty, setDirty] = useState(false);
  const [tab, setTab] = useState<Tab>("league");
  const [squadTeam, setSquadTeam] = useState(initial.data.teams[0]?.id ?? "");
  const originalTeamIds = useMemo(() => new Set(initial.data.teams.map((t) => t.id)), [initial]);
  const originalPlayerIds = useMemo(() => new Set(initial.data.players.map((p) => p.id)), [initial]);

  const set: SetData = (fn) => { if (readOnly) return; setDataState(fn); setDirty(true); };
  const deferred = useDeferredValue(data);
  const v = useMemo(() => validateDataset(deferred), [deferred]);

  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  const refresh = (d: DatasetDetail) => {
    qc.setQueryData(["admin", "league", "dataset", d.id], d);
    qc.invalidateQueries({ queryKey: ["admin", "league", "datasets"] });
  };
  const save = useMutation({
    mutationFn: () => adminLeagueApi.saveDraft(initial.id, { data, name: name.trim(), notes }),
    onSuccess: (d) => { setDirty(false); setMsg({ tone: "success", text: `Draft saved${d.validation.ok ? " – valid and ready to publish." : ` – ${d.validation.errors.length} validation error(s) left.`}` }); refresh(d); },
    onError: (e) => setMsg({ tone: "danger", text: errorText(e) }),
  });
  const action = useMutation({
    mutationFn: async (a: "publish" | "archive" | "delete" | "draft") => {
      if (a === "publish") {
        if (dirty) await adminLeagueApi.saveDraft(initial.id, { data, name: name.trim(), notes });
        return adminLeagueApi.publish(initial.id);
      }
      if (a === "archive") return adminLeagueApi.archive(initial.id);
      if (a === "draft") return adminLeagueApi.createDraft({ fromId: initial.id });
      return adminLeagueApi.remove(initial.id);
    },
    onSuccess: (res, a) => {
      setDirty(false);
      qc.invalidateQueries({ queryKey: ["admin", "league"] });
      qc.invalidateQueries({ queryKey: ["league"] });
      if (a === "delete") { router.push("/admin/league"); return; }
      if (a === "draft" && res && "id" in res) { router.push(`/admin/league/${res.id}`); return; }
      setMsg({ tone: "success", text: a === "publish" ? "Published – new seasons and exhibitions use this version now. Existing seasons keep their data." : "Archived – this version is read-only now." });
    },
    onError: (e) => setMsg({ tone: "danger", text: errorText(e) }),
  });
  const run = (a: "publish" | "archive" | "delete" | "draft") => {
    const c = a === "publish" ? PUBLISH_CONFIRM : a === "delete" ? `Delete v${initial.version} “${initial.name}” permanently?` : a === "archive" ? "Archive this draft? It becomes read-only." : null;
    if (a === "draft" && dirty && !window.confirm("You have unsaved changes – the new draft copies the last saved version. Continue?")) return;
    if (c && !window.confirm(c)) return;
    setMsg(null);
    action.mutate(a);
  };

  /** Jump from a validation issue to its field / row. */
  const jump = (path: string) => {
    const t = /^teams\[(\d+)\]/.exec(path);
    const p = /^players\[(\d+)\]/.exec(path);
    let target = "";
    if (t) { setTab("teams"); target = `team-${t[1]}`; }
    else if (p) { const pl = data.players[Number(p[1])]; if (pl) setSquadTeam(pl.teamId); setTab("squads"); target = `player-${p[1]}`; }
    else if (path.startsWith("teams")) setTab("teams");
    else if (path.startsWith("players")) setTab("squads");
    else { setTab("league"); target = path.startsWith("awards.") ? `sec-awards-${path.split(".")[1]}` : path.startsWith("awards") ? "sec-awards" : "sec-league"; }
    if (target) setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
  };

  const busy = save.isPending || action.isPending;
  return (
    <div>
      <Link href="/admin/league" className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-fg"><ArrowLeft className="h-4 w-4" /> All versions</Link>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2"><h1 className="font-display text-[2.25rem] font-bold leading-none">v{initial.version} · {initial.name}</h1><DatasetStatusBadge status={initial.status} /></div>
          <p className="mt-1 text-sm text-muted">
            {initial.seasons} season{initial.seasons === 1 ? "" : "s"} use this version{initial.createdBy ? ` · created by ${initial.createdBy}` : ""}
            {readOnly ? " · read-only (published and archived versions never change)" : dirty ? " · unsaved changes" : ""}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!readOnly && <Button disabled={busy || !dirty} loading={save.isPending} onClick={() => { setMsg(null); save.mutate(); }}><Save size={16} /> Save draft</Button>}
          {initial.status !== "PUBLISHED" && (
            <Button variant={readOnly ? "primary" : "outline"} disabled={busy || !v.ok} title={!v.ok ? "Fix validation errors first" : undefined} onClick={() => run("publish")}>
              <Rocket size={16} /> {initial.status === "ARCHIVED" ? "Re-publish" : "Publish"}
            </Button>
          )}
          <Button variant="secondary" disabled={busy} onClick={() => run("draft")}><CopyPlus size={16} /> New draft from this</Button>
          {initial.status === "DRAFT" && <Button variant="ghost" disabled={busy} onClick={() => run("archive")}><Archive size={16} /> Archive</Button>}
          {initial.status !== "PUBLISHED" && <Button variant="danger" disabled={busy || initial.seasons > 0} title={initial.seasons > 0 ? "Seasons use this version" : undefined} onClick={() => run("delete")}><Trash2 size={16} /> Delete</Button>}
        </div>
      </div>
      {msg && <div className="mb-4"><Alert tone={msg.tone}>{msg.text}</Alert></div>}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="min-w-0 space-y-4">
          {!readOnly && (
            <Card className="grid gap-3 p-4 sm:grid-cols-2">
              <Field label="Version name" htmlFor="ds-name" hint="Admin-only label"><Input id="ds-name" value={name} maxLength={80} onChange={(e) => { setName(e.target.value); setDirty(true); }} /></Field>
              <Field label="Notes" htmlFor="ds-notes" hint="Optional, e.g. licence reference"><Textarea id="ds-notes" value={notes} maxLength={1000} className="min-h-11" onChange={(e) => { setNotes(e.target.value); setDirty(true); }} /></Field>
            </Card>
          )}
          {readOnly && initial.notes && <p className="text-sm text-muted">Notes: {initial.notes}</p>}
          <div role="tablist" aria-label="Dataset sections" className="no-scrollbar flex gap-1 overflow-x-auto border-b border-line">
            {TABS.map((t) => (
              <button key={t.id} role="tab" type="button" aria-selected={tab === t.id} aria-controls={`panel-${t.id}`} id={`tab-${t.id}`} onClick={() => setTab(t.id)}
                className={cn("-mb-px shrink-0 border-b-2 px-3 py-2 text-sm font-semibold", tab === t.id ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg")}>
                {t.label}{t.id === "teams" ? ` (${data.teams.length})` : t.id === "squads" ? ` (${data.players.length})` : ""}
              </button>
            ))}
          </div>
          <Card className="p-3 sm:p-5">
            <fieldset disabled={readOnly} id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} className="min-w-0">
              {tab === "league" && <LeagueSection data={data} set={set} />}
              {tab === "teams" && <TeamsSection data={data} set={set} originalTeamIds={originalTeamIds} readOnly={readOnly} />}
              {tab === "squads" && <SquadsSection data={data} set={set} teamId={squadTeam} setTeamId={setSquadTeam} originalPlayerIds={originalPlayerIds} readOnly={readOnly} />}
            </fieldset>
          </Card>
        </div>
        <aside className="space-y-4 xl:sticky xl:top-24 xl:self-start">
          <ValidationPanel errors={v.errors} warnings={v.warnings} counts={{ teams: data.teams.length, players: data.players.length }} onJump={jump} />
          <Card className="space-y-2 p-3">
            <h2 className="text-sm font-semibold">Export this version</h2>
            <div className="flex flex-wrap gap-2"><ExportButtons name={name || initial.name} version={initial.version} data={data} /></div>
            {dirty && <p className="text-xs text-muted">Exports include your unsaved edits.</p>}
            <CsvHelp />
          </Card>
          <RightsNotice />
        </aside>
      </div>
    </div>
  );
}
