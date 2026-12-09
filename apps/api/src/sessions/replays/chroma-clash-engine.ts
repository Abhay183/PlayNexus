/**
 * Server copy of the Chroma Clash engine. Keep byte-identical (below this banner)
 * with apps/web/src/games/chroma-clash/engine.ts – test/chroma-clash.test.ts enforces it.
 */
/**
 * Chroma Clash – pure rules engine, CPU players and replay verifier (no DOM, no imports).
 *
 * The SAME file runs in the browser (to drive the game) and on the API (to re-play a submitted
 * round and recompute its score), so a score is only accepted if the full action log is legal and
 * reproduces it. apps/api/src/sessions/replays/chroma-clash-engine.ts is a byte-identical copy
 * below its banner (apps/api/test/chroma-clash.test.ts enforces it).
 *
 * Determinism: every random choice (shuffle, reshuffle, CPU tie-breaks, CPU "Last card!" slips and
 * catches) comes from two seeded sfc32 streams derived from the server-issued session seed. The log
 * is the ordered list of entries applied to the state:
 *   "a"            one complete CPU turn (computed by the engine – the client cannot choose it)
 *   "d"            you draw (or, with a stacked penalty pending, take the penalty)
 *   "s"            keep the card you just drew and end your turn
 *   "p<id>[.<c>]"  you play card <id> (c = chosen colour 0..3 for wilds)
 *   "l"            you call "Last card!"
 *   "k"            you catch a CPU that forgot to call (it draws 2)
 */

export const GAME_NAME = "Chroma Clash";
export const CALL_NAME = "Last card!";
export const HAND_SIZE = 7;
export const MAX_LOG = 4000;
/** Safety valve: a round this long (practically impossible) ends as a draw with no winner. */
export const MAX_TURNS = 900;

export type Suit = 0 | 1 | 2 | 3;
export type Kind = "num" | "skip" | "rev" | "draw2" | "wild" | "wild4";
export type Difficulty = "EASY" | "NORMAL" | "HARD";
export interface Card { id: number; suit: Suit | -1; kind: Kind; value: number }
export interface Config { players: number; difficulty: Difficulty; stacking: boolean }

export const SUIT_NAMES = ["Violet", "Cyan", "Amber", "Rose"] as const;
export const KIND_NAMES: Record<Kind, string> = { num: "", skip: "Skip", rev: "Reverse", draw2: "+2", wild: "Wild", wild4: "Wild +4" };

/* ------------------------------------------------------------------ deck */

function buildDeck(): Card[] {
  const d: Card[] = [];
  let id = 0;
  for (let s = 0; s < 4; s++) {
    const suit = s as Suit;
    d.push({ id: id++, suit, kind: "num", value: 0 });
    for (let v = 1; v <= 9; v++) for (let k = 0; k < 2; k++) d.push({ id: id++, suit, kind: "num", value: v });
    for (const kind of ["skip", "rev", "draw2"] as const) for (let k = 0; k < 2; k++) d.push({ id: id++, suit, kind, value: -1 });
  }
  for (let k = 0; k < 4; k++) d.push({ id: id++, suit: -1, kind: "wild", value: -1 });
  for (let k = 0; k < 4; k++) d.push({ id: id++, suit: -1, kind: "wild4", value: -1 });
  return d;
}

/** All 108 cards, indexed by id. */
export const DECK: readonly Card[] = buildDeck();
export const card = (id: number): Card => DECK[id];
export const isWild = (c: Card) => c.kind === "wild" || c.kind === "wild4";

export function cardPoints(c: Card): number {
  if (c.kind === "num") return c.value;
  if (isWild(c)) return 50;
  return 20;
}

export function cardLabel(c: Card): string {
  if (isWild(c)) return KIND_NAMES[c.kind];
  return `${SUIT_NAMES[c.suit as Suit]} ${c.kind === "num" ? c.value : KIND_NAMES[c.kind]}`;
}

/* ------------------------------------------------------------------ rng */

function hash128(str: string): [number, number, number, number] {
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
    h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
    h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
  return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
}

