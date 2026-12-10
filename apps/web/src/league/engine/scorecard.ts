/**
 * Full scorecards derived from the ball log (MIRRORED – see types.ts).
 */
import { oversString } from "./match";
import { reviewsLeftIn } from "./review";
import { indexRoster } from "./roster";
import type { BallEvent, DismissalKind, InningsState, MatchResult, MatchState, Player, Roster, TossState } from "./types";

export interface BattingLine {
  playerId: string;
  name: string;
  short: string;
  position: number;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  /** Strike rate, 2 dp (0 if no balls faced). */
  sr: number;
  out: boolean;
  /** "c Kumar b Fraser", "not out", ... */
  dismissal: string;
  kind: DismissalKind | null;
  bowler: string | null;
}

export interface BowlingLine {
  playerId: string;
  name: string;
  short: string;
  /** Legal balls. */
  balls: number;
  /** "3.4" */
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  /** Runs per over, 2 dp. */
  econ: number;
  wides: number;
  noBalls: number;
  dots: number;
}

export interface FallOfWicket { wicket: number; runs: number; over: string; playerId: string; name: string }
export interface Partnership { wicket: number; runs: number; balls: number; batters: [string, string]; unbroken: boolean }
export interface OverSummary { over: number; runs: number; wickets: number; bowler: string; cumulative: number }
export interface FieldingLine {
  catches: number; stumpings: number; runOuts: number;
  /** v4 only (keys present only when non-zero): catches put down, missed run-out chances, runs-saving stops on the rope / in the ring. */
  drops?: number; missedRunOuts?: number; saves?: number;
}

export interface InningsCard {
  index: number;
  superOver: number;
  battingTeam: string;
  bowlingTeam: string;
  runs: number;
  wickets: number;
  legal: number;
  overs: string;
  maxOvers: number;
  allOut: boolean;
  target: number | null;
  batting: BattingLine[];
  didNotBat: string[];
  bowling: BowlingLine[];
  extras: { wides: number; noBalls: number; byes: number; legByes: number; total: number };
  fallOfWickets: FallOfWicket[];
  partnerships: Partnership[];
  /** Over-by-over runs (worm / Manhattan). */
  overByOver: OverSummary[];
  fielding: Record<string, FieldingLine>;
  /** v5 only (absent for older engines): DRS reviews per side and third-umpire referrals in this innings. */
  reviews?: { batting: ReviewCount; fielding: ReviewCount; thirdUmpire: { out: number; notOut: number } };
}

/** v5: DRS use of one side in an innings (`left` = unsuccessful reviews still available). */
export interface ReviewCount { taken: number; overturned: number; umpiresCall: number; lost: number; left: number }

export interface Scorecard {
  matchId: string;
  home: string;
  away: string;
  overs: number;
  toss: TossState | null;
  /** Playing XIs (batting order) per team. */
  xi: Record<string, string[]>;
  keepers: Record<string, string>;
  /** v3: captain / vice-captain per team (absent for older matches). */
  captains?: Record<string, { captain: string; viceCaptain: string }>;
  /** v3: pitch + weather. */
  conditions?: MatchState["config"]["conditions"];
  innings: InningsCard[];
  superOvers: InningsCard[];
  result: MatchResult | null;
  /** Highest match MVP points (see season.ts mvpFromCard). */
  playerOfMatch: string | null;
}

const r2 = (v: number) => Math.round(v * 100) / 100;

function dismissalText(short: (id: string) => string, kind: DismissalKind, bowler: string | null, fielder: string | null, keeper: string): string {
  const f = fielder ? short(fielder) : "";
  const b = bowler ? short(bowler) : "";
  switch (kind) {
    case "bowled": return `b ${b}`;
    case "lbw": return `lbw b ${b}`;
    case "stumped": return `st †${f} b ${b}`;
    case "run_out": return `run out (${f})`;
    case "hit_wicket": return `hit wicket b ${b}`;
    case "caught":
      if (fielder === bowler) return `c & b ${b}`;
      return `c ${fielder === keeper ? "†" : ""}${f} b ${b}`;
  }
}

