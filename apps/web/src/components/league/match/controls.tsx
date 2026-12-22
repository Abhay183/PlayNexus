"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { DELIVERY_LABELS, INPUT_LINES, type DeliveryKind, type Direction, type Hand, type InputLine, type Shot } from "@/league/engine";
import { collapseOnPhone, DockAction, GroupLabel, PickSummary, PlanSummary, Segmented } from "./match-ui";
import { cn } from "@/lib/format";

export const SHOTS: { id: Shot; label: string; hint: string; key: string }[] = [
  { id: "defend", label: "Defend", hint: "Safe, few runs", key: "1" },
  { id: "ground", label: "Ground", hint: "Placed along the turf", key: "2" },
  { id: "loft", label: "Loft", hint: "Big hit, risky", key: "3" },
];

/**
 * Phones in portrait (< 640px wide): while the ball is coming, the controls that matter (shot grid + SWING, or the four intent swing
 * buttons) sit in a bar fixed just above the bottom nav, so they are always under the thumb whatever the scroll
 * position. Larger screens and phone landscape keep the dock (its action is sticky there). `.mc-phone-bar` is moved to
 * the screen bottom in immersive mode (match-ui MatchLayoutStyles).
 */
export function PhoneBar({ children }: { children: ReactNode }) {
  return (
    <div className="mc-phone-bar pn-rise fixed inset-x-2 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[45] space-y-1.5 rounded-md border border-white/10 bg-[rgb(19_24_38)]/95 p-1.5 shadow-[var(--shadow-float)] hidden max-sm:portrait:block" data-testid="phone-bar">
      {children}
    </div>
  );
}
/** Hides the in-dock copy of what PhoneBar shows (portrait phones only). */
export const PHONE_BAR_HIDES = "max-sm:portrait:hidden";

/** Directions in screen order (left → right). Behind a right-hander the off side is on the right. */
export function directionOrder(hand: Hand): Direction[] {
  return hand === "R" ? ["leg", "straight", "off"] : ["off", "straight", "leg"];
}
/** ready → runup (bowler running in: pick, don't swing) → incoming (ball released: swing) → sent. */
export type BatPhase = "ready" | "runup" | "incoming" | "sent";

/** One-word labels for the dock (the engine's SHOT_LABELS stay the long names used in text). */
export const SHOT_SHORT: Record<Shot, string> = { defend: "Defend", ground: "Push", drive: "Drive", loft: "Loft", cut: "Cut", pull: "Pull", sweep: "Sweep" };
export const DIR_SHORT: Record<Direction, string> = { off: "Off", straight: "Straight", leg: "Leg" };
const ARROWS = ["←", "↑", "→"];

