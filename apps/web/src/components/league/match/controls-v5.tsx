"use client";
/**
 * Engine v5 batting extras: footwork before the shot (Stay / Down the track / Back / Across) and the running call
 * (No run / Run / Push for an extra). Both are sticky – they stay as chosen for the next balls until changed – and
 * work with auto-shot and manual batting. Shown only for v5 matches (the match centre checks state.v).
 */
import type { Footwork, RunCall } from "@/league/engine";
import { cn } from "@/lib/format";
import { GroupLabel, Segmented } from "./match-ui";

export const FOOTWORK: { id: Footwork; label: string; short: string; key: string; note: string }[] = [
  { id: "stay", label: "Stay", short: "Stay", key: "Q", note: "Play from the crease" },
  { id: "advance", label: "Down the track", short: "Down", key: "W", note: "Turns a length ball into a half-volley – stumping risk if you miss (esp. vs spin)" },
  { id: "back", label: "Back", short: "Back", key: "E", note: "Deep in the crease: more time for cut / pull – yorkers get dangerous" },
  { id: "across", label: "Across", short: "Across", key: "D", note: "Across to off: work off-line balls to leg – LBW risk up" },
];
export const RUN_CALLS: { id: RunCall; label: string; short: string; key: string; note: string }[] = [
  { id: "none", label: "No run", short: "No run", key: "Z", note: "Boundaries only – no run-out risk" },
  { id: "normal", label: "Run", short: "Run", key: "X", note: "Take what's there" },
  { id: "push", label: "Push for extra", short: "Push", key: "V", note: "Look for the extra run – run-out risk" },
];
export const FOOT_KEYS: Record<string, Footwork> = Object.fromEntries(FOOTWORK.map((f) => [f.key.toLowerCase(), f.id]));
export const RUN_KEYS: Record<string, RunCall> = Object.fromEntries(RUN_CALLS.map((r) => [r.key.toLowerCase(), r.id]));
export const footLabel = (f: Footwork) => FOOTWORK.find((x) => x.id === f)?.label ?? f;
export const runLabel = (r: RunCall) => RUN_CALLS.find((x) => x.id === r)?.label ?? r;

/**
 * `bar`: the compact copy inside the phone bar (portrait phones while the ball is coming) – one row, two groups.
 * Otherwise the dock version with group labels and a one-line note.
 */
export function FootRunControls({ foot, run, onFoot, onRun, disabled, bar }: {
  foot: Footwork; run: RunCall; onFoot: (f: Footwork) => void; onRun: (r: RunCall) => void; disabled?: boolean; bar?: boolean;
}) {
  if (bar) {
    const btn = (on: boolean) => cn("h-10 min-w-0 rounded-md px-1 text-[12px] font-semibold touch-manipulation disabled:opacity-40", on ? "bg-accent text-accent-ink" : "text-white/70 active:bg-white/10");
    return (
      <div className="grid grid-cols-[4fr_3fr] gap-1.5" data-testid="phone-footrun">
        <div role="radiogroup" aria-label="Footwork" className="grid grid-cols-4 gap-0.5 rounded-md border border-white/10 bg-black/30 p-0.5">
          {FOOTWORK.map((f) => <button key={f.id} type="button" role="radio" aria-checked={foot === f.id} aria-label={f.label} disabled={disabled} onClick={() => onFoot(f.id)} className={btn(foot === f.id)}>{f.short}</button>)}
        </div>
        <div role="radiogroup" aria-label="Running call" className="grid grid-cols-3 gap-0.5 rounded-md border border-white/10 bg-black/30 p-0.5">
          {RUN_CALLS.map((r) => <button key={r.id} type="button" role="radio" aria-checked={run === r.id} aria-label={r.label} disabled={disabled} onClick={() => onRun(r.id)} className={btn(run === r.id)}>{r.id === "none" ? "No" : r.short}</button>)}
        </div>
      </div>
    );
  }
  const fNote = FOOTWORK.find((f) => f.id === foot)?.note;
  const rNote = RUN_CALLS.find((r) => r.id === run)?.note;
  return (
    <div className="space-y-2 [@media(orientation:landscape)_and_(max-height:520px)]:space-y-1" data-testid="footrun">
      <div>
        <GroupLabel keys="Q W E D">Footwork</GroupLabel>
        <Segmented label="Footwork" value={foot} onChange={onFoot} disabled={disabled} size="sm" cols="grid-cols-4"
          options={FOOTWORK.map((f) => ({ id: f.id, label: f.short === "Down" ? "Down track" : f.short, kbd: f.key, title: `${f.label} (${f.key}) – ${f.note}` }))} />
      </div>
      <div>
        <GroupLabel keys="Z X V">Running</GroupLabel>
        <Segmented label="Running call" value={run} onChange={onRun} disabled={disabled} size="sm" cols="grid-cols-3"
          options={RUN_CALLS.map((r) => ({ id: r.id, label: r.short, kbd: r.key, title: `${r.label} (${r.key}) – ${r.note}` }))} />
      </div>
      <p className="truncate px-0.5 text-[11px] leading-4 text-muted max-sm:hidden [@media(orientation:landscape)_and_(max-height:520px)]:hidden" aria-live="polite" title={`${fNote} · ${rNote}`}>
        {foot !== "stay" || run !== "normal" ? <><b className="font-semibold text-fg">{footLabel(foot)}</b> · {fNote}{run !== "normal" && <> · <b className="font-semibold text-fg">{runLabel(run)}</b></>}</> : "Footwork and running call stay as set for the next balls."}
      </p>
    </div>
  );
}
