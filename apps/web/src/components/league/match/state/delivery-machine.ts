/**
 * Ball-delivery lifecycle of the match centre – one explicit state machine instead of scattered booleans.
 * Pure (no React, no DOM) so it can be unit-tested with Node's test runner.
 *
 *   batting : READY ─FACE→ BOWLER_RUNUP ─RELEASED→ BALL_IN_FLIGHT ─SWING→ BATTER_INTERACTION ─SUBMIT→ SUBMITTING
 *             (a SWING is also accepted during the run-up – it is timed as maximally early – and the late-swing timer
 *             sends the same SWING, so whichever comes first wins and the other is ignored)
 *   bowling : READY ─START_BOWL→ METER ─LOCK→ SUBMITTING
 *             (the server decides the delivery, so the run-up and ball flight are part of the outcome animation)
 *   other   : READY ─BEGIN→ SUBMITTING   (toss / XI / bowler / field / simulate / retry of a failed ball)
 *   then    : SUBMITTING ─SUBMIT_OK→ OUTCOME_ANIMATION ─ANIM_DONE→ DELIVERY_COMPLETE ─COMMITTED→ READY
 *   errors  : SUBMITTING ─SUBMIT_FAIL→ READY;  RESYNC (409 with the server's state) → READY from anywhere
 *   abort   : CANCEL (unmount / tab hidden / route change) → READY, but only before anything was sent
 *
 * Exactly one delivery is active at a time. Every event carries the id of the delivery it belongs to; events for
 * any other id (a stale timer, an animation callback of an earlier ball, a double click) are ignored. An ignored
 * event returns the very same state object, so `next === prev` means "rejected".
 */

export type DeliveryPhase =
  | "READY"
  | "BOWLER_RUNUP"
  | "BALL_IN_FLIGHT"
  | "BATTER_INTERACTION"
  | "METER"
  | "SUBMITTING"
  | "OUTCOME_ANIMATION"
  | "DELIVERY_COMPLETE";

/** What the active delivery / request is. */
export type DeliveryKind = "bat" | "bowl" | "action";

export interface DeliveryState {
  phase: DeliveryPhase;
  /** Client id of the active delivery (null when READY). */
  id: string | null;
  kind: DeliveryKind | null;
  /** Bowling: the meter accuracy that was locked. */
  accuracy: number | null;
  /** Batting: the swing that was registered (ms relative to arrival, and whether it came from the late timer). */
  swing: { timing: number; late: boolean } | null;
  /** Completed deliveries (diagnostics). */
  completed: number;
}

export type DeliveryEvent =
  | { type: "FACE"; id: string }
  | { type: "RELEASED"; id: string }
  | { type: "SWING"; id: string; timing: number; late?: boolean }
  | { type: "SUBMIT"; id: string }
  | { type: "START_BOWL"; id: string }
  | { type: "LOCK"; id: string; accuracy: number }
  | { type: "BEGIN"; id: string }
  | { type: "SUBMIT_OK"; id: string }
  | { type: "SUBMIT_FAIL"; id: string }
  | { type: "ANIM_DONE"; id: string }
  | { type: "COMMITTED"; id: string }
  | { type: "CANCEL"; id?: string }
  | { type: "RESYNC" };

export const INITIAL_DELIVERY: DeliveryState = { phase: "READY", id: null, kind: null, accuracy: null, swing: null, completed: 0 };

/** Phases before anything was sent to the driver – safe to abandon. */
const CANCELLABLE: ReadonlySet<DeliveryPhase> = new Set(["BOWLER_RUNUP", "BALL_IN_FLIGHT", "BATTER_INTERACTION", "METER"]);

const ready = (s: DeliveryState, completed = s.completed): DeliveryState => ({ ...INITIAL_DELIVERY, completed });

