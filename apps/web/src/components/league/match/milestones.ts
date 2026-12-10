/**
 * Broadcast milestones computed from real match state (pure – unit-tested in milestones.test.ts):
 * FIFTY / HUNDRED, FIVE-WICKET HAUL, HAT-TRICK, INNINGS BREAK + TARGET, MATCH RESULT, PLAYER OF THE MATCH.
 * Nothing is invented: every value comes from the engine state / scorecard before and after a ball.
 */
import { buildScorecard, type BallEvent, type InningsCard, type InningsState, type MatchState, type Scorecard } from "../../../league/engine";

export type MilestoneKind = "FIFTY" | "HUNDRED" | "FIVE_WICKETS" | "HAT_TRICK" | "INNINGS_BREAK" | "TARGET" | "MATCH_RESULT" | "POTM";

export interface Milestone {
  kind: MilestoneKind;
  /** Player the milestone belongs to (batter / bowler / PoTM). */
  playerId?: string;
  team?: string;
  /** Headline + detail lines, already phrased for the overlay / speech. */
  title: string;
  detail?: string;
}

const allCards = (c: Scorecard) => [...c.innings, ...c.superOvers];
const sameCard = (a: InningsCard, b: InningsCard) => a.index === b.index && a.superOver === b.superOver;

/** Wicket credited to the bowler (not a run out, not cancelled by a free hit). */
export const bowlerWicket = (e: BallEvent) => !!e.wicket && !e.freeHitSaved && e.wicket.kind !== "run_out" && e.wicket.bowler === e.bowler;

/** Did ball `idx` of this innings complete a hat-trick (three wickets in the bowler's last three balls; wides / no-balls skipped)? */
export function isHatTrick(balls: BallEvent[], idx: number): boolean {
  const e = balls[idx];
  if (!e || !bowlerWicket(e)) return false;
  const mine = balls.slice(0, idx + 1).filter((b) => b.bowler === e.bowler && !(b.extras && (b.extras.kind === "wd" || b.extras.kind === "nb")));
  if (mine.length < 3) return false;
  return mine.slice(-3).every(bowlerWicket);
}

/** Innings (state) that contains this event, found by value (events from the server are fresh copies). */
export function inningsOf(st: MatchState, e: BallEvent): { inn: InningsState; idx: number } | null {
  for (let i = st.innings.length - 1; i >= 0; i--) {
    const inn = st.innings[i];
    const idx = inn.balls.findIndex((b) => b.n === e.n && b.label === e.label && b.bowler === e.bowler && b.striker === e.striker && b.total === e.total && b.score[0] === e.score[0] && b.score[1] === e.score[1]);
    if (idx >= 0) return { inn, idx };
  }
  return null;
}

/** Hints for the scene when it plays `e`, using the state after the ball. */
export function sceneHints(after: MatchState, e: BallEvent): { hatTrick: boolean; lastWicket: boolean } {
  const f = inningsOf(after, e);
  if (!f) return { hatTrick: false, lastWicket: false };
  const isLastBall = f.idx === f.inn.balls.length - 1;
  const hatTrick = isHatTrick(f.inn.balls, f.idx);
  const out = !!e.wicket && !e.freeHitSaved;
  const lastWicket = out && isLastBall && (f.inn.wickets >= f.inn.maxWickets || (after.phase === "DONE" && after.innings[after.innings.length - 1] === f.inn));
  return { hatTrick, lastWicket };
}

/** Milestones reached between two states (in display order). `names` resolves player / team names. */
export function milestonesBetween(prev: MatchState | null, next: MatchState, names: { player: (id: string) => string; team: (id: string) => string }, events: BallEvent[] = []): Milestone[] {
  const out: Milestone[] = [];
  if (!prev || !next.innings.length) return out;
  const a = prev.innings.length ? buildScorecard(prev) : null;
  const b = buildScorecard(next);
  for (const cb of allCards(b)) {
    const ca = a ? allCards(a).find((x) => sameCard(x, cb)) : undefined;
    for (const line of cb.batting) {
      const before = ca?.batting.find((x) => x.playerId === line.playerId)?.runs ?? 0;
      if (line.runs >= 100 && before < 100) out.push({ kind: "HUNDRED", playerId: line.playerId, team: cb.battingTeam, title: `HUNDRED · ${names.player(line.playerId)}`, detail: `${line.runs}${line.out ? "" : "*"} off ${line.balls} balls (${line.fours}×4, ${line.sixes}×6)` });
      else if (line.runs >= 50 && before < 50) out.push({ kind: "FIFTY", playerId: line.playerId, team: cb.battingTeam, title: `FIFTY · ${names.player(line.playerId)}`, detail: `${line.runs}${line.out ? "" : "*"} off ${line.balls} balls (${line.fours}×4, ${line.sixes}×6)` });
    }
    for (const line of cb.bowling) {
      const before = ca?.bowling.find((x) => x.playerId === line.playerId)?.wickets ?? 0;
      if (line.wickets >= 5 && before < 5) out.push({ kind: "FIVE_WICKETS", playerId: line.playerId, team: cb.bowlingTeam, title: `FIVE-WICKET HAUL · ${names.player(line.playerId)}`, detail: `${line.wickets}-${line.runs} (${line.overs} ov)` });
    }
  }
  for (const e of events) {
    const f = inningsOf(next, e);
    if (f && isHatTrick(f.inn.balls, f.idx)) out.push({ kind: "HAT_TRICK", playerId: e.bowler, team: f.inn.bowlingTeam, title: `HAT-TRICK · ${names.player(e.bowler)}`, detail: "Three wickets in three balls" });
  }
  if (next.phase === "DONE" && prev.phase !== "DONE" && b.result) {
    const r = b.result;
    out.push({ kind: "MATCH_RESULT", team: r.winner || undefined, title: r.type === "tie" ? "MATCH TIED" : `${names.team(r.winner).toUpperCase()} WIN`, detail: r.text });
    if (b.playerOfMatch) {
      const card = allCards(b);
      const bat = card.flatMap((c) => c.batting).filter((x) => x.playerId === b.playerOfMatch && x.balls > 0);
      const bowl = card.flatMap((c) => c.bowling).filter((x) => x.playerId === b.playerOfMatch && x.balls > 0);
      const parts = [
        ...bat.map((x) => `${x.runs}${x.out ? "" : "*"} (${x.balls})`),
        ...bowl.map((x) => `${x.wickets}-${x.runs} (${x.overs})`),
      ];
      out.push({ kind: "POTM", playerId: b.playerOfMatch, title: `PLAYER OF THE MATCH · ${names.player(b.playerOfMatch)}`, detail: parts.join(" · ") || undefined });
    }
  } else if (next.innings.length > prev.innings.length && prev.innings.length > 0 && next.phase !== "DONE") {
    const done = prev.innings.length - 1;
    const pc = allCards(b).find((c) => c.index === prev.innings[done].index && c.superOver === prev.innings[done].superOver);
    const ni = next.innings[next.innings.length - 1];
    if (pc) out.push({ kind: "INNINGS_BREAK", team: pc.battingTeam, title: ni.superOver ? "SUPER OVER" : "INNINGS BREAK", detail: `${names.team(pc.battingTeam)} ${pc.runs}/${pc.wickets} (${pc.overs} ov)` });
    if (ni.target !== null) out.push({ kind: "TARGET", team: ni.battingTeam, title: `TARGET ${ni.target}`, detail: `${names.team(ni.battingTeam)} need ${ni.target} from ${ni.maxOvers} over${ni.maxOvers === 1 ? "" : "s"}` });
  }
  return out;
}
