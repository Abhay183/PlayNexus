/**
 * A match "driver" hides where the authoritative state lives:
 *  - RemoteDriver: the API (season matches) – the server owns the seed and state; we render what it returns.
 *  - LocalDriver: the engine in the browser (guest exhibition) – nothing is sent anywhere.
 * Both expose the same `act()` so the match UI is shared.
 *
 * Exactly-once: every action carries the match sequence number it was made against (`seq`) and an idempotency
 * key. A retry of the same action reuses its key, so a request that already reached the server is never applied
 * twice; a request made against an older state is answered with the current state (DriverError "conflict" with
 * `state`) and the UI resyncs. Only one action is in flight per driver.
 */
import { applyAction, type BallEvent, type MatchAction, type MatchState } from "@/league/engine";
import { ApiError } from "@/lib/api";
import { leagueApi, type ActionResponse, type ActMeta, type MatchView, type StaleBody } from "@/lib/league-api";
import { debugLog, debugSubmission } from "./state/debug";

export interface ActResult { state: MatchState; events: BallEvent[]; view?: MatchView }

export interface MatchDriver {
  kind: "season" | "exhibition";
  act(action: MatchAction): Promise<ActResult>;
}

/** Minimum spacing between user balls enforced by the server (anti-abuse). */
export const MIN_BALL_INTERVAL_MS = 1200;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/**
 * Longest wait for an action before the player gets a "try again". The request carries an idempotency key, so the
 * retry can never apply a ball twice: if the first attempt did land, the server answers the retry with its result.
 */
export const ACTION_TIMEOUT_MS = 15_000;
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new DriverError("The league server is taking too long to answer. Your match is safe – try the ball again.", "server")), ms);
    p.then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
  });
}
const isBallAction = (a: MatchAction) => a.type === "BAT" || a.type === "BOWL";

export class DriverError extends Error {
  constructor(
    message: string,
    public kind: "offline" | "rejected" | "conflict" | "server" | "auth",
    /** "conflict" from a stale request: the authoritative current state to resync to (if the server sent it). */
    public state?: MatchState | null,
  ) { super(message); }
}

function toDriverError(e: unknown): DriverError {
  if (typeof navigator !== "undefined" && navigator.onLine === false) return new DriverError("You're offline. The match is saved on the server up to the last ball – reconnect to continue.", "offline");
  if (e instanceof ApiError) {
    if (e.status === 401) return new DriverError("Your session has expired – sign in again to continue this match.", "auth");
    if (e.status === 409) {
      const body = e.details as Partial<StaleBody> | null;
      const state = body && typeof body === "object" && body.code === "STALE_SEQ" ? body.match?.state ?? null : null;
      return new DriverError(state ? "The match had already moved on – showing the latest ball." : e.message || "The match was updated elsewhere – reload.", "conflict", state);
    }
    if (e.status >= 400 && e.status < 500) return new DriverError(e.message, "rejected");
    return new DriverError("The league server had a problem. Your match is saved up to the last completed ball – try again.", "server");
  }
  return new DriverError("Couldn't reach the league server. Check your connection and try again.", "offline");
}