export function deliveryReducer(s: DeliveryState, e: DeliveryEvent): DeliveryState {
  switch (e.type) {
    case "FACE":
      return s.phase === "READY" ? { ...s, phase: "BOWLER_RUNUP", id: e.id, kind: "bat", accuracy: null, swing: null } : s;
    case "START_BOWL":
      return s.phase === "READY" ? { ...s, phase: "METER", id: e.id, kind: "bowl", accuracy: null, swing: null } : s;
    case "BEGIN":
      return s.phase === "READY" ? { ...s, phase: "SUBMITTING", id: e.id, kind: "action", accuracy: null, swing: null } : s;
    case "RESYNC":
      return ready(s);
    case "CANCEL":
      if (e.id !== undefined && e.id !== s.id) return s;
      return CANCELLABLE.has(s.phase) ? ready(s) : s;
    default:
      break;
  }
  if (e.id !== s.id || s.id === null) return s;
  switch (e.type) {
    case "RELEASED":
      return s.phase === "BOWLER_RUNUP" ? { ...s, phase: "BALL_IN_FLIGHT" } : s;
    case "SWING":
      return s.phase === "BOWLER_RUNUP" || s.phase === "BALL_IN_FLIGHT" ? { ...s, phase: "BATTER_INTERACTION", swing: { timing: e.timing, late: !!e.late } } : s;
    case "SUBMIT":
      return s.phase === "BATTER_INTERACTION" ? { ...s, phase: "SUBMITTING" } : s;
    case "LOCK":
      return s.phase === "METER" ? { ...s, phase: "SUBMITTING", accuracy: Math.max(0, Math.min(1, e.accuracy)) } : s;
    case "SUBMIT_OK":
      return s.phase === "SUBMITTING" ? { ...s, phase: "OUTCOME_ANIMATION" } : s;
    case "SUBMIT_FAIL":
      return s.phase === "SUBMITTING" ? ready(s) : s;
    case "ANIM_DONE":
      return s.phase === "OUTCOME_ANIMATION" ? { ...s, phase: "DELIVERY_COMPLETE" } : s;
    case "COMMITTED":
      return s.phase === "DELIVERY_COMPLETE" ? ready(s, s.completed + 1) : s;
    default:
      return s;
  }
}

/** Batting control phase shown by the bat controls. */
export function batPhaseOf(s: DeliveryState): "ready" | "incoming" | "sent" {
  if (s.phase === "READY") return "ready";
  return s.kind === "bat" && (s.phase === "BOWLER_RUNUP" || s.phase === "BALL_IN_FLIGHT") ? "incoming" : "sent";
}

/**
 * Synchronous holder for the reducer: handlers fire faster than React re-renders (double clicks, key repeat,
 * a timer and a tap in the same frame), so guards must read the latest state, not the last rendered one.
 */
export class DeliveryMachine {
  private s: DeliveryState = INITIAL_DELIVERY;
  private listeners = new Set<(s: DeliveryState) => void>();
  private seq = 0;
  private dead = false;

  get state(): DeliveryState { return this.s; }

  /** A fresh client delivery id. */
  newId(prefix = "d"): string {
    this.seq++;
    const rnd = Math.random().toString(36).slice(2, 8);
    return `${prefix}${this.seq}-${rnd}`;
  }

  /** Applies an event; true when it was accepted (the state changed). */
  send(e: DeliveryEvent): boolean {
    if (this.dead) return false;
    const next = deliveryReducer(this.s, e);
    if (next === this.s) return false;
    this.s = next;
    for (const l of this.listeners) l(next);
    return true;
  }

  /** True while `id` is still the active delivery (async flows check this after every await). */
  isActive(id: string): boolean { return !this.dead && this.s.id === id; }

  subscribe(l: (s: DeliveryState) => void): () => void {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  }

  /** Unmount: no further transitions or notifications; whatever was active is abandoned. */
  dispose() { this.dead = true; this.listeners.clear(); this.s = INITIAL_DELIVERY; }

  /** (Re)mount – React StrictMode runs effect cleanups and setups twice in development. */
  revive() { this.dead = false; }
}

/** Timers owned by the match centre: cleared together on unmount / cancel so no callback outlives the view. */
export class TimerBag {
  private ids = new Set<ReturnType<typeof setTimeout>>();
  private dead = false;

  set(fn: () => void, ms: number): ReturnType<typeof setTimeout> | null {
    if (this.dead) return null;
    const id = setTimeout(() => { this.ids.delete(id); if (!this.dead) fn(); }, Math.max(0, ms));
    this.ids.add(id);
    return id;
  }

  clear(id: ReturnType<typeof setTimeout> | null | undefined) {
    if (id == null) return;
    clearTimeout(id);
    this.ids.delete(id);
  }

  /** Resolves after `ms`, or never if the bag is disposed first (callers check liveness after awaiting anyway). */
  wait(ms: number): Promise<void> {
    return new Promise((resolve) => { this.set(resolve, ms); });
  }

  clearAll() { for (const id of this.ids) clearTimeout(id); this.ids.clear(); }

  dispose() { this.dead = true; this.clearAll(); }

  revive() { this.dead = false; }

  get size() { return this.ids.size; }
}