export function inningsCard(inn: InningsState, keeper: string, roster: Roster): InningsCard {
  const idx = indexRoster(roster);
  const getPlayer = (id: string): Player | undefined => idx.player(id);
  const short = (id: string) => getPlayer(id)?.short ?? id;
  const bat = new Map<string, BattingLine>();
  inn.order.slice(0, inn.next).forEach((id, i) => {
    const p = getPlayer(id);
    bat.set(id, { playerId: id, name: p?.name ?? id, short: p?.short ?? id, position: i + 1, runs: 0, balls: 0, fours: 0, sixes: 0, sr: 0, out: false, dismissal: "not out", kind: null, bowler: null });
  });
  const bowl = new Map<string, BowlingLine>();
  const fielding: Record<string, FieldingLine> = {};
  const extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0, total: 0 };
  const fow: FallOfWicket[] = [];
  const parts: Partnership[] = [];
  let pRuns = 0, pBalls = 0, pair: [string, string] = [inn.order[0], inn.order[1]];
  const overs = new Map<number, OverSummary>();
  const overConceded = new Map<number, { bowler: string; runs: number; legal: number }>();
  let legal = 0;

  for (const b of inn.balls) {
    const bl = bat.get(b.striker);
    if (!bowl.has(b.bowler)) {
      const p = getPlayer(b.bowler);
      bowl.set(b.bowler, { playerId: b.bowler, name: p?.name ?? b.bowler, short: p?.short ?? b.bowler, balls: 0, overs: "0.0", maidens: 0, runs: 0, wickets: 0, econ: 0, wides: 0, noBalls: 0, dots: 0 });
    }
    const bw = bowl.get(b.bowler)!;
    const ek = b.extras?.kind;
    if (bl && ek !== "wd") {
      bl.balls += 1;
      bl.runs += b.runs;
      if (b.boundary === 4) bl.fours += 1;
      if (b.boundary === 6) bl.sixes += 1;
    }
    let conceded = b.runs;
    if (ek === "wd") { extras.wides += b.extras!.runs; conceded += b.extras!.runs; bw.wides += 1; }
    if (ek === "nb") { extras.noBalls += b.extras!.runs; conceded += b.extras!.runs; bw.noBalls += 1; }
    if (ek === "b") extras.byes += b.extras!.runs;
    if (ek === "lb") extras.legByes += b.extras!.runs;
    bw.runs += conceded;
    if (b.legal) { bw.balls += 1; legal += 1; if (b.total === 0) bw.dots += 1; }
    const oc = overConceded.get(b.over) ?? { bowler: b.bowler, runs: 0, legal: 0 };
    oc.runs += conceded;
    if (b.legal) oc.legal += 1;
    overConceded.set(b.over, oc);
    const os = overs.get(b.over) ?? { over: b.over + 1, runs: 0, wickets: 0, bowler: b.bowler, cumulative: 0 };
    os.runs += b.total;
    pRuns += b.total;
    if (b.legal) pBalls += 1;
    if (b.wicket) {
      os.wickets += 1;
      const w = b.wicket;
      const out = bat.get(w.batter);
      if (out) {
        out.out = true;
        out.kind = w.kind;
        out.bowler = w.bowler;
        out.dismissal = dismissalText(short, w.kind, w.bowler, w.fielder, keeper);
      }
      if (w.bowler) bw.wickets += 1;
      if (w.fielder) {
        const f = (fielding[w.fielder] ??= { catches: 0, stumpings: 0, runOuts: 0 });
        if (w.kind === "caught") f.catches += 1;
        else if (w.kind === "stumped") f.stumpings += 1;
        else if (w.kind === "run_out") f.runOuts += 1;
      }
      fow.push({ wicket: fow.length + 1, runs: b.score[0], over: oversString(legal), playerId: w.batter, name: short(w.batter) });
      parts.push({ wicket: parts.length + 1, runs: pRuns, balls: pBalls, batters: pair, unbroken: false });
      pRuns = 0;
      pBalls = 0;
      const survivor = pair[0] === w.batter ? pair[1] : pair[0];
      const incoming = b.score[1] < inn.maxWickets ? inn.order[b.score[1] + 1] : undefined;
      pair = [survivor, incoming ?? ""];
    }
    const fp = b.fielding;
    if (fp && (fp.kind === "dropped" || (fp.kind === "run_out_chance" && !fp.hit) || fp.kind === "boundary_save" || fp.kind === "diving_stop")) {
      const f = (fielding[fp.fielder] ??= { catches: 0, stumpings: 0, runOuts: 0 });
      if (fp.kind === "dropped") f.drops = (f.drops ?? 0) + 1;
      else if (fp.kind === "run_out_chance") f.missedRunOuts = (f.missedRunOuts ?? 0) + 1;
      else f.saves = (f.saves ?? 0) + 1;
    }
    os.cumulative = b.score[0];
    overs.set(b.over, os);
  }
  if ((pRuns > 0 || pBalls > 0) && pair[1]) parts.push({ wicket: parts.length + 1, runs: pRuns, balls: pBalls, batters: pair, unbroken: true });

  for (const [, oc] of overConceded) if (oc.legal === 6 && oc.runs === 0) bowl.get(oc.bowler)!.maidens += 1;
  for (const bw of bowl.values()) {
    bw.overs = oversString(bw.balls);
    bw.econ = bw.balls ? r2((bw.runs * 6) / bw.balls) : 0;
  }
  for (const bl of bat.values()) bl.sr = bl.balls ? r2((bl.runs * 100) / bl.balls) : 0;
  extras.total = extras.wides + extras.noBalls + extras.byes + extras.legByes;

  const card: InningsCard = {
    index: inn.index, superOver: inn.superOver, battingTeam: inn.battingTeam, bowlingTeam: inn.bowlingTeam,
    runs: inn.runs, wickets: inn.wickets, legal: inn.legal, overs: oversString(inn.legal), maxOvers: inn.maxOvers,
    allOut: inn.wickets >= inn.maxWickets, target: inn.target,
    batting: [...bat.values()], didNotBat: inn.order.slice(inn.next), bowling: [...bowl.values()],
    extras, fallOfWickets: fow, partnerships: parts, overByOver: [...overs.values()].sort((a, b) => a.over - b.over), fielding,
  };
  // v5 events carry a `review` key (null when nothing went upstairs); older engines never get this block.
  if (inn.balls.some((b) => "review" in b)) card.reviews = reviewCounts(inn);
  return card;
}