/** sfc32 – small, fast and identical on every JS engine (integer maths only). */
export class Rng {
  private a: number; private b: number; private c: number; private d: number;
  constructor(seed: string) {
    [this.a, this.b, this.c, this.d] = hash128(seed);
    for (let i = 0; i < 12; i++) this.next();
  }
  next(): number {
    const t = (((this.a + this.b) | 0) + this.d) | 0;
    this.d = (this.d + 1) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.c = (this.c + t) | 0;
    return t >>> 0;
  }
  /** Uniform integer in [0, n). */
  int(n: number): number { return this.next() % n; }
  /** True with probability pct / 100 (integer percent keeps it exact). */
  chance(pct: number): boolean { return this.int(100) < pct; }
}

function shuffle(ids: number[], rng: Rng): void {
  for (let i = ids.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const t = ids[i]; ids[i] = ids[j]; ids[j] = t;
  }
}

/* ------------------------------------------------------------------ state */

export interface Seat {
  hand: number[];
  /** Colours this seat is publicly known to lack (it drew instead of matching them). */
  lacks: boolean[];
}

export type Phase = "play" | "drawn" | "over";

export interface State {
  cfg: Config;
  deckRng: Rng;
  aiRng: Rng;
  /** Top of the pile is the END of the array. */
  drawPile: number[];
  discard: number[];
  color: Suit;
  dir: 1 | -1;
  turn: number;
  seats: Seat[];
  phase: Phase;
  /** Card drawn this turn that may still be played (phase "drawn"). */
  drawn: number | null;
  /** Stacked penalty waiting for the current player (stacking house rule only). */
  pending: number;
  /** Seat holding one card without having called "Last card!" (catchable), or null. */
  uncalled: number | null;
  winner: number | null;
  turns: number;
  log: string[];
}

export type Ev =
  | { k: "play"; seat: number; card: number; color: Suit }
  | { k: "draw"; seat: number; cards: number[]; why: "turn" | "penalty" | "caught" }
  | { k: "skip"; seat: number }
  | { k: "reverse"; dir: 1 | -1 }
  | { k: "pass"; seat: number }
  | { k: "call"; seat: number }
  | { k: "catch"; by: number; target: number }
  | { k: "stack"; seat: number; pending: number }
  | { k: "reshuffle" }
  | { k: "over"; winner: number | null };

export class RuleError extends Error {}

export function normaliseConfig(players: number, difficulty: Difficulty, stacking: boolean): Config {
  return { players: Math.max(2, Math.min(4, Math.floor(players))), difficulty, stacking: !!stacking };
}

export function newGame(seed: string, cfg: Config): State {
  const deckRng = new Rng(`${seed}|deck`);
  const aiRng = new Rng(`${seed}|ai`);
  const pile = DECK.map((c) => c.id);
  shuffle(pile, deckRng);
  const seats: Seat[] = [];
  for (let i = 0; i < cfg.players; i++) seats.push({ hand: [], lacks: [false, false, false, false] });
  for (let r = 0; r < HAND_SIZE; r++) for (const s of seats) s.hand.push(pile.pop()!);
  // Turn up the first number card; any other card goes to the bottom of the pile.
  let start = pile.pop()!;
  while (card(start).kind !== "num") { pile.unshift(start); start = pile.pop()!; }
  return {
    cfg, deckRng, aiRng, drawPile: pile, discard: [start], color: card(start).suit as Suit, dir: 1, turn: 0, seats,
    phase: "play", drawn: null, pending: 0, uncalled: null, winner: null, turns: 0, log: [],
  };
}

export const top = (s: State): Card => card(s.discard[s.discard.length - 1]);
export const nextSeat = (s: State, from: number, steps = 1): number => {
  const n = s.cfg.players;
  return (((from + s.dir * steps) % n) + n) % n;
};
export const isHumanTurn = (s: State) => s.phase !== "over" && s.turn === 0;

/* ------------------------------------------------------------------ legality */