/** A fresh idempotency key (matches the API's /^[A-Za-z0-9_-]{8,64}$/). */
export function newActionKey(): string {
  const c = typeof crypto !== "undefined" ? crypto : undefined;
  if (c?.randomUUID) return c.randomUUID();
  return `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;
}

/** The action that has been sent but not yet acknowledged – survives a reload (sessionStorage, this tab only). */
interface PendingAction { key: string; seq: number | null; type: MatchAction["type"] }

export class RemoteDriver implements MatchDriver {
  kind = "season" as const;
  private lastBallAt = 0;
  /** Sequence number of the last state we received from the server (null until known). */
  private seq: number | null = null;
  private inflight = false;
  constructor(private matchId: string) {}

  private get storageKey() { return `npl:pending-action:${this.matchId}`; }

  private readPending(): PendingAction | null {
    try {
      const raw = sessionStorage.getItem(this.storageKey);
      if (!raw) return null;
      const p = JSON.parse(raw) as PendingAction;
      return p && typeof p.key === "string" && typeof p.type === "string" ? p : null;
    } catch { return null; }
  }
  private writePending(p: PendingAction | null) {
    try {
      if (p) sessionStorage.setItem(this.storageKey, JSON.stringify(p));
      else sessionStorage.removeItem(this.storageKey);
    } catch { /* storage unavailable: idempotency still works within this page via the in-memory key */ }
  }

  /**
   * The server's state as loaded (page load / refresh). A remembered unacknowledged action made against an older
   * seq has been decided by the server already (applied or superseded) – it is dropped, never re-sent.
   */
  prime(seq: number | null | undefined) {
    if (seq === undefined || seq === null) return;
    if (this.seq === null || seq > this.seq) this.seq = seq;
    const p = this.readPending();
    if (p && p.seq !== null && p.seq < seq) { debugLog(`drop acknowledged pending ${p.type}@${p.seq}`); this.writePending(null); }
  }

  private call(action: MatchAction, m: ActMeta): Promise<ActionResponse> {
    const id = this.matchId;
    switch (action.type) {
      case "TOSS": return leagueApi.toss(id, action.call, m);
      case "DECIDE": return leagueApi.decide(id, action.choice, m);
      case "XI": return leagueApi.xi(id, action.players, action.keeper, action.captain, action.viceCaptain, m);
      case "FIELD": return leagueApi.field(id, action.preset, m, action.spots);
      case "BOWLER": return leagueApi.bowler(id, action.playerId, m);
      case "BAT": case "BOWL": return leagueApi.ball(id, action.input, m);
      case "REVIEW": return leagueApi.review(id, action.take, m);
      case "SIM_INNINGS": return leagueApi.simulateInnings(id, m);
      case "SIM_MATCH": return leagueApi.simulateMatch(id, m);
    }
  }

  async act(action: MatchAction): Promise<ActResult> {
    if (this.inflight) throw new DriverError("Still waiting for the previous action.", "rejected");
    this.inflight = true;
    try {
      return await this.actOnce(action);
    } finally {
      this.inflight = false;
    }
  }

  private async actOnce(action: MatchAction): Promise<ActResult> {
    const isBall = isBallAction(action);
    if (isBall) {
      const wait = this.lastBallAt + MIN_BALL_INTERVAL_MS + 60 - Date.now();
      if (wait > 0) await sleep(wait);
    }
    // A retry of the unacknowledged action (same seq, same type) reuses its key: if the first attempt did reach
    // the server, the stored result comes back instead of a second ball.
    const prev = this.readPending();
    const key = prev && prev.seq === this.seq && prev.type === action.type ? prev.key : newActionKey();
    const pending: PendingAction = { key, seq: this.seq, type: action.type };
    this.writePending(pending);
    const meta: ActMeta = { key, ...(this.seq !== null ? { seq: this.seq } : {}) };
    for (let attempt = 0; ; attempt++) {
      try {
        if (isBall) debugSubmission(`${action.type} seq=${this.seq} key=${key.slice(0, 8)}`);
        const res = await withTimeout(this.call(action, meta), ACTION_TIMEOUT_MS);
        if (isBall) this.lastBallAt = Date.now();
        this.writePending(null);
        if (typeof res.match.seq === "number") this.seq = res.match.seq;
        if (!res.match.state) throw new DriverError("The server returned no match state – reload the page.", "server");
        return { state: res.match.state, events: res.events, view: res.match };
      } catch (e) {
        // "Too fast" (429) on a ball: wait out the minimum interval and retry (same key), at most twice.
        if (isBall && e instanceof ApiError && e.status === 429 && attempt < 2) { await sleep(MIN_BALL_INTERVAL_MS + 150); continue; }
        if (e instanceof DriverError) throw e;
        const err = toDriverError(e);
        if (err.kind === "conflict" || err.kind === "rejected" || err.kind === "auth") {
          // Decided by the server (not applied / superseded): forget the key. The conflict body carries the new seq.
          this.writePending(null);
          const body = e instanceof ApiError ? (e.details as Partial<StaleBody> | null) : null;
          if (typeof body?.match?.seq === "number") this.seq = body.match.seq;
        }
        if (err.kind === "conflict" && !err.state) {
          // A 409 without the current match (e.g. an older API): fetch it, so the UI can still resync in place.
          try {
            const m = await leagueApi.match(this.matchId);
            if (typeof m.seq === "number") this.seq = m.seq;
            if (m.state) throw new DriverError("The match had already moved on – showing the latest ball.", "conflict", m.state);
          } catch (e2) { if (e2 instanceof DriverError) throw e2; }
        }
        throw err;
      }
    }
  }
}

export const EXHIBITION_KEY = "npl:exhibition:v1";

/**
 * Exhibition: the engine runs in the browser. Same contract as the server – a local sequence number (actions
 * applied) guards against an action being applied twice, and only one action runs at a time.
 */
export class LocalDriver implements MatchDriver {
  kind = "exhibition" as const;
  private seq: number;
  private inflight = false;
  constructor(private state: MatchState, private persist = true) {
    this.seq = state.actions?.length ?? 0;
  }

  /** Local sequence number (diagnostics / tests). */
  get sequence() { return this.seq; }

  async act(action: MatchAction, expectSeq: number = this.seq): Promise<ActResult> {
    if (this.inflight) throw new DriverError("Still working on the previous action.", "rejected");
    if (expectSeq !== this.seq) throw new DriverError("The match has moved on – showing the latest ball.", "conflict", this.state);
    this.inflight = true;
    try {
      if (isBallAction(action)) debugSubmission(`${action.type} local seq=${this.seq}`);
      const r = applyAction(this.state, action);
      if (!r.ok) throw new DriverError(r.error, "rejected");
      this.state = r.state;
      this.seq++;
      if (this.persist) {
        try { localStorage.setItem(EXHIBITION_KEY, JSON.stringify(r.state)); } catch { /* storage full / private mode: play on without resume */ }
      }
      return { state: r.state, events: r.events };
    } finally {
      this.inflight = false;
    }
  }
}
