"use client";
/** Shared season / exhibition options (engine v3): overs presets + custom, conditions, points rule. */
import { useState, type ReactNode } from "react";
import {
  DEFAULT_POINTS_RULE, MAX_OVERS, MIN_OVERS, PITCH_LABELS, PITCH_NOTES, PITCHES, validatePointsRule, WEATHER_LABELS, WEATHER_NOTES, WEATHERS,
  type Conditions, type Overs,
} from "@/league/engine";
import type { ConditionsMode, TieRule } from "@/lib/league-api";
import { cn } from "@/lib/format";

const tile = (on: boolean) => cn("rounded-md border p-3 text-left transition-colors", on ? "border-accent bg-accent-soft" : "border-line bg-card hover:border-line-strong hover:bg-card-hover");
const seg = (on: boolean) => cn("rounded border px-3 py-2 text-sm font-semibold transition-colors duration-150 pointer-coarse:min-h-11", on ? "border-accent bg-accent-soft text-accent" : "border-line bg-bg-2 text-muted hover:border-line-strong hover:text-fg");

/** Presets (2 / 5 / 10 / 20 / 50) plus a custom 1–50 field. */
export function OversPicker({ value, onChange, presets, render, compact }: {
  value: Overs; onChange: (o: Overs) => void; presets: readonly Overs[]; render?: (o: Overs) => ReactNode; compact?: boolean;
}) {
  const [custom, setCustom] = useState(presets.includes(value) ? "" : String(value));
  const isCustom = !presets.includes(value);
  const n = Number(custom);
  const customErr = custom !== "" && (!Number.isInteger(n) || n < MIN_OVERS || n > MAX_OVERS) ? `Enter a whole number from ${MIN_OVERS} to ${MAX_OVERS}` : null;
  return (
    <div className="space-y-3">
      <div className={cn(compact ? "flex flex-wrap gap-2" : "grid gap-3 sm:grid-cols-3 lg:grid-cols-5")} role="radiogroup" aria-label="Overs">
        {presets.map((o) => (
          <button key={o} role="radio" aria-checked={value === o} onClick={() => { setCustom(""); onChange(o); }} className={compact ? seg(value === o) : tile(value === o)}>
            {compact ? `${o} overs` : <><div className="font-display text-2xl font-bold">{o} <span className="text-sm font-semibold text-muted">overs{o === 20 ? " · T20" : o === 50 ? " · ODI" : ""}</span></div>{render?.(o)}</>}
          </button>
        ))}
      </div>
      <label className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted">Custom:</span>
        <input
          type="number" inputMode="numeric" min={MIN_OVERS} max={MAX_OVERS} step={1} value={custom} placeholder={`${MIN_OVERS}–${MAX_OVERS}`}
          onChange={(e) => { setCustom(e.target.value); const v = Number(e.target.value); if (Number.isInteger(v) && v >= MIN_OVERS && v <= MAX_OVERS) onChange(v); }}
          aria-invalid={!!customErr} aria-describedby="overs-custom-help"
          className={cn("w-24 rounded-md border bg-bg-2 px-2 py-1.5 tabular-nums", isCustom ? "border-accent" : "border-line")}
        />
        <span id="overs-custom-help" className={cn("text-xs", customErr ? "text-danger" : "text-muted")}>{customErr ?? `overs per side (${MIN_OVERS}–${MAX_OVERS}); bowlers get ⌈overs ÷ 5⌉ overs each`}</span>
      </label>
      {isCustom && render && <div className="rounded-md border border-line bg-card p-3 text-sm">{value} overs: {render(value)}</div>}
    </div>
  );
}