/** Why `id` can't be played by `seat` right now, or null if it can. Human-readable (shown in the UI). */
export function whyIllegal(s: State, seat: number, id: number): string | null {
  if (s.phase === "over") return "The round is over";
  if (s.turn !== seat) return "Wait for your turn";
  if (!s.seats[seat].hand.includes(id)) return "That card isn't in your hand";
  const c = card(id), t = top(s);
  if (s.phase === "drawn" && id !== s.drawn) return "You can only play the card you just drew – or keep it";
  if (s.pending > 0) {
    if (c.kind === "wild4") return null;
    if (c.kind === "draw2" && t.kind === "draw2") return null;
    return `A +${s.pending} is coming your way – stack a ${t.kind === "draw2" ? "+2 or +4" : "+4"} or draw`;
  }
  if (c.kind === "wild") return null;
  if (c.kind === "wild4") {
    const hold = s.seats[seat].hand.some((h) => card(h).suit === s.color);
    return hold ? `Wild +4 only when you hold no ${SUIT_NAMES[s.color]} card` : null;
  }
  if (c.suit === s.color) return null;
  if (c.kind === "num" && t.kind === "num" && t.value === c.value) return null;
  if (c.kind !== "num" && c.kind === t.kind) return null;
  const sym = t.kind === "num" ? String(t.value) : isWild(t) ? null : KIND_NAMES[t.kind];
  return `Needs ${SUIT_NAMES[s.color]}${sym !== null ? ` or a ${sym}` : ""}`;
}

export const canPlay = (s: State, seat: number, id: number) => whyIllegal(s, seat, id) === null;
export const legalPlays = (s: State, seat: number) => s.seats[seat].hand.filter((id) => canPlay(s, seat, id));

/* ------------------------------------------------------------------ mechanics */

function reshuffle(s: State, evs: Ev[]): void {
  if (s.discard.length <= 1) return;
  const keep = s.discard.pop()!;
  const pile = s.discard;
  shuffle(pile, s.deckRng);
  s.drawPile = pile.concat(s.drawPile);
  s.discard = [keep];
  evs.push({ k: "reshuffle" });
}

function drawCards(s: State, seat: number, n: number, why: "turn" | "penalty" | "caught", evs: Ev[]): number[] {
  const got: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!s.drawPile.length) reshuffle(s, evs);
    if (!s.drawPile.length) break;
    got.push(s.drawPile.pop()!);
  }
  s.seats[seat].hand.push(...got);
  if (s.uncalled === seat && s.seats[seat].hand.length > 1) s.uncalled = null;
  if (why !== "turn" && got.length) s.seats[seat].lacks = [false, false, false, false];
  evs.push({ k: "draw", seat, cards: got, why });
  return got;
}

function advance(s: State, extra: number, evs: Ev[]): void {
  s.turn = nextSeat(s, s.turn, 1 + extra);
  s.phase = "play";
  s.drawn = null;
  s.turns++;
  // The catch window for a seat closes when its next turn begins.
  if (s.uncalled === s.turn) s.uncalled = null;
  if (s.turns >= MAX_TURNS) { s.phase = "over"; s.winner = null; evs.push({ k: "over", winner: null }); }
}

function finishRound(s: State, seat: number, evs: Ev[]): void {
  s.phase = "over";
  s.winner = seat;
  s.uncalled = null;
  s.drawn = null;
  evs.push({ k: "over", winner: seat });
}

function playCard(s: State, seat: number, id: number, chosen: Suit | null, evs: Ev[]): void {
  const why = whyIllegal(s, seat, id);
  if (why) throw new RuleError(why);
  const c = card(id);
  if (isWild(c) && chosen === null) throw new RuleError("Pick a colour for the wild");
  const hand = s.seats[seat].hand;
  hand.splice(hand.indexOf(id), 1);
  s.discard.push(id);
  s.color = isWild(c) ? (chosen as Suit) : (c.suit as Suit);
  s.seats[seat].lacks[s.color] = false; // it just played (or named) this colour
  evs.push({ k: "play", seat, card: id, color: s.color });
  if (hand.length === 1) s.uncalled = seat;
  else if (s.uncalled === seat) s.uncalled = null;

  const n = s.cfg.players;
  const victim = nextSeat(s, seat);
  const penalty = c.kind === "draw2" ? 2 : c.kind === "wild4" ? 4 : 0;

  if (hand.length === 0) {
    // A finishing +2/+4 still lands before the cards are counted.
    if (penalty) { drawCards(s, victim, s.pending + penalty, "penalty", evs); s.pending = 0; }
    finishRound(s, seat, evs);
    return;
  }
  if (penalty) {
    if (s.cfg.stacking) {
      s.pending += penalty;
      evs.push({ k: "stack", seat: victim, pending: s.pending });
      advance(s, 0, evs);
    } else {
      drawCards(s, victim, penalty, "penalty", evs);
      evs.push({ k: "skip", seat: victim });
      advance(s, 1, evs);
    }
    return;
  }
  if (c.kind === "skip" || (c.kind === "rev" && n === 2)) {
    evs.push({ k: "skip", seat: victim });
    advance(s, 1, evs);
    return;
  }
  if (c.kind === "rev") {
    s.dir = s.dir === 1 ? -1 : 1;
    evs.push({ k: "reverse", dir: s.dir });
  }
  advance(s, 0, evs);
}