/** Shot tile grid: one row of 7 on phones, 4 + 3 (full rows, no hole) from sm up. Key hints sit in the group label. */
function ShotGrid({ shot, onShot, ids, disabled }: { shot: Shot; onShot: (s: Shot) => void; ids: { id: Shot; key: string; hint: string }[]; disabled?: boolean }) {
  const n = ids.length;
  return (
    <div role="radiogroup" aria-label="Shot" aria-describedby="shot-hint" className={cn("grid gap-1 rounded-md border border-line bg-bg/60 p-1", n === 7 ? "grid-cols-7 sm:grid-cols-12" : "grid-cols-3")}>
      {ids.map((s, i) => {
        const on = shot === s.id;
        return (
          <button
            key={s.id} type="button" role="radio" aria-checked={on} disabled={disabled} onClick={() => onShot(s.id)} title={`${SHOT_SHORT[s.id]} (${s.key})`}
            className={cn(
              "relative flex h-11 min-w-0 items-center justify-center whitespace-nowrap rounded-md px-0.5 text-[12px] font-semibold transition-colors touch-manipulation disabled:opacity-40 sm:text-[13px]",
              n === 7 && (i < 4 ? "sm:col-span-3" : "sm:col-span-4"),
              on ? "bg-accent text-accent-ink" : "text-muted hover:bg-white/[0.05] hover:text-fg",
            )}
          >
            {SHOT_SHORT[s.id]}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Manual batting dock: shot, direction, the one primary action, and a single helper line. The shot and direction stay
 * changeable while the ball is coming (on every device) so the stroke can be picked after reading the delivery; they
 * only collapse on phones once the shot has been played.
 */
export function BatDock({ hand, shot, dir, phase, onShot, onDir, onFace, onSwing, wide, shots, fixedDirection, longLabel, modeToggle, extra, barExtra, summaryExtra }: {
  hand: Hand; shot: Shot; dir: Direction; phase: BatPhase; wide: boolean;
  onShot: (s: Shot) => void; onDir: (d: Direction) => void; onFace: () => void; onSwing: () => void;
  shots: { id: Shot; key: string; hint: string }[]; fixedDirection?: Direction; longLabel: string;
  /** Auto-shot switch (engine v3+ matches). */
  modeToggle?: ReactNode;
  /** v5: footwork + running call (dock / phone bar copies) and their text for the played-shot summary. */
  extra?: ReactNode; barExtra?: ReactNode; summaryExtra?: string;
}) {
  const dirs = directionOrder(hand);
  const hint = shots.find((s) => s.id === shot)?.hint;
  const sent = phase === "sent";
  // Phones: direction, footwork / running and the mode switch fold into a one-line plan; "Edit plan" opens them.
  const [edit, setEdit] = useState(false);
  const more = collapseOnPhone(sent || !edit);
  return (
    <div className="space-y-2.5 [@media(orientation:landscape)_and_(max-height:520px)]:space-y-1.5" data-testid="bat-dock-manual">
      {modeToggle && <div className={more}>{modeToggle}</div>}
      <PickSummary show={sent}>{longLabel} · {DIR_SHORT[fixedDirection ?? dir]}{summaryExtra ? ` · ${summaryExtra}` : ""}</PickSummary>
      <div className={collapseOnPhone(sent)}>
        <GroupLabel keys={shots.length === 7 ? "1–7" : "1–3"} phoneHidden>Shot</GroupLabel>
        {/* Phones (portrait): while the ball is coming the grid + SWING live in the fixed PhoneBar below. */}
        <div className={phase === "incoming" ? PHONE_BAR_HIDES : undefined}>
          <ShotGrid shot={shot} onShot={onShot} ids={shots} />
        </div>
        <p id="shot-hint" className={cn("mt-1.5 min-h-[1.25rem] truncate px-0.5 text-[12px] leading-5 text-muted", phase === "incoming" && "max-sm:hidden [@media(orientation:landscape)_and_(max-height:520px)]:hidden")} aria-live="polite" title={`${longLabel}: ${hint}`}>
          <b className="font-semibold text-fg">{longLabel}</b> · {hint}
        </p>
      </div>
      <div className={phase === "incoming" ? PHONE_BAR_HIDES : undefined}>
        <PlanSummary show={!sent} open={edit} onToggle={() => setEdit((e) => !e)}>{fixedDirection ? `${DIR_SHORT[fixedDirection]} (fixed)` : `Aim ${DIR_SHORT[dir]}`}{summaryExtra ? ` · ${summaryExtra}` : ""}</PlanSummary>
      </div>
      <div className={more}>
        <GroupLabel keys="← ↑ →" phoneHidden={!fixedDirection}>{fixedDirection ? `Direction · fixed for this shot` : "Direction"}</GroupLabel>
        <Segmented
          label="Direction" value={fixedDirection ?? dir} onChange={onDir}
          options={dirs.map((d, i) => ({ id: d, label: DIR_SHORT[d], kbd: ARROWS[i], disabled: !!fixedDirection && fixedDirection !== d }))}
        />
      </div>
      {extra && <div className={cn(more, phase === "incoming" && PHONE_BAR_HIDES)}>{extra}</div>}
      {phase === "incoming" && (
        <PhoneBar>
          {barExtra}
          <ShotGrid shot={shot} onShot={onShot} ids={shots} />
          <button type="button" onPointerDown={(e) => { e.preventDefault(); onSwing(); }} className="flex h-12 w-full select-none items-center justify-center rounded-md bg-warning font-display text-lg font-bold uppercase tracking-wide text-[#2A1A00] touch-manipulation active:scale-[0.98]">
            SWING! · {SHOT_SHORT[shot]}
          </button>
        </PhoneBar>
      )}
      {phase === "ready" ? (
        <DockAction onClick={onFace} kbd="Space">Face the ball</DockAction>
      ) : (
        <DockAction
          tone={phase === "incoming" ? "swing" : "idle"}
          onPointerDown={(e) => { e.preventDefault(); if (phase === "incoming") onSwing(); }}
          disabled={phase !== "incoming"}
          kbd={phase === "incoming" ? "Space" : undefined}
          className={phase === "incoming" ? PHONE_BAR_HIDES : undefined}
        >
          {phase === "incoming" ? "SWING!" : phase === "runup" ? <span className="text-base font-semibold">Bowler running in…</span> : <span className="flex items-center gap-2 text-base font-semibold"><span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />Ball in play</span>}
        </DockAction>
      )}
      <p className="text-center text-[11px] leading-4 text-muted max-sm:hidden [@media(orientation:landscape)_and_(max-height:520px)]:hidden">
        {wide ? "It's drifting wide – any shot, it won't count." : phase === "incoming" ? "Read it, change the shot if needed (1–7), and swing as it reaches the bat." : phase === "runup" ? "Get set – swing once the ball is released." : "You can still change the shot while the ball is coming."}
      </p>
    </div>
  );
}

/** Classic (engine v1 / v2) batting: three shots. */
export function BatControls({ hand, shot, dir, phase, onShot, onDir, onFace, onSwing, wide }: {
  hand: Hand; shot: Shot; dir: Direction; phase: BatPhase; wide: boolean;
  onShot: (s: Shot) => void; onDir: (d: Direction) => void; onFace: () => void; onSwing: () => void;
}) {
  const s = SHOTS.find((x) => x.id === shot) ?? SHOTS[0];
  return <BatDock hand={hand} shot={shot} dir={dir} phase={phase} wide={wide} onShot={onShot} onDir={onDir} onFace={onFace} onSwing={onSwing} shots={SHOTS} longLabel={s.label} />;
}

/* ------------------------------------------------------------------ bowling */

const LINE_LABEL: Record<InputLine, string> = { "wide-off": "Wide off", off: "Off stump", middle: "Middle", leg: "Leg stump" };
const LINE_SHORT: Record<InputLine, string> = { "wide-off": "Wide off", off: "Off", middle: "Middle", leg: "Leg" };

export function lineOrder(hand: Hand): InputLine[] {
  // Bowler's-end camera: a right-hander's off side is on screen-left.
  return hand === "R" ? [...INPUT_LINES] : [...INPUT_LINES].reverse();
}

export function BowlControls({ options, delivery, line, hand, bouncerUsed, freeHit, metering, onDelivery, onLine, onStart, onLock, sent }: {
  options: DeliveryKind[]; delivery: DeliveryKind; line: InputLine; hand: Hand; bouncerUsed: boolean; freeHit: boolean; metering: boolean; sent: boolean;
  onDelivery: (k: DeliveryKind) => void; onLine: (l: InputLine) => void; onStart: () => void; onLock: (accuracy: number) => void;
}) {
  const forcedWide = delivery === "wide_yorker";
  const [edit, setEdit] = useState(false);
  const groups = collapseOnPhone(metering || sent || !edit);
  const note = freeHit ? { warn: true, text: "Free hit: the batter can only be run out." }
    : delivery === "bouncer" && bouncerUsed ? { warn: true, text: "Second bouncer this over = no-ball (+1, free hit)." }
    : { warn: false, text: `${DELIVERY_LABELS[delivery]} · ${LINE_LABEL[forcedWide ? "wide-off" : line].toLowerCase()}` };
  return (
    <div className="space-y-2.5 [@media(orientation:landscape)_and_(max-height:520px)]:space-y-1.5">
      <PlanSummary show={!metering && !sent} open={edit} onToggle={() => setEdit((e) => !e)}>{DELIVERY_LABELS[delivery]} · {LINE_SHORT[forcedWide ? "wide-off" : line]}</PlanSummary>
      <PickSummary show={metering || sent}>{DELIVERY_LABELS[delivery]} · {LINE_SHORT[forcedWide ? "wide-off" : line]}</PickSummary>
      <div className={groups}>
        <GroupLabel keys={`1–${options.length}`}>Delivery</GroupLabel>
        <Segmented label="Delivery" value={delivery} onChange={onDelivery} disabled={metering || sent} cols={options.length > 3 ? "grid-cols-3" : undefined} size="sm"
          options={options.map((k, i) => ({ id: k, label: DELIVERY_LABELS[k], kbd: String(i + 1) }))} />
      </div>
      <div className={groups}>
        <GroupLabel keys="← →">Line</GroupLabel>
        <Segmented label="Line" value={forcedWide ? "wide-off" : line} onChange={onLine} disabled={metering || sent}
          options={lineOrder(hand).map((l) => ({ id: l, label: LINE_SHORT[l], disabled: forcedWide && l !== "wide-off" }))} />
      </div>
      {metering ? <SkillMeter onLock={onLock} /> : (
        <DockAction onClick={onStart} disabled={sent} kbd={sent ? undefined : "Space"}>
          {sent ? <span className="flex items-center gap-2 text-base font-semibold"><span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden />Bowling…</span> : "Run in & bowl"}
        </DockAction>
      )}
      <p className={cn("min-h-4 truncate text-center text-[11px] leading-4", note.warn ? "font-semibold text-warning" : "text-muted")} role={note.warn ? "alert" : undefined}>{note.text}</p>
    </div>
  );
}

/** Oscillating accuracy meter: lock it in the centre for a perfect delivery (accuracy 1). */
export function SkillMeter({ onLock }: { onLock: (accuracy: number) => void }) {
  const [pos, setPos] = useState(0);
  const posRef = useRef(0);
  const locked = useRef(false);
  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const tick = (t: number) => {
      const p = (1 - Math.cos(((t - start) / 1300) * Math.PI * 2)) / 2; // 0..1..0 every 1.3 s
      posRef.current = p;
      setPos(p);
      if (!locked.current) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const key = (e: KeyboardEvent) => { if (e.code === "Space" || e.key === "Enter") { e.preventDefault(); if (!e.repeat) lock(); } }; // a held key must not release the ball
    const lock = () => { if (locked.current) return; locked.current = true; onLock(Math.max(0, Math.min(1, 1 - Math.abs(posRef.current - 0.5) * 2))); };
    window.addEventListener("keydown", key);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("keydown", key); };
  }, [onLock]);
  const lock = () => { if (locked.current) return; locked.current = true; onLock(Math.max(0, Math.min(1, 1 - Math.abs(posRef.current - 0.5) * 2))); };
  return (
    <button type="button" onPointerDown={(e) => { e.preventDefault(); lock(); }} className="block h-14 w-full max-sm:sticky max-sm:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] max-sm:z-10 touch-manipulation select-none rounded-md border border-white/10 bg-[#111111] px-3 py-2 text-left shadow-inner [@media(orientation:landscape)_and_(max-height:520px)]:h-12 [@media(orientation:landscape)_and_(max-height:520px)]:sticky [@media(orientation:landscape)_and_(max-height:520px)]:bottom-0 [@media(orientation:landscape)_and_(max-height:520px)]:z-10" aria-label="Accuracy meter – tap or press Space to release the ball">
      <div className="mb-1 flex items-center justify-between text-[10px] font-bold uppercase tracking-wide"><span className="text-warning">Release</span><span className="text-muted">Stop in the green · Space / tap</span></div>
      <div className="relative h-4 overflow-hidden rounded-full bg-[linear-gradient(90deg,#FF4D6D,#FFB547_30%,#22C98A_46%,#22C98A_54%,#FFB547_70%,#FF4D6D)]">
        <div className="absolute inset-y-0 left-1/2 w-[8%] -translate-x-1/2 border-x-2 border-white/80" aria-hidden />
        <div className="absolute inset-y-[-2px] w-1.5 -translate-x-1/2 rounded-full bg-white" style={{ left: `${pos * 100}%` }} aria-hidden />
      </div>
    </button>
  );
}
