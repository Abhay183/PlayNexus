import type { CsDelivery, CsMatch, CsWicket } from "./cricsheet";

/**
 * Turns one validated Cricsheet match into the rows we store. Pure (no I/O) so it is unit-tested.
 *
 * Conventions (standard scoring rules, documented so the numbers are reproducible):
 *  - Legal ball: not a wide and not a no-ball. Batter "balls faced": every delivery except wides.
 *  - Bowler runs conceded: batter runs + wides + no-balls (byes, leg-byes and penalty runs are not charged).
 *  - Bowler wickets: only BOWLER_WICKET_KINDS (run outs, retirements, obstructing the field etc. are not credited).
 *  - Team wickets: every dismissal except "retired hurt" / "retired not out" (the batter may return).
 *  - Fours / sixes: batter runs of 4 / 6 unless Cricsheet marks the runs `non_boundary`.
 *  - Fielding: catches (fielder; bowler for "caught and bowled"), stumpings, run outs (every named fielder).
 *    Fielders flagged `substitute` are not credited (they are not in the playing XI).
 *  - Super-over innings are kept on the scorecard but flagged and excluded from player aggregates.
 */
export const BOWLER_WICKET_KINDS = new Set(["bowled", "caught", "caught and bowled", "lbw", "stumped", "hit wicket"]);
const NOT_A_WICKET = new Set(["retired hurt", "retired not out"]);

export type ResultType = "win" | "tie" | "no result" | "draw";

export interface BatRow {
  inningsNo: number; superOver: boolean; team: string; playerId: string; name: string; position: number;
  runs: number; balls: number; fours: number; sixes: number; out: boolean; dismissal: string | null; dismissalText: string;
  ballsTo50: number | null; ballsTo100: number | null;
}
export interface BowlRow {
  inningsNo: number; superOver: boolean; team: string; playerId: string; name: string; order: number;
  balls: number; runs: number; wickets: number; maidens: number; dots: number; fours: number; sixes: number; wides: number; noballs: number;
}
export interface FieldRow { playerId: string; name: string; team: string; catches: number; stumpings: number; runOuts: number }
export interface Fow { n: number | null; runs: number; over: string; player: string; playerId: string | null; kind: string }
export interface Partnership { n: number; runs: number; balls: number; unbroken: boolean; batters: { name: string; playerId: string | null; runs: number; balls: number }[] }
export interface OverSummary { over: number; runs: number; wickets: number; total: number }
export interface ExtrasSummary { wides: number; noballs: number; byes: number; legbyes: number; penalty: number; total: number }

export interface ParsedInnings {
  number: number; team: string; bowlingTeam: string; superOver: boolean;
  runs: number; wickets: number; legalBalls: number; allOut: boolean;
  extras: ExtrasSummary; targetRuns: number | null; targetBalls: number | null;
  overs: OverSummary[]; fow: Fow[]; partnerships: Partnership[]; didNotBat: string[]; absentHurt: string[];
  /** Compact ball-by-ball: names index table + [over, ballInOver(legal count), batterIdx, bowlerIdx, batRuns, extraRuns, extrasCode, wicketPlayerIdx|-1]. */
  balls: { names: string[]; b: (number | string)[][] };
}

export interface ParsedMatch {
  id: number; season: number; seasonLabel: string; dates: string[]; venue: string; city: string | null;
  team1: string; team2: string; tossWinner: string | null; tossDecision: string | null;
  resultType: ResultType; winner: string | null; marginRuns: number | null; marginWickets: number | null; method: string | null; eliminator: string | null;
  stage: string | null; matchNumber: number | null; playerOfMatch: string[]; playerOfMatchIds: string[];
  oversLimit: number; ballsPerOver: number; dataVersion: string; revision: number | null;
  people: { id: string; name: string }[];
  appearances: { playerId: string; name: string; team: string }[];
  innings: ParsedInnings[]; batting: BatRow[]; bowling: BowlRow[]; fielding: FieldRow[];
  /** Reconciliation problems. Non-empty = the importer must not store this match. */
  issues: string[];
}

