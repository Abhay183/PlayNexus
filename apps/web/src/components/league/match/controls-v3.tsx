"use client";
/**
 * Engine v3 match controls: shot wheel (7 strokes), bowling plan (length / pace / variation / line),
 * field presets with an original SVG field diagram, match conditions and the Beginner timing guide.
 * Older (v1 / v2) matches keep the classic controls in controls.tsx.
 */
import { useEffect, useState } from "react";
import { CloudSun, Droplets, Moon, Sun } from "lucide-react";
import {
  BOWL_LENGTH_LABELS, conditionsLabel, dewActive, FIELD_LABELS, FIELD_NOTES, FIELD_PRESETS, FIXED_DIRECTION, fieldPositions, maxOutfielders, PACE_BAND_LABELS,
  PITCH_NOTES, PRESET_OUT, SHOT_LABELS, VARIATION_LABELS, WEATHER_NOTES,
  type BowlLength, type Conditions, type Direction, type FieldPreset, type Hand, type InputLine, type InningsState, type PaceBand, type Shot, type Variation,
} from "@/league/engine";
import { cn } from "@/lib/format";
import { BatDock, lineOrder, SkillMeter, type BatPhase } from "./controls";
import { collapseOnPhone, DockAction, GroupLabel, PickSummary, PlanSummary, Segmented } from "./match-ui";

const seg = (on: boolean) => cn("rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors touch-manipulation disabled:opacity-40", on ? "bg-violet text-white" : "bg-bg-2 text-muted hover:text-fg");

/* ------------------------------------------------------------------ batting */

export const SHOTS_V3: { id: Shot; hint: string; key: string }[] = [
  { id: "defend", hint: "Safe – yorkers, good length", key: "1" },
  { id: "ground", hint: "Work it for ones and twos", key: "2" },
  { id: "drive", hint: "Full balls, through the V", key: "3" },
  { id: "loft", hint: "Full / short – big hit, risky", key: "4" },
  { id: "cut", hint: "Short & wide outside off", key: "5" },
  { id: "pull", hint: "Short, at the body", key: "6" },
  { id: "sweep", hint: "Full spin on the stumps", key: "7" },
];
export function BatControlsV3({ hand, shot, dir, phase, onShot, onDir, onFace, onSwing, wide }: {
  hand: Hand; shot: Shot; dir: Direction; phase: BatPhase; wide: boolean;
  onShot: (s: Shot) => void; onDir: (d: Direction) => void; onFace: () => void; onSwing: () => void;
}) {
  return <BatDock hand={hand} shot={shot} dir={dir} phase={phase} wide={wide} onShot={onShot} onDir={onDir} onFace={onFace} onSwing={onSwing} shots={SHOTS_V3} fixedDirection={FIXED_DIRECTION[shot]} longLabel={SHOT_LABELS[shot]} />;
}

