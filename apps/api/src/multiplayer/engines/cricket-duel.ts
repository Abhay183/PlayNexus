import type { TurnEngine } from "./types";

/**
 * Cricket Duel – a two-innings, mind-game cricket match.
 *
 * Every ball both players pick in secret:
 *   • the batter picks a shot worth 1, 2, 3, 4 or 6 runs;
 *   • the bowler tries to read it, picking the shot they expect.
 * A correct read is a wicket; otherwise the batter scores the shot's runs.
 * Each innings is 2 overs (12 balls) or 3 wickets. The second batter chases
 * the target and the innings ends as soon as it is passed.
 */
export const CRICKET_SHOTS = [1, 2, 3, 4, 6] as const;
export const CRICKET_BALLS = 12;
export const CRICKET_WICKETS = 3;

type Pick = number | null;

interface Ball { runs: number; wicket: boolean; shot: number; read: number }

interface S {
  innings: 0 | 1;
  /** Seat batting in the first innings. Seats rotate on rematch, so this alternates. */
  firstBat: 0 | 1;
  runs: [number, number];
  wickets: [number, number];
  balls: [number, number];
  /** Secret picks for the current ball, by seat. Never sent to clients. */
  pending: [Pick, Pick];
  log: [Ball[], Ball[]];
  lastBall: (Ball & { batter: number; innings: number; ball: number }) | null;
  done: boolean;
}

const battingSeat = (s: S) => (s.innings === 0 ? s.firstBat : 1 - s.firstBat);

function inningsOver(s: S, bat: number) {
  if (s.wickets[bat] >= CRICKET_WICKETS || s.balls[bat] >= CRICKET_BALLS) return true;
  return s.innings === 1 && s.runs[bat] > s.runs[s.firstBat];
}

export const cricketDuel: TurnEngine<S, number> = {
  key: "cricket-duel",
  seats: 2,
  turnTimeMs: 20_000,
  init: () => ({
    innings: 0, firstBat: 0, runs: [0, 0], wickets: [0, 0], balls: [0, 0],
    pending: [null, null], log: [[], []], lastBall: null, done: false,
  }),
  parseMove: (raw) => (typeof raw === "number" && (CRICKET_SHOTS as readonly number[]).includes(raw) ? raw : null),
  apply(state, seat, pick) {
    if (state.done) return { error: "The match is over" };
    if (state.pending[seat] !== null) return { error: "Already locked in – waiting for your opponent" };
    const pending: [Pick, Pick] = [...state.pending];
    pending[seat] = pick;
    if (pending[0] === null || pending[1] === null) return { state: { ...state, pending } };

    // Both picks are in: bowl the ball.
    const bat = battingSeat(state);
    const shot = pending[bat]!, read = pending[1 - bat]!;
    const wicket = shot === read;
    const ball: Ball = { runs: wicket ? 0 : shot, wicket, shot, read };
    const runs: [number, number] = [...state.runs];
    const wickets: [number, number] = [...state.wickets];
    const balls: [number, number] = [...state.balls];
    const log: [Ball[], Ball[]] = [[...state.log[0]], [...state.log[1]]];
    runs[bat] += ball.runs;
    if (wicket) wickets[bat]++;
    balls[bat]++;
    log[state.innings].push(ball);

    const next: S = {
      ...state, runs, wickets, balls, log, pending: [null, null],
      lastBall: { ...ball, batter: bat, innings: state.innings, ball: balls[bat] },
    };
    if (inningsOver(next, bat)) {
      if (state.innings === 0) next.innings = 1;
      else next.done = true;
    }
    return { state: next };
  },
  outcome(s) {
    if (!s.done) return null;
    const first = s.firstBat, chaser = 1 - first;
    if (s.runs[chaser] === s.runs[first]) return { winnerSeat: null, reason: "draw" };
    return { winnerSeat: s.runs[chaser] > s.runs[first] ? chaser : first, reason: "win" };
  },
  currentSeat: battingSeat,
  actingSeats: (s) => (s.done ? [] : [0, 1].filter((seat) => s.pending[seat] === null)),
  view: (s) => ({
    innings: s.innings,
    battingSeat: battingSeat(s),
    firstBat: s.firstBat,
    runs: s.runs,
    wickets: s.wickets,
    balls: s.balls,
    target: s.innings === 1 ? s.runs[s.firstBat] + 1 : null,
    locked: [s.pending[0] !== null, s.pending[1] !== null],
    log: s.log.map((inn) => inn.map((b) => (b.wicket ? "W" : String(b.runs)))),
    lastBall: s.lastBall,
    maxBalls: CRICKET_BALLS,
    maxWickets: CRICKET_WICKETS,
    shots: CRICKET_SHOTS,
  }),
};