const isLegal = (d: CsDelivery) => !d.extras?.wides && !d.extras?.noballs;
const extrasCode = (d: CsDelivery) => {
  const e = d.extras ?? {};
  return [e.wides ? "w" : "", e.noballs ? "nb" : "", e.byes ? "b" : "", e.legbyes ? "lb" : "", e.penalty ? "p" : ""].filter(Boolean).join(",");
};

/** Cricket overs notation to balls: 6 -> 36, 15.4 -> 94 (with 6-ball overs). */
export function oversToBalls(overs: number, bpo = 6): number {
  const whole = Math.floor(overs);
  return whole * bpo + Math.round((overs - whole) * 10);
}
export const ballsToOvers = (balls: number, bpo = 6) => `${Math.floor(balls / bpo)}${balls % bpo ? `.${balls % bpo}` : ""}`;

function dismissalText(w: CsWicket, bowler: string): string {
  const named = (w.fielders ?? []).filter((f) => f.name);
  const f = (i = 0) => { const x = named[i]; return x ? (x.substitute ? `sub (${x.name})` : x.name!) : ""; };
  switch (w.kind) {
    case "caught": return named.length ? (named[0].name === bowler && !named[0].substitute ? `c & b ${bowler}` : `c ${f()} b ${bowler}`) : `c ? b ${bowler}`;
    case "caught and bowled": return `c & b ${bowler}`;
    case "bowled": return `b ${bowler}`;
    case "lbw": return `lbw b ${bowler}`;
    case "stumped": return named.length ? `st ${f()} b ${bowler}` : `st ? b ${bowler}`;
    case "hit wicket": return `hit wicket b ${bowler}`;
    case "run out": return named.length ? `run out (${named.map((_, i) => f(i)).join("/")})` : "run out";
    default: return w.kind;
  }
}

/** Season year = calendar year of the first match date (Cricsheet labels some seasons "2007/08", "2020/21"). */
export function seasonYear(m: CsMatch): number { return Number(m.info.dates[0].slice(0, 4)); }