/** Random per match (deterministic from the match seed) or one fixed pitch + weather for every match. */
export function ConditionsPicker({ mode, onMode, value, onChange }: { mode: ConditionsMode; onMode: (m: ConditionsMode) => void; value: Conditions; onChange: (c: Conditions) => void }) {
  return (
    <div>
      <h2 className="mb-1 font-display text-[1.375rem] font-semibold leading-tight">Pitch & weather</h2>
      <p className="mb-3 text-sm text-muted">Shown on the toss screen and the scoreboard. Effects are modest: seam on green pitches and under cloud, turn on dry pitches, dew late in a humid night chase.</p>
      <div className="mb-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Conditions mode">
        <button role="radio" aria-checked={mode === "RANDOM"} onClick={() => onMode("RANDOM")} className={seg(mode === "RANDOM")}>Random per match</button>
        <button role="radio" aria-checked={mode === "FIXED"} onClick={() => onMode("FIXED")} className={seg(mode === "FIXED")}>Fixed</button>
      </div>
      {mode === "FIXED" && (
        <div className="space-y-3 rounded-md border border-line bg-card p-3">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Pitch">
            {PITCHES.map((p) => <button key={p} role="radio" aria-checked={value.pitch === p} onClick={() => onChange({ ...value, pitch: p })} className={seg(value.pitch === p)} title={PITCH_NOTES[p]}>{PITCH_LABELS[p]}</button>)}
          </div>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Weather">
            {WEATHERS.map((w) => <button key={w} role="radio" aria-checked={value.weather === w} onClick={() => onChange({ ...value, weather: w })} className={seg(value.weather === w)} title={WEATHER_NOTES[w]}>{WEATHER_LABELS[w]}</button>)}
            <label className="ml-1 flex items-center gap-1.5 text-sm text-muted"><input type="checkbox" checked={value.night} onChange={(e) => onChange({ ...value, night: e.target.checked })} className="accent-[var(--color-accent)]" /> Night match</label>
          </div>
          <p className="text-xs text-muted">{PITCH_NOTES[value.pitch]} {WEATHER_NOTES[value.weather]}</p>
        </div>
      )}
    </div>
  );
}

const NUM = "w-16 rounded-md border border-line bg-bg-2 px-2 py-1.5 text-center tabular-nums";

/** Points rule (defaults win 2 · tie 1 · loss 0) + what a level league match means. */
export function PointsRulePicker({ value, onChange, tieRule, onTieRule }: {
  value: { win: number; tie: number; loss: number }; onChange: (v: { win: number; tie: number; loss: number }) => void; tieRule: TieRule; onTieRule: (t: TieRule) => void;
}) {
  const err = validatePointsRule({ ...value, noResult: DEFAULT_POINTS_RULE.noResult });
  const field = (k: "win" | "tie" | "loss", label: string) => (
    <label className="flex items-center gap-2 text-sm">
      <span className="w-10 text-muted">{label}</span>
      <input type="number" inputMode="numeric" min={0} max={10} step={1} value={value[k]} onChange={(e) => onChange({ ...value, [k]: Math.max(0, Math.min(10, Math.round(Number(e.target.value) || 0))) })} className={NUM} aria-label={`Points for a ${label.toLowerCase()}`} />
    </label>
  );
  return (
    <div>
      <h2 className="mb-1 font-display text-[1.375rem] font-semibold leading-tight">Points table</h2>
      <p className="mb-3 text-sm text-muted">Defaults: win {DEFAULT_POINTS_RULE.win}, tie {DEFAULT_POINTS_RULE.tie}, loss {DEFAULT_POINTS_RULE.loss}. There&apos;s no rain in the NPL, so a no-result can&apos;t happen and the table has no NR column.</p>
      <div className="flex flex-wrap items-center gap-4">
        {field("win", "Win")}{field("tie", "Tie")}{field("loss", "Loss")}
        <button type="button" onClick={() => onChange({ win: DEFAULT_POINTS_RULE.win, tie: DEFAULT_POINTS_RULE.tie, loss: DEFAULT_POINTS_RULE.loss })} className="text-xs font-semibold text-accent hover:underline">Reset defaults</button>
      </div>
      {err && <p className="mt-2 text-xs text-danger" role="alert">{err}</p>}
      <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Tied league matches">
        <button role="radio" aria-checked={tieRule === "SUPER_OVER"} onClick={() => onTieRule("SUPER_OVER")} className={seg(tieRule === "SUPER_OVER")}>Ties: Super Over decides</button>
        <button role="radio" aria-checked={tieRule === "SHARED"} onClick={() => onTieRule("SHARED")} className={seg(tieRule === "SHARED")}>Ties: share the points</button>
      </div>
      <p className="mt-1 text-xs text-muted">{tieRule === "SUPER_OVER" ? "A level league match goes to a Super Over; the winner gets the win points (it still counts in the T column)." : `A level league match ends tied and both teams get ${value.tie} point${value.tie === 1 ? "" : "s"}. Playoff ties always go to a Super Over.`}</p>
    </div>
  );
}
