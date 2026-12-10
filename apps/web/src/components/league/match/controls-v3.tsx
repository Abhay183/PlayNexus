"use client";
/**
 * Engine v3 match controls: shot wheel (7 strokes), bowling plan (length / pace / variation / line),
 * field presets with an original SVG field diagram, match conditions and the Beginner timing guide.
 * Older (v1 / v2) matches keep the classic controls in controls.tsx.
 */
import { useEffect, useState } from "react";
import { CloudSun, Droplets, Moon, Sun } from "lucide-react";
import {
  BAT_INTENTS, INTENT_LABELS, INTENT_NOTES, type BatIntent, type Delivery,
  BOWL_LENGTH_LABELS, conditionsLabel, dewActive, FIELD_LABELS, FIELD_NOTES, FIELD_PRESETS, FIXED_DIRECTION, fieldPositions, maxOutfielders, PACE_BAND_LABELS,
  PITCH_NOTES, PRESET_OUT, SHOT_LABELS, VARIATION_LABELS, WEATHER_NOTES,
  type BowlLength, type Conditions, type Direction, type FieldPreset, type Hand, type InputLine, type InningsState, type PaceBand, type Shot, type Variation,
} from "@/league/engine";
import { cn } from "@/lib/format";
import { BatDock, directionOrder, DIR_SHORT, lineOrder, PHONE_BAR_HIDES, PhoneBar, SkillMeter, type BatPhase } from "./controls";
import type { ReactNode } from "react";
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
export function BatControlsV3({ hand, shot, dir, phase, onShot, onDir, onFace, onSwing, wide, modeToggle, extra, barExtra, summaryExtra }: {
  hand: Hand; shot: Shot; dir: Direction; phase: BatPhase; wide: boolean;
  onShot: (s: Shot) => void; onDir: (d: Direction) => void; onFace: () => void; onSwing: () => void; modeToggle?: ReactNode;
  /** v5: footwork + running call (dock / phone bar copies) and their text for the played-shot summary. */
  extra?: ReactNode; barExtra?: ReactNode; summaryExtra?: string;
}) {
  return <BatDock hand={hand} shot={shot} dir={dir} phase={phase} wide={wide} onShot={onShot} onDir={onDir} onFace={onFace} onSwing={onSwing} shots={SHOTS_V3} fixedDirection={FIXED_DIRECTION[shot]} longLabel={SHOT_LABELS[shot]} modeToggle={modeToggle} extra={extra} barExtra={barExtra} summaryExtra={summaryExtra} />;
}

/** Auto shot on / off (remembered by the match centre). */
export function AutoShotToggle({ on, onChange, disabled }: { on: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-2 px-0.5">
      <span className="min-w-0 truncate text-[11px] text-muted">{on ? "The right stroke is played for the ball." : "You choose the exact stroke."}</span>
      <button
        type="button" role="switch" aria-checked={on} disabled={disabled} onClick={() => onChange(!on)} data-testid="auto-shot-toggle" title="Auto shot (M)"
        className="flex h-9 shrink-0 items-center gap-2 rounded-lg border border-line bg-bg/60 px-2 text-[11px] font-bold text-fg touch-manipulation disabled:opacity-40 max-sm:h-11"
      >
        <span className={cn("relative h-4 w-7 rounded-full transition-colors", on ? "bg-violet" : "bg-white/20")} aria-hidden>
          <span className={cn("absolute top-0.5 h-3 w-3 rounded-full bg-white transition-[left]", on ? "left-3.5" : "left-0.5")} />
        </span>
        Auto shot
      </button>
    </div>
  );
}

const INTENT_KEYS = ["1", "2", "3", "4"];
/** Keyboard keys of the batting intents in auto-shot mode (1–4). */
export const INTENT_KEY: Record<BatIntent, string> = { defend: "1", rotate: "2", attack: "3", loft: "4" };

/**
 * Auto-shot batting dock (engine v3+): four big intent buttons + a preferred direction. Before the ball they select
 * the intent; while the ball is coming each one is a swing button (tap = swing now with that intent), and the stroke
 * that best fits the actual delivery is played. Big, thumb-reachable targets on phones.
 */
