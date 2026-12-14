"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Upload } from "lucide-react";
import { DATASET_LIMITS, datasetFromCsv, validateDataset, type DatasetIssue } from "@/league/engine";
import { adminLeagueApi, leagueApi } from "@/lib/league-api";
import { errorText } from "@/lib/admin";
import { Alert, Card, Field, Input } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/format";
import { CsvHelp, RightsNotice, TemplateButtons } from "./shared";
import { ValidationPanel } from "./validation-panel";

type Slot = "json" | "teams" | "players" | "league";
interface Loaded { file: File; text: string }
interface Preview { fileIssues: DatasetIssue[]; errors: DatasetIssue[]; warnings: DatasetIssue[]; counts: { teams: number; players: number } | null }

/** Reads a chosen file as text with the 1 MB limit. */
async function readFile(f: File): Promise<string> {
  if (f.size > DATASET_LIMITS.maxBytes) throw new Error(`${f.name} is larger than 1 MB`);
  return f.text();
}

/**
 * Import JSON or CSV into a NEW draft. Files are parsed + validated in the browser with the shared
 * engine functions first (the report is shown before anything is saved); the server re-parses and
 * re-validates on upload.
 */
export function ImportPanel({ onClose }: { onClose: () => void }) {
  const router = useRouter();
  const qc = useQueryClient();
  const meta = useQuery({ queryKey: ["league", "meta"], queryFn: leagueApi.meta, staleTime: 60_000 });
  const [format, setFormat] = useState<"json" | "csv">("csv");
  const [files, setFiles] = useState<Partial<Record<Slot, Loaded>>>({});
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const pick = async (slot: Slot, f: File | undefined) => {
    setErr(null);
    if (!f) { setFiles((x) => ({ ...x, [slot]: undefined })); return; }
    try {
      const text = await readFile(f);
      setFiles((x) => ({ ...x, [slot]: { file: f, text } }));
    } catch (e) {
      setErr(errorText(e));
    }
  };

  let preview: Preview | null = null;
  if (format === "json" && files.json) {
    try {
      const parsed = JSON.parse(files.json.text) as Record<string, unknown>;
      const raw = parsed && typeof parsed === "object" && "data" in parsed && !("teams" in parsed) ? parsed.data : parsed;
      const v = validateDataset(raw);
      const r = raw as { teams?: unknown[]; players?: unknown[] } | null;
      preview = { fileIssues: [], errors: v.errors, warnings: v.warnings, counts: { teams: Array.isArray(r?.teams) ? r.teams.length : 0, players: Array.isArray(r?.players) ? r.players.length : 0 } };
    } catch {
      preview = { fileIssues: [{ path: "json", message: "The JSON file could not be parsed" }], errors: [], warnings: [], counts: null };
    }
  } else if (format === "csv" && files.teams && files.players && meta.data) {
    const r = datasetFromCsv({ teams: files.teams.text, players: files.players.text, league: files.league?.text ?? null }, meta.data.dataset.data);
    if (!r.raw) preview = { fileIssues: r.errors, errors: [], warnings: [], counts: null };
    else {
      const v = validateDataset(r.raw);
      const raw = r.raw as { teams: unknown[]; players: unknown[] };
      preview = { fileIssues: r.errors, errors: v.errors, warnings: v.warnings, counts: { teams: raw.teams.length, players: raw.players.length } };
    }
  }
  // Unreadable files (bad JSON / CSV structure) can't become a draft; field errors can be fixed in the editor.
  const blocking = !!preview && (!preview.counts || preview.fileIssues.some((i) => /csv$|^json$/.test(i.path)));

  const save = useMutation({
    mutationFn: () => adminLeagueApi.importDraft({
      format, name: name.trim() || undefined,
      files: format === "json" ? { json: files.json?.file } : { teams: files.teams?.file, players: files.players?.file, league: files.league?.file },
    }),
    onSuccess: (d) => {
      qc.invalidateQueries({ queryKey: ["admin", "league"] });
      router.push(`/admin/league/${d.id}`);
    },
    onError: (e) => setErr(errorText(e)),
  });

  const fileInput = (slot: Slot, label: string, accept: string, hint?: string) => (
    <Field key={slot} label={label} htmlFor={`imp-${slot}`} hint={files[slot] ? `${files[slot]!.file.name} · ${(files[slot]!.file.size / 1024).toFixed(1)} KB` : hint}>
      <input id={`imp-${slot}`} type="file" accept={accept} onChange={(e) => pick(slot, e.target.files?.[0])}
        className="block w-full text-sm text-muted file:mr-3 file:rounded-md file:border file:border-line file:bg-card file:px-3 file:py-2 file:text-sm file:font-semibold file:text-fg hover:file:border-accent/50" />
    </Field>
  );

  return (
    <Card className="space-y-4 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">Import into a new draft</h2>
        <div role="radiogroup" aria-label="Import format" className="inline-flex rounded-md border border-line p-0.5 text-sm">
          {(["csv", "json"] as const).map((f) => (
            <button key={f} type="button" role="radio" aria-checked={format === f} onClick={() => { setFormat(f); setFiles({}); setErr(null); }}
              className={cn("rounded-md px-3 py-1.5 font-semibold", format === f ? "bg-accent-soft text-fg" : "text-muted hover:text-fg")}>{f.toUpperCase()}</button>
          ))}
        </div>
      </div>
      <RightsNotice />
      <p className="text-sm text-muted">Imports always create a new <b className="text-fg">draft</b> – nothing is published until you review it and press Publish.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Draft name (optional)" htmlFor="imp-name"><Input id="imp-name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} placeholder="e.g. Licensed data 2027" /></Field>
        {format === "json" ? (
          fileInput("json", "Dataset JSON", ".json,application/json", "An exported dataset (with or without the {name, version, data} envelope)")
        ) : (
          <>
            {fileInput("teams", "teams.csv (required)", ".csv,text/csv")}
            {fileInput("players", "players.csv (required)", ".csv,text/csv")}
            {fileInput("league", "league.csv (optional)", ".csv,text/csv", "Missing → league and award names of the published version")}
          </>
        )}
      </div>
      {format === "csv" && <><TemplateButtons /><CsvHelp /></>}
      {err && <Alert>{err}</Alert>}
      {preview ? (
        <ValidationPanel errors={preview.errors} warnings={preview.warnings} fileIssues={preview.fileIssues} counts={preview.counts ?? undefined} />
      ) : (
        <p className="text-sm text-muted">{format === "csv" ? "Choose teams.csv and players.csv to see the validation report." : "Choose a JSON file to see the validation report."}</p>
      )}
      {preview && !blocking && preview.errors.length + preview.fileIssues.length > 0 && (
        <p className="text-xs text-muted">You can still save this as a draft and fix the errors in the editor – a draft with errors can&apos;t be published.</p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button disabled={!preview || blocking || save.isPending} loading={save.isPending} onClick={() => { setErr(null); save.mutate(); }}><Upload size={16} /> Create draft from import</Button>
      </div>
    </Card>
  );
}
