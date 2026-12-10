/**
 * Toss statistics computed from match rows (pure, unit-tested). "Decided" = matches with a recorded winner
 * (ties and no results excluded – a tie settled by a super over has no `winner` in the data).
 */
export interface TossMatch { venue: string; team1: string; team2: string; tossWinner: string | null; tossDecision: string | null; winner: string | null }

export interface TossLine {
  /** Matches with a recorded toss. */
  tosses: number;
  choseBat: number;
  choseField: number;
  /** Of those, matches with a recorded winner. */
  decided: number;
  /** Decided matches won by the toss winner. */
  tossWinnerWon: number;
}

const empty = (): TossLine => ({ tosses: 0, choseBat: 0, choseField: 0, decided: 0, tossWinnerWon: 0 });

function add(line: TossLine, m: TossMatch) {
  if (!m.tossWinner) return;
  line.tosses++;
  if (m.tossDecision === "bat") line.choseBat++;
  else if (m.tossDecision === "field") line.choseField++;
  if (m.winner) {
    line.decided++;
    if (m.winner === m.tossWinner) line.tossWinnerWon++;
  }
}

/** Toss decisions and toss-winner results per venue (venue names exactly as recorded). */
export function tossByVenue(matches: TossMatch[]): Map<string, TossLine> {
  const out = new Map<string, TossLine>();
  for (const m of matches) {
    const line = out.get(m.venue) ?? (out.set(m.venue, empty()), out.get(m.venue)!);
    add(line, m);
  }
  return out;
}

export interface TeamToss {
  /** Matches of this team with a recorded toss. */
  matches: number;
  /** Tosses won by this team, with what it chose and how those matches ended. */
  won: TossLine;
  /** Decided matches won by this team when it lost the toss. */
  lostTossDecided: number;
  lostTossWon: number;
}

/** Toss record of one team (exact name) over the given matches. */
export function tossForTeam(matches: TossMatch[], team: string): TeamToss {
  const res: TeamToss = { matches: 0, won: empty(), lostTossDecided: 0, lostTossWon: 0 };
  for (const m of matches) {
    if ((m.team1 !== team && m.team2 !== team) || !m.tossWinner) continue;
    res.matches++;
    if (m.tossWinner === team) add(res.won, m);
    else if (m.winner) {
      res.lostTossDecided++;
      if (m.winner === team) res.lostTossWon++;
    }
  }
  return res;
}
