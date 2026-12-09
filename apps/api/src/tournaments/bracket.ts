/**
 * Pure tournament logic: bracket generation, advancement and standings.
 * No I/O here so every rule is unit-tested (see test/tournaments.test.ts).
 *
 * Conventions
 * - Players are user ids. `null` in a slot means "not decided yet" (or a bye in round 1).
 * - Matches are addressed by (round, position); rounds start at 1, positions at 0.
 * - In single elimination the winner of (r, p) moves to (r + 1, floor(p / 2)), slot p % 2
 *   (0 = playerA, 1 = playerB).
 */
import { randomInt } from "crypto";

export type PlannedStatus = "PENDING" | "READY" | "BYE";

export interface PlannedMatch {
  round: number;
  position: number;
  playerA: string | null;
  playerB: string | null;
  status: PlannedStatus;
  /** Set for byes: the player who advances without playing. */
  winner: string | null;
  /** Where the winner goes; null for the final / round-robin games. */
  next: { round: number; position: number; slot: 0 | 1 } | null;
}

/** Unbiased Fisher–Yates shuffle using the server's CSPRNG (seeding must not be client-influenced). */
export function secureShuffle<T>(items: readonly T[], rand: (maxExclusive: number) => number = randomInt): T[] {
  const a = [...items];
  for (let i = a.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const nextPowerOfTwo = (n: number) => {
  let p = 1;
  while (p < n) p *= 2;
  return p;
};

/**
 * Standard bracket order of seeds for a field of `size` (a power of two), e.g.
 * 4 → [1,4,2,3], 8 → [1,8,4,5,2,7,3,6]. Seed 1 and 2 can only meet in the final,
 * and the highest seeds face the lowest – so byes (the "missing" lowest seeds) are
 * always paired with real players and never with each other.
 */
export function seedOrder(size: number): number[] {
  if (size < 1 || (size & (size - 1)) !== 0) throw new Error("size must be a power of two");
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

/** Number of rounds in a single-elimination bracket for n players. */
export const eliminationRounds = (n: number) => Math.log2(nextPowerOfTwo(Math.max(2, n)));

/**
 * Single-elimination bracket. `seeded` is the player list in seed order (index 0 = seed 1);
 * the service shuffles it with `secureShuffle` first, so seeding is random.
 * Byes go to the top seeds; bye winners are already placed into round 2.
 */
export function buildSingleElimination(seeded: readonly string[]): PlannedMatch[] {
  const n = seeded.length;
  if (n < 2) throw new Error("A bracket needs at least 2 players");
  if (new Set(seeded).size !== n) throw new Error("Duplicate players");
  const size = nextPowerOfTwo(n);
  const rounds = Math.log2(size);
  const order = seedOrder(size);
  const matches: PlannedMatch[] = [];
  const at = (round: number, position: number) => matches.find((m) => m.round === round && m.position === position)!;

  for (let r = 1; r <= rounds; r++) {
    const count = size / 2 ** r;
    for (let p = 0; p < count; p++) {
      matches.push({
        round: r, position: p, playerA: null, playerB: null, status: "PENDING", winner: null,
        next: r < rounds ? { round: r + 1, position: Math.floor(p / 2), slot: (p % 2) as 0 | 1 } : null,
      });
    }
  }
  for (let p = 0; p < size / 2; p++) {
    const m = at(1, p);
    const sa = order[2 * p], sb = order[2 * p + 1];
    m.playerA = sa <= n ? seeded[sa - 1] : null;
    m.playerB = sb <= n ? seeded[sb - 1] : null;
    if (m.playerA && m.playerB) m.status = "READY";
    else {
      // seedOrder guarantees at most one side is a bye.
      m.status = "BYE";
      m.winner = m.playerA ?? m.playerB;
      const next = at(m.next!.round, m.next!.position);
      Object.assign(next, placeWinner(next, m.next!.slot, m.winner!));
    }
  }
  return matches;
}

/** Puts a winner into the given slot of the next match and recomputes its status. */
export function placeWinner(next: { playerA: string | null; playerB: string | null }, slot: 0 | 1, winner: string) {
  const playerA = slot === 0 ? winner : next.playerA;
  const playerB = slot === 1 ? winner : next.playerB;
  return { playerA, playerB, status: (playerA && playerB ? "READY" : "PENDING") as PlannedStatus };
}

/**
 * Final placing of a player knocked out in `round` of a `rounds`-round bracket:
 * final loser = 2, semi-final losers = 3 (shared), quarter-final losers = 5, …
 */
export const eliminationRank = (round: number, rounds: number) => 2 ** (rounds - round) + 1;

/** Human label for a single-elimination round. */
export function roundLabel(round: number, rounds: number) {
  const left = rounds - round;
  if (left === 0) return "Final";
  if (left === 1) return "Semi-finals";
  if (left === 2) return "Quarter-finals";
  return `Round ${round}`;
}

/**
 * Round-robin schedule (circle method): every pair meets exactly once, nobody plays twice
 * in a round, and with an odd field one player sits out each round. Who is playerA
 * (moves first in most engines) alternates so it's spread evenly.
 */
export function buildRoundRobin(players: readonly string[]): PlannedMatch[] {
  const n = players.length;
  if (n < 2) throw new Error("A round robin needs at least 2 players");
  if (new Set(players).size !== n) throw new Error("Duplicate players");
  const ring: (string | null)[] = [...players];
  if (ring.length % 2) ring.push(null);
  const m = ring.length;
  const out: PlannedMatch[] = [];
  for (let r = 0; r < m - 1; r++) {
    let position = 0;
    for (let i = 0; i < m / 2; i++) {
      let a = ring[i], b = ring[m - 1 - i];
      if (a === null || b === null) continue;
      if ((r + i) % 2 === 1) [a, b] = [b, a];
      out.push({ round: r + 1, position: position++, playerA: a, playerB: b, status: "READY", winner: null, next: null });
    }
    // Keep ring[0] fixed, rotate the rest clockwise.
    ring.splice(1, 0, ring.pop()!);
  }
  return out;
}

export const RR_POINTS = { win: 3, draw: 1, loss: 0 } as const;

export interface RRResult { playerA: string; playerB: string; winner: string | null; completed: boolean }
export interface StandingRow { userId: string; played: number; wins: number; draws: number; losses: number; points: number; rank: number }

/**
 * Round-robin table. Win 3 / draw 1 / loss 0.
 * Tiebreak order: points → head-to-head points among the tied players → wins → seed
 * (the random draw made at start). Players still tied after head-to-head share nothing:
 * the seed makes the order total and deterministic.
 */
export function computeStandings(players: readonly { userId: string; seed: number }[], results: readonly RRResult[]): StandingRow[] {
  const rows = new Map<string, StandingRow>(players.map((p) => [p.userId, { userId: p.userId, played: 0, wins: 0, draws: 0, losses: 0, points: 0, rank: 0 }]));
  const done = results.filter((r) => r.completed);
  for (const r of done) {
    const a = rows.get(r.playerA), b = rows.get(r.playerB);
    if (!a || !b) continue;
    a.played++; b.played++;
    if (r.winner === null) { a.draws++; b.draws++; a.points += RR_POINTS.draw; b.points += RR_POINTS.draw; }
    else {
      const [w, l] = r.winner === r.playerA ? [a, b] : [b, a];
      w.wins++; l.losses++; w.points += RR_POINTS.win;
    }
  }
  const seed = new Map(players.map((p) => [p.userId, p.seed]));
  const h2h = (id: string, group: Set<string>) => {
    let pts = 0;
    for (const r of done) {
      if (!group.has(r.playerA) || !group.has(r.playerB) || (r.playerA !== id && r.playerB !== id)) continue;
      pts += r.winner === null ? RR_POINTS.draw : r.winner === id ? RR_POINTS.win : RR_POINTS.loss;
    }
    return pts;
  };
  const list = [...rows.values()];
  const byPoints = new Map<number, Set<string>>();
  for (const r of list) byPoints.set(r.points, (byPoints.get(r.points) ?? new Set()).add(r.userId));
  const h2hPts = new Map(list.map((r) => [r.userId, h2h(r.userId, byPoints.get(r.points)!)]));
  list.sort((x, y) =>
    y.points - x.points
    || h2hPts.get(y.userId)! - h2hPts.get(x.userId)!
    || y.wins - x.wins
    || seed.get(x.userId)! - seed.get(y.userId)!);
  list.forEach((r, i) => (r.rank = i + 1));
  return list;
}
