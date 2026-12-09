"use client";
/** Shared bits for the /admin/league dataset screens: notices, status badges, downloads. */
import { Download, FileJson, FileSpreadsheet, Scale } from "lucide-react";
import { csvTemplates, datasetToCsv, LEAGUE_KEYS, PLAYER_COLUMNS, TEAM_COLUMNS, type LeagueDataset } from "@/league/engine";
import type { DatasetStatus } from "@/lib/league-api";
import { Badge } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";

export const RIGHTS_NOTICE =
  "Only publish team names, player names, logos and award names that PlayNexus has the rights to use. Real league, club and player names are usually trademarks or personality rights and need a licence.";

export const PUBLISH_CONFIRM = `New seasons will use this data; existing seasons keep their data.\n\n${RIGHTS_NOTICE}\n\nPublish now?`;

export function RightsNotice() {
  return (
    <div role="note" className="flex gap-2.5 rounded-lg border border-warning/30 bg-warning/10 px-3 py-2.5 text-sm text-warning">
      <Scale className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
      <p>{RIGHTS_NOTICE}</p>
    </div>
  );
}

const STATUS: Record<DatasetStatus, { label: string; tone: "success" | "violet" | "default" }> = {
  PUBLISHED: { label: "Published", tone: "success" },
  DRAFT: { label: "Draft", tone: "violet" },
  ARCHIVED: { label: "Archived", tone: "default" },
};
export function DatasetStatusBadge({ status }: { status: DatasetStatus }) {
  return <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>;
}

/** Triggers a client-side download of text content. */
export function downloadText(filename: string, text: string, mime: string) {
  const url = URL.createObjectURL(new Blob([text], { type: `${mime};charset=utf-8` }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const fileSlug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 40) || "league";

export function exportJson(name: string, version: number, data: LeagueDataset) {
  downloadText(`${fileSlug(name)}-v${version}.json`, JSON.stringify({ name, version, data }, null, 2), "application/json");
}

export function exportCsv(name: string, version: number, data: LeagueDataset) {
  const csv = datasetToCsv(data);
  const base = `${fileSlug(name)}-v${version}`;
  downloadText(`${base}-teams.csv`, csv.teams, "text/csv");
  // Stagger so browsers don't drop the later downloads.
  setTimeout(() => downloadText(`${base}-players.csv`, csv.players, "text/csv"), 250);
  setTimeout(() => downloadText(`${base}-league.csv`, csv.league, "text/csv"), 500);
}

export function ExportButtons({ name, version, data }: { name: string; version: number; data: LeagueDataset }) {
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => exportJson(name, version, data)}><FileJson size={14} /> Export JSON</Button>
      <Button size="sm" variant="secondary" onClick={() => exportCsv(name, version, data)}><FileSpreadsheet size={14} /> Export CSV (3 files)</Button>
    </>
  );
}

export function TemplateButtons() {
  const t = csvTemplates();
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="ghost" onClick={() => downloadText("teams-template.csv", t.teams, "text/csv")}><Download size={14} /> teams.csv template</Button>
      <Button size="sm" variant="ghost" onClick={() => downloadText("players-template.csv", t.players, "text/csv")}><Download size={14} /> players.csv template</Button>
      <Button size="sm" variant="ghost" onClick={() => downloadText("league-template.csv", t.league, "text/csv")}><Download size={14} /> league.csv template</Button>
    </div>
  );
}

/** Documents the CSV format (same columns as export and the templates). */
export function CsvHelp() {
  return (
    <details className="rounded-lg border border-line bg-bg-2/60 p-3 text-xs text-muted">
      <summary className="cursor-pointer text-sm font-medium text-fg">CSV format</summary>
      <div className="mt-2 space-y-2">
        <p>UTF-8, comma-separated, first row = header, standard double-quote escaping. Max 1 MB per file.</p>
        <p><b className="text-fg">teams.csv</b>: <code className="break-all">{TEAM_COLUMNS.join(",")}</code> – id is a lowercase slug (letters, digits, dashes); short is 2–4 letters/digits; colours are #RRGGBB; motto and style (description) may be empty.</p>
        <p><b className="text-fg">players.csv</b>: <code className="break-all">{PLAYER_COLUMNS.join(",")}</code> – role BAT/BOWL/AR/WK; bat and arm R/L; bowl fast/medium/off/leg/orthodox/wrist/none; overseas yes/no; ratings tech/power/field 1–100, skill/control 0–100 (0 only for non-bowlers); short, arm and nation may be empty (short defaults to the surname).</p>
        <p><b className="text-fg">league.csv</b> (optional): <code>key,value</code> rows with keys <code className="break-all">{LEAGUE_KEYS.join(", ")}</code>. Missing keys keep the published values.</p>
        <p>Exported cells that start with = + - @ are prefixed with an apostrophe so spreadsheets don&apos;t run them as formulas; import removes that apostrophe again.</p>
      </div>
    </details>
  );
}