export function BatAutoControls({ hand, intent, dir, phase, wide, onIntent, onIntentSwing, onDir, onFace, onSwing, modeToggle, extra, barExtra, summaryExtra }: {
  hand: Hand; intent: BatIntent; dir: Direction; phase: BatPhase; wide: boolean;
  onIntent: (i: BatIntent) => void; onIntentSwing: (i: BatIntent) => void; onDir: (d: Direction) => void; onFace: () => void; onSwing: () => void; modeToggle: ReactNode;
  /** v5: footwork + running call (dock / phone bar copies) and their text for the played-shot summary. */
  extra?: ReactNode; barExtra?: ReactNode; summaryExtra?: string;
}) {
  const incoming = phase === "incoming";
  const sent = phase === "sent";
  // `phone`: the copy in the fixed phone bar (its own test ids so automation can target either).
  const intentGrid = (phone: boolean) => (
    <div role={incoming ? "group" : "radiogroup"} aria-label={incoming ? "Swing with an intent" : "Batting intent"} className="grid grid-cols-4 gap-1.5 rounded-xl border border-line bg-bg/60 p-1">
      {BAT_INTENTS.map((it, i) => {
        const on = intent === it;
        return (
          <button
            key={it} type="button" disabled={sent}
            {...(incoming ? { "aria-label": `Swing: ${INTENT_LABELS[it]}` } : { role: "radio", "aria-checked": on })}
            data-testid={phone ? `phone-intent-${it}` : `intent-${it}`}
            title={`${INTENT_LABELS[it]} (${INTENT_KEYS[i]}) – ${INTENT_NOTES[it]}`}
            onPointerDown={incoming ? (e) => { e.preventDefault(); onIntentSwing(it); } : undefined}
            onClick={incoming ? undefined : () => onIntent(it)}
            className={cn(
              "flex h-14 min-w-0 select-none flex-col items-center justify-center rounded-lg px-0.5 font-display text-[13px] font-bold leading-tight transition-colors touch-manipulation disabled:opacity-40 sm:h-12 [@media(orientation:landscape)_and_(max-height:520px)]:h-11",
              phone && "h-16 text-[15px]",
              incoming
                ? on ? "bg-warning text-[#2A1A00] shadow-[0_8px_20px_-8px_rgb(255_181_71/0.95)]" : "bg-warning/20 text-warning active:bg-warning active:text-[#2A1A00]"
                : on ? "bg-violet text-white shadow-[0_4px_14px_-4px_rgb(128_92_255/0.8)]" : "text-muted hover:bg-white/[0.05] hover:text-fg",
            )}
          >
            {INTENT_LABELS[it]}
            <span className={cn("text-[9px] font-semibold uppercase tracking-wider", incoming ? "opacity-80" : "opacity-60", "max-lg:hidden")}>{INTENT_KEYS[i]}</span>
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="space-y-2.5 [@media(orientation:landscape)_and_(max-height:520px)]:space-y-1.5" data-testid="bat-dock-auto">
      <div className={collapseOnPhone(sent)}>{modeToggle}</div>
      <PickSummary show={sent}>{INTENT_LABELS[intent]} · {DIR_SHORT[dir]}{summaryExtra ? ` · ${summaryExtra}` : ""}</PickSummary>
      <div className={collapseOnPhone(sent)}>
        <GroupLabel keys={incoming ? "1–4 swing now" : "1–4"} phoneHidden>{incoming ? "Tap to swing" : "What do you want to do?"}</GroupLabel>
        {incoming && <PhoneBar>{barExtra}{intentGrid(true)}</PhoneBar>}
        <div className={incoming ? PHONE_BAR_HIDES : undefined}>{intentGrid(false)}</div>
        <p className={cn("mt-1.5 min-h-[1.25rem] truncate px-0.5 text-[12px] leading-5 text-muted max-sm:hidden [@media(orientation:landscape)_and_(max-height:520px)]:hidden")} aria-live="polite">
          <b className="font-semibold text-fg">{INTENT_LABELS[intent]}</b> · {INTENT_NOTES[intent]}
        </p>
      </div>
      <div className={collapseOnPhone(sent)}>
        <GroupLabel keys="← ↑ →" phoneHidden>Aim (preferred side)</GroupLabel>
        <Segmented label="Preferred direction" value={dir} onChange={onDir} size="sm"
          options={directionOrder(hand).map((d, i) => ({ id: d, label: DIR_SHORT[d], kbd: ["←", "↑", "→"][i] }))} />
      </div>
      {extra && <div className={cn(collapseOnPhone(sent), incoming && PHONE_BAR_HIDES)}>{extra}</div>}
      {phase === "ready" ? (
        <DockAction onClick={onFace} kbd="Space">Face the ball</DockAction>
      ) : (
        <DockAction
          tone={incoming ? "swing" : "idle"}
          onPointerDown={(e) => { e.preventDefault(); if (incoming) onSwing(); }}
          disabled={!incoming}
          kbd={incoming ? "Space" : undefined}
          // Portrait phones: while the ball is coming the four intent buttons in the phone bar ARE the swing buttons.
          className={incoming ? PHONE_BAR_HIDES : undefined}
        >
          {incoming ? `SWING! · ${INTENT_LABELS[intent]}` : <span className="flex items-center gap-2 text-base font-semibold"><span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />Ball in play</span>}
        </DockAction>
      )}
      <p className="text-center text-[11px] leading-4 text-muted max-sm:hidden [@media(orientation:landscape)_and_(max-height:520px)]:hidden">
        {wide ? "It's drifting wide – any shot, it won't count." : incoming ? "Read the length, then tap an intent (or Space) as the ball reaches the bat." : "Pick an intent now or wait for the ball – the stroke is chosen for the ball you get."}
      </p>
    </div>
  );
}

export interface ShotNote { text: string; good: boolean }

/** Shot-choice feedback next to the timing chip ("Good pull for a short ball" / "Wrong shot – that was full"). */
export function ShotNoteChip({ n }: { n: (ShotNote & { id: number }) | null }) {
  if (!n) return null;
  return (
    <span key={n.id} data-testid="shot-chip" className={cn("pn-rise pointer-events-none inline-flex h-7 max-w-[min(92vw,320px)] items-center gap-1.5 truncate whitespace-nowrap rounded-full border bg-[#070a14]/85 px-3 text-xs font-bold backdrop-blur-md", n.good ? "border-success/50 text-success" : "border-warning/50 text-warning")}>
      <span className="text-[9px] uppercase tracking-[0.18em] text-white/55">Shot</span><span className="truncate">{n.text}</span>
    </span>
  );
}

/** Pitch zones from the bowler's end (top) to the batter (bottom) for the length cue. */
const CUE_ZONES: { id: Delivery["length"]; label: string; h: number }[] = [
  { id: "bouncer", label: "Bouncer", h: 22 }, { id: "short", label: "Short", h: 22 }, { id: "good", label: "Good", h: 22 }, { id: "full", label: "Full", h: 20 }, { id: "yorker", label: "Yorker", h: 14 },
];

/**
 * Length cue (Beginner / Easy / Normal): a small pitch strip on the stage showing where the ball will pitch, while the
 * ball is coming. Purely visual; the delivery is already known to the client (pending.delivery).
 */
export function LengthCue({ d }: { d: Pick<Delivery, "length" | "line"> }) {
  const fullToss = d.length === "full_toss";
  const text = fullToss ? "Full toss" : CUE_ZONES.find((z) => z.id === d.length)?.label ?? d.length;
  return (
    <div className="pointer-events-none absolute left-2 top-[40%] z-20 flex items-center gap-2 rounded-xl border border-white/10 bg-[#070a14]/70 p-1.5 pr-2.5 backdrop-blur-md sm:left-3 sm:top-16" data-testid="length-cue" role="status" aria-label={`Length: ${text}`}>
      <div className="flex w-5 flex-col overflow-hidden rounded-[3px] border border-white/15 bg-[#c9b98a]/25" aria-hidden>
        {CUE_ZONES.map((z) => (
          <div key={z.id} style={{ height: z.h }} className={cn("border-b border-white/10 last:border-b-0", !fullToss && z.id === d.length && "bg-cyan shadow-[0_0_10px_rgb(0_212_255/0.9)]")} />
        ))}
        <div className={cn("h-1.5", fullToss ? "bg-warning" : "bg-white/40")} />
      </div>
      <div className="leading-tight">
        <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-white/55">Pitching</div>
        <div className={cn("text-[13px] font-bold", fullToss ? "text-warning" : "text-cyan")}>{text}</div>
      </div>
    </div>
  );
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