/** Draw for the turn: take a stacked penalty, or draw one card (which may then be played). */
function drawForTurn(s: State, seat: number, evs: Ev[]): number | null {
  if (s.pending > 0) {
    drawCards(s, seat, s.pending, "penalty", evs);
    s.pending = 0;
    evs.push({ k: "skip", seat });
    advance(s, 0, evs);
    return null;
  }
  s.seats[seat].lacks[s.color] = true;
  const [got] = drawCards(s, seat, 1, "turn", evs);
  if (got !== undefined && (canPlayDrawn(s, seat, got))) {
    s.phase = "drawn";
    s.drawn = got;
    return got;
  }
  evs.push({ k: "pass", seat });
  advance(s, 0, evs);
  return null;
}

function canPlayDrawn(s: State, seat: number, id: number): boolean {
  const prev = s.phase;
  s.phase = "drawn"; s.drawn = id;
  const ok = canPlay(s, seat, id);
  s.phase = prev; s.drawn = null;
  return ok;
}

/* ------------------------------------------------------------------ CPU */

interface AiProfile { forgetPct: number; catchPct: number; playDrawnPct: number; stackPct: number }
const PROFILES: Record<Difficulty, AiProfile> = {
  EASY: { forgetPct: 30, catchPct: 35, playDrawnPct: 70, stackPct: 60 },
  NORMAL: { forgetPct: 0, catchPct: 65, playDrawnPct: 100, stackPct: 100 },
  HARD: { forgetPct: 0, catchPct: 90, playDrawnPct: 100, stackPct: 100 },
};
export const aiProfile = (d: Difficulty) => PROFILES[d];

function suitCounts(hand: number[], except = -1): number[] {
  const n = [0, 0, 0, 0];
  for (const id of hand) if (id !== except) { const c = card(id); if (c.suit >= 0) n[c.suit]++; }
  return n;
}

/** Best colour to name after a wild. */
function pickColor(s: State, seat: number, playing: number): Suit {
  const d = s.cfg.difficulty;
  const counts = suitCounts(s.seats[seat].hand, playing);
  if (d === "EASY" && s.aiRng.chance(50)) return s.aiRng.int(4) as Suit;
  const nxt = s.seats[nextSeat(s, seat)];
  let best: Suit = 0, bestScore = -1e9;
  const start = s.aiRng.int(4); // random tie-break order
  for (let k = 0; k < 4; k++) {
    const col = ((start + k) % 4) as Suit;
    let sc = counts[col] * 10;
    if (d === "HARD") {
      if (nxt.lacks[col]) sc += 8;
      // value of the cards we could follow with
      for (const id of s.seats[seat].hand) if (id !== playing && card(id).suit === col) sc += cardPoints(card(id)) / 10;
    }
    if (sc > bestScore) { bestScore = sc; best = col; }
  }
  return best;
}