export function parseMatch(id: number, m: CsMatch): ParsedMatch {
  const info = m.info;
  const issues: string[] = [];
  const registry = info.registry.people;
  const pid = (name: string) => registry[name] ?? null;
  const need = (name: string, where: string) => { const x = pid(name); if (!x) issues.push(`${where}: "${name}" is not in the match registry`); return x ?? ""; };
  const bpo = info.balls_per_over ?? 6;
  const oversLimit = info.overs ?? 20;
  const [team1, team2] = info.teams;
  const o = info.outcome;

  let resultType: ResultType;
  if (o.winner) resultType = "win";
  else if (o.result === "tie") resultType = "tie";
  else if (o.result === "draw") resultType = "draw";
  else resultType = "no result";
  if (!o.winner && !o.result) issues.push("outcome has neither a winner nor a result");

  const people = new Map<string, string>();
  for (const [name, id] of Object.entries(registry)) people.set(id, name);

  const innings: ParsedInnings[] = [];
  const batting: BatRow[] = [];
  const bowling: BowlRow[] = [];
  const fielding = new Map<string, FieldRow>();
  const field = (name: string, team: string) => {
    const id = need(name, "fielder");
    if (!id) return null;
    let r = fielding.get(id);
    if (!r) fielding.set(id, (r = { playerId: id, name, team, catches: 0, stumpings: 0, runOuts: 0 }));
    return r;
  };

  m.innings.forEach((inn, idx) => {
    const number = idx + 1;
    const superOver = !!inn.super_over;
    const team = inn.team;
    if (team !== team1 && team !== team2) issues.push(`innings ${number}: team "${team}" is not one of the match teams`);
    const bowlingTeam = team === team1 ? team2 : team1;
    const extras: ExtrasSummary = { wides: 0, noballs: 0, byes: 0, legbyes: 0, penalty: 0, total: 0 };
    let runsFromTotals = 0, batRunsSum = 0, legalBalls = 0, wickets = 0;
    const overs: OverSummary[] = [];
    const fow: Fow[] = [];
    const partnerships: Partnership[] = [];
    let part: { runs: number; balls: number; batters: Map<string, { runs: number; balls: number }> } | null = null;
    const bat = new Map<string, BatRow>();
    const bowl = new Map<string, BowlRow & { _overs: Map<number, { conceded: number; legal: number; solo: boolean }> }>();
    const names: string[] = [];
    const nameIdx = new Map<string, number>();
    const ni = (n: string) => { let i = nameIdx.get(n); if (i === undefined) { i = names.length; names.push(n); nameIdx.set(n, i); } return i; };
    const balls: (number | string)[][] = [];

    const batter = (name: string) => {
      let r = bat.get(name);
      if (!r) {
        r = { inningsNo: number, superOver, team, playerId: need(name, `innings ${number} batter`), name, position: bat.size + 1, runs: 0, balls: 0, fours: 0, sixes: 0, out: false, dismissal: null, dismissalText: "not out", ballsTo50: null, ballsTo100: null };
        bat.set(name, r);
      }
      return r;
    };
    const closePartnership = (unbroken: boolean) => {
      if (!part) return;
      partnerships.push({ n: partnerships.length + 1, runs: part.runs, balls: part.balls, unbroken, batters: [...part.batters].map(([name, s]) => ({ name, playerId: pid(name), runs: s.runs, balls: s.balls })) });
      part = null;
    };

    for (const ov of inn.overs) {
      let overRuns = 0, overWkts = 0, legalInOver = 0;
      const bowlersThisOver = new Set<string>();
      for (const d of ov.deliveries) {
        const e = d.extras ?? {};
        const extraSum = (e.wides ?? 0) + (e.noballs ?? 0) + (e.byes ?? 0) + (e.legbyes ?? 0) + (e.penalty ?? 0);
        if (d.runs.total !== d.runs.batter + d.runs.extras) issues.push(`innings ${number} over ${ov.over}: runs.total ${d.runs.total} != batter ${d.runs.batter} + extras ${d.runs.extras}`);
        if (d.runs.extras !== extraSum) issues.push(`innings ${number} over ${ov.over}: runs.extras ${d.runs.extras} != extras breakdown ${extraSum}`);
        extras.wides += e.wides ?? 0; extras.noballs += e.noballs ?? 0; extras.byes += e.byes ?? 0; extras.legbyes += e.legbyes ?? 0; extras.penalty += e.penalty ?? 0;
        runsFromTotals += d.runs.total; batRunsSum += d.runs.batter; overRuns += d.runs.total;
        const legal = isLegal(d);
        if (legal) { legalBalls++; legalInOver++; }

        // Batting
        const striker = batter(d.batter); batter(d.non_striker);
        if (!e.wides) striker.balls++;
        striker.runs += d.runs.batter;
        if (!d.runs.non_boundary) { if (d.runs.batter === 4) striker.fours++; if (d.runs.batter === 6) striker.sixes++; }
        if (striker.ballsTo50 === null && striker.runs >= 50) striker.ballsTo50 = striker.balls;
        if (striker.ballsTo100 === null && striker.runs >= 100) striker.ballsTo100 = striker.balls;

        // Partnership
        if (!part || !part.batters.has(d.batter) || !part.batters.has(d.non_striker)) {
          if (part) closePartnership(false); // pair changed without a recorded dismissal
          part = { runs: 0, balls: 0, batters: new Map([[d.batter, { runs: 0, balls: 0 }], [d.non_striker, { runs: 0, balls: 0 }]]) };
        }
        part.runs += d.runs.total; if (legal) part.balls++;
        const ps = part.batters.get(d.batter)!; ps.runs += d.runs.batter; if (!e.wides) ps.balls++;

        // Bowling
        let bw = bowl.get(d.bowler);
        if (!bw) bowl.set(d.bowler, (bw = { inningsNo: number, superOver, team: bowlingTeam, playerId: need(d.bowler, `innings ${number} bowler`), name: d.bowler, order: bowl.size + 1, balls: 0, runs: 0, wickets: 0, maidens: 0, dots: 0, fours: 0, sixes: 0, wides: 0, noballs: 0, _overs: new Map() }));
        bowlersThisOver.add(d.bowler);
        const conceded = d.runs.batter + (e.wides ?? 0) + (e.noballs ?? 0);
        bw.runs += conceded; bw.wides += e.wides ?? 0; bw.noballs += e.noballs ?? 0;
        if (legal) { bw.balls++; if (conceded === 0) bw.dots++; }
        if (!d.runs.non_boundary) { if (d.runs.batter === 4) bw.fours++; if (d.runs.batter === 6) bw.sixes++; }
        const bo = bw._overs.get(ov.over) ?? { conceded: 0, legal: 0, solo: true };
        bo.conceded += conceded; if (legal) bo.legal++;
        bw._overs.set(ov.over, bo);

        // Wickets
        let wicketIdx = -1;
        for (const w of d.wickets ?? []) {
          const outName = w.player_out;
          const outRow = batter(outName);
          wicketIdx = ni(outName);
          const counts = !NOT_A_WICKET.has(w.kind);
          if (counts) { wickets++; overWkts++; }
          outRow.out = counts && w.kind !== "retired not out";
          outRow.dismissal = w.kind;
          outRow.dismissalText = dismissalText(w, d.bowler);
          if (BOWLER_WICKET_KINDS.has(w.kind)) bw.wickets++;
          if (!superOver) {
            if (w.kind === "caught and bowled") { const r = field(d.bowler, bowlingTeam); if (r) r.catches++; }
            for (const f of w.fielders ?? []) {
              if (!f.name || f.substitute) continue;
              const r = field(f.name, bowlingTeam);
              if (!r) continue;
              if (w.kind === "caught") r.catches++;
              else if (w.kind === "stumped") r.stumpings++;
              else if (w.kind === "run out") r.runOuts++;
            }
          }
          fow.push({ n: counts ? wickets : null, runs: runsFromTotals, over: `${ov.over}.${legalInOver}`, player: outName, playerId: pid(outName), kind: w.kind });
          closePartnership(false);
        }
        balls.push([ov.over, legalInOver, ni(d.batter), ni(d.bowler), d.runs.batter, d.runs.extras, extrasCode(d), wicketIdx]);
      }
      // An over is a maiden only if one bowler bowled all of it, it had a full set of legal balls and conceded nothing.
      for (const name of bowlersThisOver) {
        const bo = bowl.get(name)!._overs.get(ov.over)!;
        bo.solo = bowlersThisOver.size === 1;
      }
      overs.push({ over: ov.over, runs: overRuns, wickets: overWkts, total: runsFromTotals });
    }
    closePartnership(true);
    extras.total = extras.wides + extras.noballs + extras.byes + extras.legbyes + extras.penalty;

    // Reconciliation: the innings total computed from components must equal the sum of runs.total.
    if (batRunsSum + extras.total !== runsFromTotals) issues.push(`innings ${number}: batter runs ${batRunsSum} + extras ${extras.total} != sum of runs.total ${runsFromTotals}`);
    const batSum = [...bat.values()].reduce((s, r) => s + r.runs, 0);
    if (batSum + extras.total !== runsFromTotals) issues.push(`innings ${number}: batting card ${batSum} + extras ${extras.total} != total ${runsFromTotals}`);
    const bowlSum = [...bowl.values()].reduce((s, r) => s + r.runs, 0);
    if (bowlSum !== runsFromTotals - extras.byes - extras.legbyes - extras.penalty) issues.push(`innings ${number}: bowling figures ${bowlSum} do not reconcile with total ${runsFromTotals}`);

    for (const r of bowl.values()) {
      for (const bo of r._overs.values()) if (bo.solo && bo.legal >= bpo && bo.conceded === 0) r.maidens++;
      const { _overs: _, ...row } = r;
      bowling.push(row);
    }
    batting.push(...bat.values());

    const squad = info.players[team] ?? [];
    const absentHurt = inn.absent_hurt ?? [];
    const didNotBat = superOver ? [] : squad.filter((n) => !bat.has(n) && !absentHurt.includes(n));
    const maxWickets = Math.max(1, (squad.length >= 11 ? 10 : Math.max(1, squad.length - 1)) - absentHurt.length);
    const t = inn.target;
    const targetBalls = t?.balls ?? (t?.overs !== undefined ? oversToBalls(t.overs, bpo) : null);
    innings.push({
      number, team, bowlingTeam, superOver, runs: runsFromTotals, wickets, legalBalls, allOut: wickets >= maxWickets,
      extras, targetRuns: t?.runs ?? null, targetBalls, overs, fow, partnerships, didNotBat, absentHurt, balls: { names, b: balls },
    });
  });

  // Result consistency checks (only where the data allows an exact check).
  const main = innings.filter((i) => !i.superOver);
  const [i1, i2] = main;
  const method = o.method ?? null;
  if (i1 && i2 && !method) {
    if (i2.targetRuns !== null && i2.targetRuns !== i1.runs + 1) issues.push(`target ${i2.targetRuns} != first innings ${i1.runs} + 1`);
    if (o.winner && o.by?.runs !== undefined && (o.winner !== i1.team || i1.runs - i2.runs !== o.by.runs)) issues.push(`result "won by ${o.by.runs} runs" does not match innings totals ${i1.runs}/${i2.runs}`);
    if (o.result === "tie" && i1.runs !== i2.runs) issues.push(`tie recorded but totals differ ${i1.runs}/${i2.runs}`);
  }
  if (i1 && i2 && o.winner && o.by?.wickets !== undefined) {
    const need2 = i2.targetRuns ?? i1.runs + 1;
    if (o.winner !== i2.team || i2.runs < need2) issues.push(`result "won by ${o.by.wickets} wickets" does not match chase ${i2.runs} vs target ${need2}`);
    else if (10 - i2.wickets !== o.by.wickets) issues.push(`wickets margin ${o.by.wickets} != 10 - ${i2.wickets} wickets lost`);
  }
  if (o.winner && o.winner !== team1 && o.winner !== team2) issues.push(`winner "${o.winner}" is not one of the match teams`);

  const appearances: ParsedMatch["appearances"] = [];
  for (const [team, list] of Object.entries(info.players)) for (const name of list) { const id = need(name, `${team} squad`); if (id) appearances.push({ playerId: id, name, team }); }
  const pom = info.player_of_match ?? [];

  // Only people who appear as players (squads / batting / bowling / fielding) – not match officials.
  const playerIds = new Set<string>([...appearances.map((a) => a.playerId), ...batting.map((b) => b.playerId), ...bowling.map((b) => b.playerId), ...fielding.keys()].filter(Boolean));

  return {
    id, season: seasonYear(m), seasonLabel: String(info.season), dates: info.dates, venue: info.venue, city: info.city ?? null,
    team1, team2, tossWinner: info.toss?.winner ?? null, tossDecision: info.toss?.decision ?? null,
    resultType, winner: o.winner ?? null, marginRuns: o.by?.runs ?? null, marginWickets: o.by?.wickets ?? null, method, eliminator: o.eliminator ?? null,
    stage: info.event?.stage ?? null, matchNumber: info.event?.match_number ?? null,
    playerOfMatch: pom, playerOfMatchIds: pom.map((n) => pid(n)).filter((x): x is string => !!x),
    oversLimit, ballsPerOver: bpo, dataVersion: m.meta.data_version, revision: m.meta.revision ?? null,
    people: [...playerIds].map((id) => ({ id, name: people.get(id)! })),
    appearances, innings, batting, bowling, fielding: [...fielding.values()],
    issues: [...new Set(issues)].slice(0, 20),
  };
}

/** Human-readable result line, built only from data fields. */
export function resultText(m: { resultType: string; winner: string | null; marginRuns: number | null; marginWickets: number | null; method: string | null; eliminator: string | null }): string {
  if (m.resultType === "win" && m.winner) {
    const by = m.marginRuns !== null ? `${m.marginRuns} run${m.marginRuns === 1 ? "" : "s"}` : m.marginWickets !== null ? `${m.marginWickets} wicket${m.marginWickets === 1 ? "" : "s"}` : null;
    return `${m.winner} won${by ? ` by ${by}` : ""}${m.method ? ` (${m.method})` : ""}`;
  }
  if (m.resultType === "tie") return m.eliminator ? `Match tied – ${m.eliminator} won the super over` : "Match tied";
  if (m.resultType === "draw") return "Match drawn";
  return "No result";
}
