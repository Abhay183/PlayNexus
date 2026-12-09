/**
 * Dev-only instrumentation for the delivery lifecycle (regression guard for the "ball bowled twice" bug).
 * Exposed as `window.__pnLeagueDebug` when NODE_ENV !== "production" (the check is inlined at build time, so
 * production bundles never create it). Counts, per client delivery id, the scene run-ups (PitchScene.bowl calls)
 * and the ball submissions sent to the driver.
 */

export interface DeliveryCounters { kind: string; runups: number; submissions: number; startedAt: number }

export interface LeagueDebug {
  /** Delivery id the scene / driver calls are attributed to right now. */
  current: string | null;
  runups: number;
  /** Run-ups of AI balls shown after a simulate / AI decision (never a user delivery – counted apart). */
  aiRunups: number;
  submissions: number;
  /** Replays started (they must never submit or score anything). */
  replays: number;
  deliveries: Record<string, DeliveryCounters>;
  /** Short event log (last 200 entries). */
  log: string[];
}

declare global {
  interface Window { __pnLeagueDebug?: LeagueDebug }
}

const enabled = process.env.NODE_ENV !== "production";

function dbg(): LeagueDebug | null {
  if (!enabled || typeof window === "undefined") return null;
  if (!window.__pnLeagueDebug) window.__pnLeagueDebug = { current: null, runups: 0, aiRunups: 0, submissions: 0, replays: 0, deliveries: {}, log: [] };
  return window.__pnLeagueDebug;
}

function entry(d: LeagueDebug, id: string | null, kind = "?"): DeliveryCounters | null {
  if (!id) return null;
  return (d.deliveries[id] ??= { kind, runups: 0, submissions: 0, startedAt: Date.now() });
}

function log(d: LeagueDebug, msg: string) {
  d.log.push(`${Math.round(performance.now())} ${msg}`);
  if (d.log.length > 200) d.log.splice(0, d.log.length - 200);
}

/** A delivery became the active one (FACE / START_BOWL / BEGIN). */
export function debugDeliveryStart(id: string, kind: string) {
  const d = dbg();
  if (!d) return;
  d.current = id;
  entry(d, id, kind);
  log(d, `start ${id} ${kind}`);
}

/** PitchScene.bowl() / CricketScene run-up – a bowler run-up + ball flight started. `ai`: an AI ball being shown. */
export function debugRunup(ai = false) {
  const d = dbg();
  if (!d) return;
  if (ai) { d.aiRunups++; log(d, `ai-runup ${d.current}`); return; }
  d.runups++;
  const e = entry(d, d.current);
  if (e) e.runups++;
  log(d, `runup ${d.current}`);
}

/** A BAT / BOWL action was handed to the driver (one network request for season matches). */
export function debugSubmission(what: string) {
  const d = dbg();
  if (!d) return;
  d.submissions++;
  const e = entry(d, d.current);
  if (e) e.submissions++;
  log(d, `submit ${d.current} ${what}`);
}

export function debugLog(msg: string) {
  const d = dbg();
  if (d) log(d, msg);
}

/** A replay started (dev counter; replays never touch the driver). */
export function debugReplay() {
  const d = dbg();
  if (!d) return;
  d.replays++;
  log(d, "replay");
}