/** Heuristic value of playing `id` now (higher is better). */
function moveScore(s: State, seat: number, id: number): number {
  const d = s.cfg.difficulty;
  const c = card(id);
  const hand = s.seats[seat].hand;
  const n = s.cfg.players;
  const nxtSeat = nextSeat(s, seat);
  const nxt = s.seats[nxtSeat].hand.length;
  const minOpp = Math.min(...s.seats.filter((_, i) => i !== seat).map((o) => o.hand.length));
  let sc = 0;
  if (c.kind === "num") sc = 10 + c.value * 0.5;
  else if (c.kind === "wild") sc = hand.length <= 2 ? 6 : -20;
  else if (c.kind === "wild4") sc = hand.length <= 2 ? 8 : -30;
  else sc = 12;
  if (c.suit === s.color) sc += 2;
  const attacking = c.kind === "skip" || c.kind === "draw2" || c.kind === "wild4" || (c.kind === "rev" && n === 2);
  if (nxt <= 2 && attacking) sc += c.kind === "wild4" ? 45 : 28;
  if (d === "HARD") {
    // Dump high-value cards when anyone is close to going out.
    if (minOpp <= 2) sc += cardPoints(c) / 4;
    // Leave the next player on a colour they are known to lack.
    const resulting = isWild(c) ? -1 : c.suit;
    if (resulting >= 0 && s.seats[nxtSeat].lacks[resulting]) sc += 9;
    // Reverse away from a player about to win, towards one with a big hand.
    if (c.kind === "rev" && n > 2) {
      const prev = s.seats[nextSeat(s, seat, -1)].hand.length;
      sc += nxt <= 2 ? 20 : prev <= 2 ? -20 : 0;
    }
    // Look one move ahead: how many of our remaining cards could follow this one?
    if (!isWild(c)) {
      let follow = 0;
      for (const h of hand) {
        if (h === id) continue;
        const f = card(h);
        if (f.suit === c.suit || (f.kind === "num" ? c.kind === "num" && f.value === c.value : f.kind === c.kind && !isWild(f))) follow++;
      }
      sc += Math.min(follow, 4) * 3;
    }
    // Two players: Skip / Reverse / +2 are a free extra turn – best when we can follow up.
    if (n === 2 && attacking && c.kind !== "wild4" && hand.length > 2) sc += 6;
    // Save wilds as escapes; the +4 is a finisher, not an opener.
    if (c.kind === "wild4" && nxt > 3 && hand.length > 2) sc -= 15;
    if (isWild(c) && hand.length > 2) sc -= 15;
    // Pressure whoever is closest to going out when they are next.
    if (attacking && nxt <= minOpp && nxt <= 4) sc += 10;
  }
  return sc;
}

function chooseCard(s: State, seat: number, legal: number[]): number {
  if (s.cfg.difficulty === "EASY") return legal[s.aiRng.int(legal.length)];
  let best = legal[0], bestScore = -1e9;
  const start = s.aiRng.int(legal.length);
  for (let k = 0; k < legal.length; k++) {
    const id = legal[(start + k) % legal.length];
    const sc = moveScore(s, seat, id);
    if (sc > bestScore) { bestScore = sc; best = id; }
  }
  return best;
}

function aiPlay(s: State, seat: number, id: number, evs: Ev[]): void {
  const prof = PROFILES[s.cfg.difficulty];
  const chosen = isWild(card(id)) ? pickColor(s, seat, id) : null;
  playCard(s, seat, id, chosen, evs);
  if (s.uncalled === seat && !s.aiRng.chance(prof.forgetPct)) {
    s.uncalled = null;
    evs.push({ k: "call", seat });
  }
}

/** One complete CPU turn for the seat whose turn it is. */
function aiTurn(s: State, evs: Ev[]): void {
  const seat = s.turn;
  const prof = PROFILES[s.cfg.difficulty];
  if (s.uncalled !== null && s.uncalled !== seat && s.aiRng.chance(prof.catchPct)) {
    const target = s.uncalled;
    s.uncalled = null;
    evs.push({ k: "catch", by: seat, target });
    drawCards(s, target, 2, "caught", evs);
  }
  const legal = legalPlays(s, seat);
  if (s.pending > 0) {
    if (legal.length && s.aiRng.chance(prof.stackPct)) aiPlay(s, seat, chooseCard(s, seat, legal), evs);
    else drawForTurn(s, seat, evs);
    return;
  }
  if (legal.length) { aiPlay(s, seat, chooseCard(s, seat, legal), evs); return; }
  const got = drawForTurn(s, seat, evs);
  if (got !== null) {
    if (s.aiRng.chance(prof.playDrawnPct)) aiPlay(s, seat, got, evs);
    else { evs.push({ k: "pass", seat }); advance(s, 0, evs); }
  }
}

/* ------------------------------------------------------------------ apply */

