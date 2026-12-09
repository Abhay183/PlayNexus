"use client";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import type { DatasetIssue } from "@/league/engine";
import { cn } from "@/lib/format";

const MAX_SHOWN = 60;

/** Errors (block publishing) and warnings (allowed) from the shared validator. */
export function ValidationPanel({ errors, warnings, fileIssues = [], counts, onJump, className }: {
  errors: DatasetIssue[];
  warnings: DatasetIssue[];
  fileIssues?: DatasetIssue[];
  counts?: { teams: number; players: number };
  onJump?: (path: string) => void;
  className?: string;
}) {
  const ok = !errors.length && !fileIssues.length;
  const Item = ({ i, tone }: { i: DatasetIssue; tone: "danger" | "warning" }) => {
    const body = (
      <>
        {tone === "danger" ? <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-danger" aria-hidden /> : <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" aria-hidden />}
        <span className="min-w-0">
          <span className="block break-words">{i.message}</span>
          {i.path && <span className="block font-mono text-[10px] text-muted">{i.path}</span>}
        </span>
      </>
    );
    return (
      <li>
        {onJump && i.path ? (
          <button type="button" onClick={() => onJump(i.path)} className="flex w-full gap-2 rounded-md px-1.5 py-1 text-left hover:bg-white/5">{body}</button>
        ) : <div className="flex gap-2 px-1.5 py-1">{body}</div>}
      </li>
    );
  };
  return (
    <section aria-label="Validation" aria-live="polite" className={cn("rounded-xl border p-3 text-sm", ok ? "border-success/30 bg-success/5" : "border-danger/30 bg-danger/5", className)}>
      <div className="mb-1 flex flex-wrap items-center gap-2 font-semibold">
        {ok ? <CheckCircle2 className="h-4 w-4 text-success" aria-hidden /> : <XCircle className="h-4 w-4 text-danger" aria-hidden />}
        <span>{ok ? "Valid – ready to publish" : `${errors.length + fileIssues.length} error${errors.length + fileIssues.length === 1 ? "" : "s"} to fix before publishing`}</span>
        {warnings.length > 0 && <span className="text-xs font-normal text-warning">· {warnings.length} warning{warnings.length === 1 ? "" : "s"}</span>}
        {counts && <span className="text-xs font-normal text-muted">· {counts.teams} teams, {counts.players} players</span>}
      </div>
      {(fileIssues.length > 0 || errors.length > 0 || warnings.length > 0) && (
        <ul className="max-h-72 space-y-0.5 overflow-y-auto text-xs">
          {fileIssues.slice(0, MAX_SHOWN).map((i, k) => <Item key={`f${k}`} i={i} tone="danger" />)}
          {errors.slice(0, MAX_SHOWN).map((i, k) => <Item key={`e${k}`} i={i} tone="danger" />)}
          {warnings.slice(0, 20).map((i, k) => <Item key={`w${k}`} i={i} tone="warning" />)}
          {errors.length + fileIssues.length > MAX_SHOWN && <li className="px-1.5 text-muted">…and more – fix the ones above first.</li>}
        </ul>
      )}
    </section>
  );
}
