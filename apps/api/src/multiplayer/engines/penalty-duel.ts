import type { TurnEngine } from "./types";

/**
 * Penalty Duel – a live shootout. Players alternate between shooter and
 * keeper. For each kick both pick in secret: the shooter aims left, centre or
 * right; the keeper dives left, centre or right (zones as seen from the
 * penalty spot). Same zone = saved, otherwise it's a goal.
 * Five kicks each, decided early when one side can't catch up, then sudden
 * death in pairs. After 15 kicks each with nothing between them it's a draw.
 */
export const PENALTY_ZONES = 3;
const REGULATION = 5;
const MAX_KICKS = 30;

type Pick = number | null;
interface Kick { shooter: number; aim: number; dive: number; goal: boolean }

interface S {
  kicks: Kick[];
  goals: [number, number];
  pending: [Pick, Pick];
  done: boolean;
}

const shooterOf = (kickIndex: number) => kickIndex % 2;

function decided(kicks: Kick[], goals: [number, number]) {
  const n = kicks.length;
  if (n <= REGULATION * 2) {
    const taken = [Math.ceil(n / 2), Math.floor(n / 2)];
    const left = [REGULATION - taken[0], REGULATION - taken[1]];
    return goals[0] > goals[1] + left[1] || goals[1] > goals[0] + left[0];
  }
  // Sudden death: decided after each completed pair.
  return n % 2 === 0 && (goals[0] !== goals[1] || n >= MAX_KICKS);
}

export const penaltyDuel: TurnEngine<S, number> = {
  key: "penalty-duel",
  seats: 2,
  turnTimeMs: 15_000,
  init: () => ({ kicks: [], goals: [0, 0], pending: [null, null], done: false }),
  parseMove: (raw) => (Number.isInteger(raw) && (raw as number) >= 0 && (raw as number) < PENALTY_ZONES ? (raw as number) : null),
  apply(state, seat, zone) {
    if (state.done) return { error: "The shootout is over" };
    if (state.pending[seat] !== null) return { error: "Already locked in – waiting for your opponent" };
    const pending: [Pick, Pick] = [...state.pending];
    pending[seat] = zone;
    if (pending[0] === null || pending[1] === null) return { state: { ...state, pending } };

    const shooter = shooterOf(state.kicks.length);
    const aim = pending[shooter]!, dive = pending[1 - shooter]!;
    const kick: Kick = { shooter, aim, dive, goal: aim !== dive };
    const kicks = [...state.kicks, kick];
    const goals: [number, number] = [...state.goals];
    if (kick.goal) goals[shooter]++;
    return { state: { kicks, goals, pending: [null, null], done: decided(kicks, goals) } };
  },
  outcome(s) {
    if (!s.done) return null;
    if (s.goals[0] === s.goals[1]) return { winnerSeat: null, reason: "draw" };
    return { winnerSeat: s.goals[0] > s.goals[1] ? 0 : 1, reason: "win" };
  },
  currentSeat: (s) => shooterOf(s.kicks.length),
  actingSeats: (s) => (s.done ? [] : [0, 1].filter((seat) => s.pending[seat] === null)),
  view: (s) => ({
    shooterSeat: shooterOf(s.kicks.length),
    goals: s.goals,
    kicks: s.kicks,
    locked: [s.pending[0] !== null, s.pending[1] !== null],
    suddenDeath: s.kicks.length >= REGULATION * 2,
    regulation: REGULATION,
  }),
};