function reviewCounts(inn: InningsState): NonNullable<InningsCard["reviews"]> {
  const side = (s: "batting" | "fielding"): ReviewCount => {
    const c: ReviewCount = { taken: 0, overturned: 0, umpiresCall: 0, lost: 0, left: reviewsLeftIn(inn.balls, s, inn.superOver > 0) };
    for (const b of inn.balls) {
      const r = b.review;
      if (r?.kind !== "drs" || r.by !== s) continue;
      c.taken++;
      if (r.result === "overturned") c.overturned++;
      else if (r.result === "umpires_call") c.umpiresCall++;
      else c.lost++;
    }
    return c;
  };
  const tv = { out: 0, notOut: 0 };
  for (const b of inn.balls) if (b.review?.kind === "third_umpire") { if (b.review.out) tv.out++; else tv.notOut++; }
  return { batting: side("batting"), fielding: side("fielding"), thirdUmpire: tv };
}

/** End-of-over summary (v5 UI card) – see overSummary. */
export interface OverCard {
  /** 1-based over number (the over that just ended). */
  over: number;
  /** Runs conceded in the over (incl. extras) and wickets that fell in it. */
  runs: number;
  wickets: number;
  /** Every delivery of the over, extras included, in order. */
  balls: BallEvent[];
  /** Innings score after the over. */
  score: [number, number];
  /** Current run rate after the over (2 dp). */
  crr: number;
  /** Required run rate for the rest of a chase (2 dp), null when not chasing or already decided. */
  rrr: number | null;
  /** The two batters at the crease after the over (striker first) with their runs / balls so far; [] after the last wicket. */
  batters: { id: string; runs: number; balls: number }[];
  /** The bowler of the over with his figures so far. */
  bowler: { id: string; overs: string; runs: number; wickets: number };
  /** Current partnership after the over (legal balls). */
  partnership: { runs: number; balls: number };
  /** First-innings projection at the current rate (main innings only), null otherwise. */
  projected: number | null;
}

/**
 * Pure end-of-over summary for over `overIndex` (0-based) of an innings, from the ball log only – works for the over
 * that just ended and for any earlier one. Null when that over has no deliveries.
 */