const ENTRY = /^(a|d|s|l|k|p\d{1,3}(\.[0-3])?)$/;

/** Apply one log entry (see the header). Throws RuleError if it is not legal now. Records it in s.log. */
export function apply(s: State, entry: string): Ev[] {
  if (typeof entry !== "string" || !ENTRY.test(entry)) throw new RuleError("Malformed entry");
  if (s.phase === "over") throw new RuleError("The round is over");
  const evs: Ev[] = [];
  const t = entry[0];
  if (t === "a") {
    if (s.turn === 0) throw new RuleError("It is your turn");
    aiTurn(s, evs);
  } else if (t === "l") {
    if (s.uncalled !== 0) throw new RuleError("Nothing to call");
    s.uncalled = null;
    evs.push({ k: "call", seat: 0 });
  } else if (t === "k") {
    if (s.uncalled === null || s.uncalled === 0) throw new RuleError("Nobody to catch");
    const target = s.uncalled;
    s.uncalled = null;
    evs.push({ k: "catch", by: 0, target });
    drawCards(s, target, 2, "caught", evs);
  } else {
    if (s.turn !== 0) throw new RuleError("Wait for your turn");
    if (t === "d") {
      if (s.phase !== "play") throw new RuleError("You already drew");
      drawForTurn(s, 0, evs);
    } else if (t === "s") {
      if (s.phase !== "drawn") throw new RuleError("Nothing to keep");
      evs.push({ k: "pass", seat: 0 });
      advance(s, 0, evs);
    } else {
      const [idPart, colPart] = entry.slice(1).split(".");
      const id = Number(idPart);
      if (!(id >= 0 && id < DECK.length)) throw new RuleError("Unknown card");
      const wild = isWild(card(id));
      if (wild !== (colPart !== undefined)) throw new RuleError(wild ? "Pick a colour for the wild" : "Only wilds take a colour");
      playCard(s, 0, id, wild ? (Number(colPart) as Suit) : null, evs);
    }
  }
  s.log.push(entry);
  return evs;
}

/* ------------------------------------------------------------------ scoring */

export const handPoints = (hand: number[]) => hand.reduce((sum, id) => sum + cardPoints(card(id)), 0);

/** Points for the round winner: everything left in the other hands. 0 if nobody went out. */
export function roundPoints(s: State): number {
  if (s.winner === null) return 0;
  return s.seats.reduce((sum, seat, i) => (i === s.winner ? sum : sum + handPoints(seat.hand)), 0);
}

/** Your score: the round points if you won, otherwise 0. */
export const humanScore = (s: State) => (s.winner === 0 ? roundPoints(s) : 0);

/* ------------------------------------------------------------------ replay */

export interface Proof { v: 1; players: number; stacking: boolean; log: string[] }
export type Verdict =
  | { ok: true; score: number; won: boolean; winner: number | null; state: State }
  | { ok: false; reason: string; detail?: string };

export function makeProof(s: State): Proof {
  return { v: 1, players: s.cfg.players, stacking: s.cfg.stacking, log: s.log.slice() };
}

/** Re-play a submitted round from the seed and return the score it really produced. */
export function verifyProof(seed: string, difficulty: Difficulty, raw: unknown): Verdict {
  if (!raw || typeof raw !== "object") return { ok: false, reason: "replay_missing" };
  const p = raw as Partial<Proof>;
  if (p.v !== 1 || !Number.isInteger(p.players) || (p.players as number) < 2 || (p.players as number) > 4
    || typeof p.stacking !== "boolean" || !Array.isArray(p.log) || p.log.length > MAX_LOG) {
    return { ok: false, reason: "replay_malformed" };
  }
  const s = newGame(seed, normaliseConfig(p.players as number, difficulty, p.stacking));
  for (let i = 0; i < p.log.length; i++) {
    try { apply(s, p.log[i]); }
    catch (e) { return { ok: false, reason: "replay_illegal", detail: `#${i} ${String(p.log[i]).slice(0, 12)}: ${(e as Error).message}` }; }
  }
  if (s.phase !== "over") return { ok: false, reason: "replay_incomplete" };
  return { ok: true, score: humanScore(s), won: s.winner === 0, winner: s.winner, state: s };
}