/** Beginner timing guide: a bar that fills exactly when the ball reaches the bat. */
export function TimingGuide({ arriveAt, releaseAt }: { arriveAt: number; releaseAt: number }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    let raf = 0;
    const tick = () => { setNow(performance.now()); raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  const p = Math.max(0, Math.min(1, (now - releaseAt) / Math.max(1, arriveAt - releaseAt)));
  const inWindow = Math.abs(now - arriveAt) <= 130;
  return (
    <div className="pointer-events-none absolute left-1/2 top-16 z-20 w-[min(360px,80%)] -translate-x-1/2 rounded-xl border border-white/10 bg-[#070a14]/75 p-2 backdrop-blur-md" role="presentation">
      <div className="mb-1 text-center text-[10px] font-semibold text-fg/90">Beginner guide – swing when the bar is full</div>
      <div className="relative h-2.5 overflow-hidden rounded-full bg-white/15">
        <div className={cn("absolute inset-y-0 left-0 rounded-full", inWindow ? "bg-success" : "bg-cyan")} style={{ width: `${p * 100}%` }} />
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ bowling */

export interface BowlPick { length: BowlLength; pace: PaceBand; variation: Variation; line: InputLine }

const LINE_SHORT: Record<InputLine, string> = { "wide-off": "Wide off", off: "Off", middle: "Middle", leg: "Leg" };
const LEN_SHORT: Record<BowlLength, string> = { yorker: "Yorker", full: "Full", good: "Good", short: "Short", bouncer: "Bouncer" };
const PACE_SHORT = { pace: { slow: "Slower", stock: "Stock", quick: "Effort" }, spin: { slow: "Flighted", stock: "Stock", quick: "Flat" } } as const;
const VAR_SHORT: Record<Variation, string> = { none: "Stock turn", arm_ball: "Arm ball", wrong_un: "Wrong'un" };
const PACE_KEYS = ["Q", "W", "E"];

export function BowlControlsV3({ spin, lengths, paces, variations, pick, hand, bouncerUsed, freeHit, metering, sent, onPick, onStart, onLock, field }: {
  spin: boolean; lengths: BowlLength[]; paces: PaceBand[]; variations: Variation[]; pick: BowlPick; hand: Hand; bouncerUsed: boolean; freeHit: boolean;
  metering: boolean; sent: boolean; onPick: (p: Partial<BowlPick>) => void; onStart: () => void; onLock: (accuracy: number) => void;
  /** Field preset row (v3): current preset, setter and whether it can be changed now. */
  field?: { preset: FieldPreset; onSet: (p: FieldPreset) => void; disabled: boolean };
}) {
  const off = metering || sent;
  // Phones: the plan collapses to a one-line summary (the stage stays on screen); "Edit plan" opens the groups.
  const [edit, setEdit] = useState(false);
  const groups = collapseOnPhone(off || !edit);
  const paceLabels = spin ? PACE_SHORT.spin : PACE_SHORT.pace;
  const longPace = spin ? PACE_BAND_LABELS.spin : PACE_BAND_LABELS.pace;
  // One helper line, most important note first.
  const note = freeHit ? { warn: true, text: "Free hit: the batter can only be run out." }
    : pick.length === "bouncer" && bouncerUsed ? { warn: true, text: "Second bouncer this over = no-ball (+1, free hit)." }
    : pick.pace === "quick" && !spin ? { warn: false, text: "Effort ball: quicker and harder to hit, slightly less accurate." }
    : { warn: false, text: `${BOWL_LENGTH_LABELS[pick.length]} · ${longPace[pick.pace]}${spin && pick.variation !== "none" ? ` · ${VARIATION_LABELS[pick.variation]}` : ""} · ${LINE_SHORT[pick.line].toLowerCase()} line` };
  return (
    <div className="space-y-2.5 [@media(orientation:landscape)_and_(max-height:520px)]:space-y-1.5">
      <PlanSummary show={!off} open={edit} onToggle={() => setEdit((e) => !e)}>
        {LEN_SHORT[pick.length]} · {paceLabels[pick.pace]}{spin && pick.variation !== "none" ? ` · ${VAR_SHORT[pick.variation]}` : ""} · {LINE_SHORT[pick.line]}{field ? ` · ${FIELD_SHORT[field.preset]}` : ""}
      </PlanSummary>
      <PickSummary show={off}>{LEN_SHORT[pick.length]} · {paceLabels[pick.pace]} · {LINE_SHORT[pick.line]}</PickSummary>
      <div className={groups}>
        <GroupLabel keys={`1–${lengths.length}`}>Length</GroupLabel>
        <Segmented label="Length" value={pick.length} onChange={(l) => onPick({ length: l })} disabled={off}
          options={lengths.map((l, i) => ({ id: l, label: LEN_SHORT[l], kbd: String(i + 1), title: BOWL_LENGTH_LABELS[l] }))} />
      </div>
      <div className={cn("grid gap-2", spin && variations.length > 1 ? "grid-cols-2" : "grid-cols-1", groups)}>
        <div className="min-w-0">
          <GroupLabel keys="Q W E">{spin ? "Flight" : "Pace"}</GroupLabel>
          <Segmented label={spin ? "Flight" : "Pace"} value={pick.pace} onChange={(p) => onPick({ pace: p })} disabled={off} size={spin && variations.length > 1 ? "sm" : "md"}
            options={paces.map((p, i) => ({ id: p, label: paceLabels[p], kbd: spin && variations.length > 1 ? undefined : PACE_KEYS[i], title: longPace[p] }))} />
        </div>
        {spin && variations.length > 1 && (
          <div className="min-w-0">
            <GroupLabel keys="V">Variation</GroupLabel>
            <Segmented label="Variation" value={pick.variation} onChange={(v) => onPick({ variation: v })} disabled={off} size="sm"
              options={variations.map((v) => ({ id: v, label: VAR_SHORT[v] }))} />
          </div>
        )}
      </div>
      <div className={groups}>
        <GroupLabel keys="← →">Line</GroupLabel>
        <Segmented label="Line" value={pick.line} onChange={(l) => onPick({ line: l })} disabled={off}
          options={lineOrder(hand).map((l) => ({ id: l, label: LINE_SHORT[l] }))} />
      </div>
      {field && (
        <div className={groups}>
          <GroupLabel keys="G">Field</GroupLabel>
          <Segmented label="Field setting" value={field.preset} onChange={field.onSet} disabled={field.disabled || off} size="sm" cols="grid-cols-5"
            options={FIELD_PRESETS.map((p) => ({ id: p, label: FIELD_SHORT[p], title: `${FIELD_LABELS[p]} – ${FIELD_NOTES[p]}` }))} />
        </div>
      )}
      {metering ? <SkillMeter onLock={onLock} /> : (
        <DockAction onClick={onStart} disabled={sent} kbd={sent ? undefined : "Space"}>
          {sent ? <span className="flex items-center gap-2 text-base font-semibold"><span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />Bowling…</span> : "Run in & bowl"}
        </DockAction>
      )}
      <p className={cn("min-h-4 truncate text-center text-[11px] leading-4", note.warn ? "font-semibold text-warning" : "text-muted")} role={note.warn ? "alert" : undefined} title={note.text}>{note.text}</p>
    </div>
  );
}

const FIELD_SHORT: Record<FieldPreset, string> = { attacking: "Attack", balanced: "Balanced", defensive: "Defend", death: "Death", spin_trap: "Spin trap" };

/* ------------------------------------------------------------------ field */

/** Original top-down field diagram: boundary, 30-yard circle, pitch, fielders as dots (deep = cyan). */
export function FieldDiagram({ preset, maxOut, leftHanded, size = 150 }: { preset: FieldPreset; maxOut: number; leftHanded: boolean; size?: number }) {
  const spots = fieldPositions(preset, maxOut, leftHanded);
  const R = 70, c = 75;
  const pt = (x: number, y: number) => [c + x * R, c + y * R] as const;
  return (
    <svg viewBox="0 0 150 150" width={size} height={size} role="img" aria-label={`${FIELD_LABELS[preset]} field: ${spots.filter((s) => s.deep).length} fielders on the boundary – ${spots.map((s) => s.name).join(", ")}`} className="shrink-0">
      <circle cx={c} cy={c} r={R + 3} fill="#14532d" opacity={0.55} />
      <circle cx={c} cy={c} r={R} fill="none" stroke="#ffffff" strokeOpacity={0.35} strokeWidth={1.2} />
      <circle cx={c} cy={c} r={R * 0.5} fill="none" stroke="#ffffff" strokeOpacity={0.3} strokeDasharray="3 3" />
      <rect x={c - 3} y={c - 24} width={6} height={26} rx={1.5} fill="#d6c89a" opacity={0.8} />
      <circle cx={c} cy={c + 4} r={3} fill="#FFB547" aria-hidden><title>Keeper</title></circle>
      <circle cx={c} cy={c - 28} r={3} fill="#FFB547" aria-hidden><title>Bowler</title></circle>
      {spots.map((s) => { const [x, y] = pt(s.x, s.y); return <circle key={s.name} cx={x} cy={y} r={3.4} fill={s.deep ? "#00D4FF" : "#ffffff"} stroke="#090B14" strokeWidth={0.8}><title>{s.name}{s.deep ? " (deep)" : ""}</title></circle>; })}
    </svg>
  );
}

/** Current field for an innings: the preset and the clamp for the current over. */
export function fieldNow(inn: InningsState, overs: number) {
  const over = Math.floor(inn.legal / 6);
  const maxOut = maxOutfielders(over, inn.superOver ? 1 : overs, inn.superOver > 0);
  const preset = inn.field ?? "balanced";
  return { preset, maxOut, out: Math.min(PRESET_OUT[preset], maxOut), clamped: PRESET_OUT[preset] > maxOut };
}

export function FieldPanel({ inn, overs, editable, busy, leftHanded, onSet }: {
  inn: InningsState; overs: number; editable: boolean; busy: boolean; leftHanded: boolean; onSet: (p: FieldPreset) => void;
}) {
  const f = fieldNow(inn, overs);
  const [open, setOpen] = useState(editable);
  return (
    <div className="rounded-xl border border-line bg-bg-2/60 p-2">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between gap-2 text-left text-sm">
        <span><span className="text-muted">{editable ? "Your field" : "Their field"}:</span> <b>{FIELD_LABELS[f.preset]}</b> <span className="text-xs text-muted">· {f.out} out{f.clamped ? ` (restricted to ${f.maxOut})` : ""}</span></span>
        <span className="text-[11px] text-muted">{open ? "Hide" : "Show"}{editable && <span className="hidden lg:inline"> · G cycles</span>}</span>
      </button>
      {open && (
        <div className="mt-2 flex flex-wrap items-start gap-3">
          <FieldDiagram preset={f.preset} maxOut={f.maxOut} leftHanded={leftHanded} size={132} />
          <div className="min-w-0 flex-1 space-y-1.5">
            {editable && (
              <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Field setting">
                {FIELD_PRESETS.map((p) => <button key={p} role="radio" aria-checked={f.preset === p} disabled={busy} onClick={() => onSet(p)} className={seg(f.preset === p)}>{FIELD_LABELS[p]}</button>)}
              </div>
            )}
            <p className="text-[11px] text-muted">{FIELD_NOTES[f.preset]}</p>
            <p className="text-[11px] text-muted">{f.maxOut === 2 ? "Fielding restriction: max 2 outside the circle this over." : f.maxOut === 4 ? "Middle overs: max 4 outside the circle." : "Max 5 outside the circle."}{f.clamped && " Extra deep fielders come up into the ring."}</p>
          </div>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ conditions */

export function ConditionsChip({ c, inn }: { c: Conditions; inn?: InningsState | null }) {
  const dew = inn ? dewActive(c, inn.superOver ? 0 : inn.index, inn.legal, inn.maxOvers) : false;
  const Icon = c.night ? Moon : c.weather === "overcast" ? CloudSun : Sun;
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[11px] text-muted" title={`${PITCH_NOTES[c.pitch]} ${WEATHER_NOTES[c.weather]}`}>
      <Icon className="h-3 w-3" aria-hidden /> {conditionsLabel(c)}
      {dew && <span className="ml-1 inline-flex items-center gap-0.5 rounded bg-cyan/20 px-1 font-bold text-cyan"><Droplets className="h-3 w-3" aria-hidden /> Dew</span>}
    </span>
  );
}

export function ConditionsCard({ c }: { c: Conditions }) {
  return (
    <div className="mx-auto max-w-lg rounded-2xl border border-line bg-card/70 p-3 text-left text-sm">
      <div className="mb-1 flex items-center gap-2 font-semibold">{c.night ? <Moon className="h-4 w-4 text-cyan" /> : <Sun className="h-4 w-4 text-warning" />} Conditions: {conditionsLabel(c)}</div>
      <ul className="space-y-0.5 text-[12px] text-muted">
        <li>{PITCH_NOTES[c.pitch]}</li>
        <li>{WEATHER_NOTES[c.weather]}{c.weather === "humid" && !c.night ? " (No dew in a day match.)" : ""}</li>
      </ul>
    </div>
  );
}
