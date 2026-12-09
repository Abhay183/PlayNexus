/**
 * Points table + net run rate, computed only from the league-stage matches present in the data.
 *
 * Points: win 2; no result 1 each; tie decided by a super over ("eliminator") 2 to the super-over winner and
 * 0 to the other; a tie without an eliminator 1 each. P = W + L + T + NR (super-over results count under T).
 *
 * NRR = (runs scored / overs faced) − (runs conceded / overs bowled), using legal balls, with these standard rules:
 *  - A side that is bowled out is charged its full quota of overs (the innings' allotted overs).
 *  - Allotted overs: the match overs limit, or the revised overs from the chase target when the match was reduced.
 *  - D/L (rain-adjusted) results: the side batting first is credited with (target − 1) runs off the revised overs.
 *  - Matches with no result are excluded from NRR. Super overs never count towards NRR.
 */
export interface StandingInnings { team: string; runs: number; legalBalls: number; allOut: boolean; targetRuns: number | null; targetBalls: number | null; superOver: boolean }
export interface StandingMatch {
  id: number; team1: string; team2: string; resultType: string; winner: string | null; eliminator: string | null; method: string | null;
  oversLimit: number; ballsPerOver: number; innings: StandingInnings[];
}
export interface TableRow {
  team: string; played: number; won: number; lost: number; tied: number; noResult: number; points: number;
  runsFor: number; ballsFaced: number; runsAgainst: number; ballsBowled: number; nrr: number | null;
}

interface NrrLine { team: string; runs: number; balls: number }

/** The two NRR lines (one per batting side) for a completed match, or null when the match is excluded from NRR. */
export function nrrLines(m: StandingMatch): [NrrLine, NrrLine] | null {
  if (m.resultType === "no result" || m.resultType === "draw") return null;
  const main = m.innings.filter((i) => !i.superOver);
  if (main.length < 2) return null;
  const [a, b] = main;
  const full = m.oversLimit * m.ballsPerOver;
  const revised = b.targetBalls ?? full;
  if (m.method) {
    // Rain rule: batting side 1 is treated as having made (target − 1) in the revised overs.
    const first: NrrLine = { team: a.team, runs: (b.targetRuns ?? a.runs + 1) - 1, balls: revised };
    const second: NrrLine = { team: b.team, runs: b.runs, balls: b.allOut ? revised : b.legalBalls };
    return [first, second];
  }
  // Without a rain rule, a reduced match has the same allotment for both sides (the chase target's overs).
  const quota = Math.min(full, revised);
  return [
    { team: a.team, runs: a.runs, balls: a.allOut ? quota : a.legalBalls },
    { team: b.team, runs: b.runs, balls: b.allOut ? quota : b.legalBalls },
  ];
}

export function computeTable(matches: StandingMatch[]): TableRow[] {
  const rows = new Map<string, TableRow>();
  const row = (team: string) => {
    let r = rows.get(team);
    if (!r) rows.set(team, (r = { team, played: 0, won: 0, lost: 0, tied: 0, noResult: 0, points: 0, runsFor: 0, ballsFaced: 0, runsAgainst: 0, ballsBowled: 0, nrr: null }));
    return r;
  };
  for (const m of matches) {
    const t1 = row(m.team1), t2 = row(m.team2);
    t1.played++; t2.played++;
    if (m.resultType === "win" && m.winner) {
      const [w, l] = m.winner === m.team1 ? [t1, t2] : [t2, t1];
      w.won++; w.points += 2; l.lost++;
    } else if (m.resultType === "tie") {
      t1.tied++; t2.tied++;
      if (m.eliminator === m.team1) t1.points += 2;
      else if (m.eliminator === m.team2) t2.points += 2;
      else { t1.points += 1; t2.points += 1; }
    } else {
      t1.noResult++; t2.noResult++; t1.points += 1; t2.points += 1;
    }
    const lines = nrrLines(m);
    if (lines) {
      const [x, y] = lines;
      const rx = row(x.team), ry = row(y.team);
      rx.runsFor += x.runs; rx.ballsFaced += x.balls; ry.runsAgainst += x.runs; ry.ballsBowled += x.balls;
      ry.runsFor += y.runs; ry.ballsFaced += y.balls; rx.runsAgainst += y.runs; rx.ballsBowled += y.balls;
    }
  }
  for (const r of rows.values()) {
    const bpo = matches[0]?.ballsPerOver ?? 6;
    r.nrr = r.ballsFaced > 0 && r.ballsBowled > 0 ? round3(r.runsFor / (r.ballsFaced / bpo) - r.runsAgainst / (r.ballsBowled / bpo)) : null;
  }
  return [...rows.values()].sort((a, b) => b.points - a.points || (b.nrr ?? -99) - (a.nrr ?? -99) || b.won - a.won || a.team.localeCompare(b.team));
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;