export function overSummary(inn: InningsState, overIndex: number): OverCard | null {
  const lastIdx = inn.balls.reduce((acc, b, i) => (b.over === overIndex ? i : acc), -1);
  if (lastIdx < 0) return null;
  const upto = inn.balls.slice(0, lastIdx + 1);
  const balls = upto.filter((b) => b.over === overIndex);
  const last = upto[upto.length - 1];
  const legal = upto.filter((b) => b.legal).length;
  const [r, w] = last.score;
  const bowlerId = balls[0].bowler;
  let bRuns = 0, bWkts = 0, bBalls = 0;
  const bat = new Map<string, { runs: number; balls: number }>();
  let pRuns = 0, pBalls = 0;
  for (const b of upto) {
    if (b.bowler === bowlerId) {
      bRuns += b.runs + (b.extras && (b.extras.kind === "wd" || b.extras.kind === "nb") ? b.extras.runs : 0);
      if (b.legal) bBalls++;
      if (b.wicket?.bowler) bWkts++;
    }
    if (b.extras?.kind !== "wd") {
      const s = bat.get(b.striker) ?? { runs: 0, balls: 0 };
      s.runs += b.runs;
      s.balls += 1;
      bat.set(b.striker, s);
    }
    pRuns += b.total;
    if (b.legal) pBalls++;
    if (b.wicket) { pRuns = 0; pBalls = 0; }
  }
  // Who is in after the over: the next delivery's pair, or the innings' current pair after its last ball.
  const next = inn.balls[lastIdx + 1];
  const pair = next ? [next.striker, next.nonStriker] : [inn.striker, inn.nonStriker];
  const batters = pair.filter((id) => id).map((id) => ({ id, ...(bat.get(id) ?? { runs: 0, balls: 0 }) }));
  const maxBalls = inn.maxOvers * 6;
  const left = maxBalls - legal;
  const rrr = inn.target !== null && r < inn.target && left > 0 && w < inn.maxWickets ? r2(((inn.target - r) * 6) / left) : null;
  const crr = legal ? r2((r * 6) / legal) : 0;
  return {
    over: overIndex + 1,
    runs: balls.reduce((s, b) => s + b.total, 0),
    wickets: balls.filter((b) => b.wicket).length,
    balls, score: [r, w], crr, rrr, batters,
    bowler: { id: bowlerId, overs: oversString(bBalls), runs: bRuns, wickets: bWkts },
    partnership: { runs: pRuns, balls: pBalls },
    projected: inn.target === null && inn.superOver === 0 && legal > 0 ? Math.round(r + ((r * 6) / legal) * (left / 6)) : null,
  };
}

/** Builds the full scorecard (works mid-match too). */
export function buildScorecard(st: MatchState): Scorecard {
  const cards = st.innings.map((i) => inningsCard(i, st.xi[i.bowlingTeam]?.keeper ?? "", st.config.roster));
  const card: Scorecard = {
    matchId: st.config.matchId, home: st.config.home, away: st.config.away, overs: st.config.overs, toss: st.toss,
    xi: Object.fromEntries(Object.entries(st.xi).map(([t, x]) => [t, x.players])),
    keepers: Object.fromEntries(Object.entries(st.xi).map(([t, x]) => [t, x.keeper])),
    innings: cards.filter((c) => c.superOver === 0), superOvers: cards.filter((c) => c.superOver > 0),
    result: st.result, playerOfMatch: null,
  };
  if (st.v >= 3) {
    const caps: Record<string, { captain: string; viceCaptain: string }> = {};
    for (const [t, x] of Object.entries(st.xi)) if (x.captain && x.viceCaptain) caps[t] = { captain: x.captain, viceCaptain: x.viceCaptain };
    card.captains = caps;
    if (st.config.conditions) card.conditions = st.config.conditions;
  }
  if (st.result) card.playerOfMatch = playerOfMatch(card);
  return card;
}

/**
 * MVP points for one player in one match (documented formula, also used for season MVP):
 *   batting:  1 per run, +1 per four, +2 per six, +10 for a fifty (+20 instead for a hundred)
 *   bowling: 25 per wicket, +1 per dot ball, +12 per maiden, +10 bonus for 3+ wickets in an innings
 *   fielding: 8 per catch, 10 per stumping, 8 per run out
 */
export function matchMvpPoints(card: Scorecard): Map<string, number> {
  const pts = new Map<string, number>();
  const add = (id: string, v: number) => pts.set(id, (pts.get(id) ?? 0) + v);
  for (const inn of card.innings) {
    for (const b of inn.batting) add(b.playerId, b.runs + b.fours + b.sixes * 2 + (b.runs >= 100 ? 20 : b.runs >= 50 ? 10 : 0));
    for (const w of inn.bowling) add(w.playerId, w.wickets * 25 + w.dots + w.maidens * 12 + (w.wickets >= 3 ? 10 : 0));
    for (const [id, f] of Object.entries(inn.fielding)) add(id, f.catches * 8 + f.stumpings * 10 + f.runOuts * 8);
  }
  return pts;
}

function playerOfMatch(card: Scorecard): string | null {
  const pts = matchMvpPoints(card);
  let best: string | null = null, bestV = -1;
  const winners = new Set(card.result ? card.xi[card.result.winner] ?? [] : []);
  for (const [id, v] of pts) {
    const score = v + (winners.has(id) ? 0.5 : 0); // ties go to the winning side, then lowest id (key-order independent)
    if (score > bestV || (score === bestV && best !== null && id < best)) { bestV = score; best = id; }
  }
  return best;
}
