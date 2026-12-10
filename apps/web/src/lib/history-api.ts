/**
 * Typed client for the historical IPL data center (apps/api/src/cricket-history, /api/history/*).
 * Data: Cricsheet ball-by-ball (ODC-By 1.0). Read-only and completely separate from PlayNexus gameplay.
 */

export interface HistSource { name: string; url: string; licence: string; licenceUrl: string; attribution: string; importedAt: string | null; dataVersion: string | null; archiveSha256: string | null }
interface Wrapped { source: HistSource; imported: boolean }

export interface BatLine { innings: number; runs: number; balls: number; outs: number; notOuts: number; highest: string | null; average: number | null; strikeRate: number | null; fours: number; sixes: number; fifties: number; hundreds: number }
export interface BowlLine { innings: number; balls: number; overs: string; runs: number; wickets: number; maidens: number; dots: number; best: string | null; average: number | null; economy: number | null; strikeRate: number | null; fourW: number; fiveW: number }
export interface FieldLine { catches: number; stumpings: number; runOuts: number }
export type BatLeader = BatLine & { playerId: string; name: string };
export type BowlLeader = BowlLine & { playerId: string; name: string };
export interface Figure { playerId: string; name: string; team: string; opponent: string; wickets: number; runs: number; overs: string; matchId: number; season: number; date: string }
export interface Score { playerId: string; name: string; team: string; opponent: string; runs: number; balls: number; notOut: boolean; fours: number; sixes: number; matchId: number; season: number; date: string }
export interface TeamTotal { team: string; opponent: string; runs: number; wickets: number; overs: string; innings: number; matchId: number; season: number; date: string; venue: string }

export interface FinalSummary {
  champion: string | null; runnerUp: string | null; championNote: string | null;
  final: { matchId: number; teams: [string, string]; result: string; venue: string; date: string } | null;
}

export interface Overview extends Wrapped {
  totals?: { matches: number; players: number; seasons: number };
  seasons?: (FinalSummary & { season: number; label: string; matches: number; leagueMatches: number; playoffMatches: number; teams: number; firstDate: string; lastDate: string })[];
  leaders?: { runs: BatLeader[]; wickets: BowlLeader[] };
}

export interface TableRow { team: string; played: number; won: number; lost: number; tied: number; noResult: number; points: number; runsFor: number; ballsFaced: number; runsAgainst: number; ballsBowled: number; nrr: number | null }
export interface Fixture {
  id: number; date: string; venue: string; city: string | null; stage: string | null; matchNumber: number | null; teams: [string, string];
  result: string; resultType: string; winner: string | null; method: string | null; playerOfMatch: { name: string; playerId: string | null }[];
  innings: { team: string; runs: number; wickets: number; overs: string }[]; superOver: boolean;
}
export interface SeasonDetail extends Wrapped, FinalSummary {
  season: number; label: string; teams: string[];
  coverage: { matchesInData: number; leagueMatchesInData: number; playoffMatchesInData: number; firstDate: string; lastDate: string; finalInData: boolean };
  table: TableRow[]; fixtures: Fixture[];
  leaders: { runs: BatLeader[]; wickets: BowlLeader[]; sixes: BatLeader[]; bestFigures: Figure[]; highestScores: Score[]; highestTotals: TeamTotal[] };
}

export interface Fow { n: number | null; runs: number; over: string; player: string; playerId: string | null; kind: string }
export interface Partnership { n: number; runs: number; balls: number; unbroken: boolean; batters: { name: string; playerId: string | null; runs: number; balls: number }[] }
export interface OverSummary { over: number; runs: number; wickets: number; total: number }
export interface MatchInnings {
  number: number; team: string; bowlingTeam: string; superOver: boolean; runs: number; wickets: number; legalBalls: number; allOut: boolean;
  extras: { wides: number; noballs: number; byes: number; legbyes: number; penalty: number; total: number };
  targetRuns: number | null; targetBalls: number | null; overs: OverSummary[]; fow: Fow[]; partnerships: Partnership[]; didNotBat: string[]; absentHurt: string[];
  oversText: string; runRate: number | null;
  batting: { playerId: string; name: string; position: number; runs: number; balls: number; fours: number; sixes: number; out: boolean; dismissal: string | null; dismissalText: string; strikeRate: number | null; team: string }[];
  bowling: { playerId: string; name: string; order: number; balls: number; overs: string; runs: number; wickets: number; maidens: number; dots: number; fours: number; sixes: number; wides: number; noballs: number; economy: number | null; team: string }[];
}
export interface MatchDetail extends Wrapped {
  match: {
    id: number; season: number; seasonLabel: string; startDate: string; dates: string[]; venue: string; city: string | null; team1: string; team2: string;
    tossWinner: string | null; tossDecision: string | null; resultType: string; winner: string | null; method: string | null; eliminator: string | null;
    stage: string | null; matchNumber: number | null; oversLimit: number; ballsPerOver: number; dataVersion: string; result: string;
    playerOfMatch: { name: string; playerId: string | null }[];
  };
  squads: { team: string; players: { playerId: string; name: string }[] }[];
  innings: MatchInnings[];
  prev: { id: number; team1: string; team2: string } | null;
  next: { id: number; team1: string; team2: string } | null;
}

export interface PlayerListItem { playerId: string; name: string; matches: number; runs: number; wickets: number; firstSeason: number | null; lastSeason: number | null; teams: string[] }
export interface PlayersPage extends Wrapped { items: PlayerListItem[]; total: number; page: number; pageSize: number; totalPages: number; query: string; sort: string }

export interface PlayerCore {
  player: { id: string; name: string };
  career: { matches: number; playerOfMatch: number; batting: BatLine | null; bowling: BowlLine | null; fielding: FieldLine };
  teams: { team: string; matches: number; seasons: number[] }[];
}
export interface PlayerProfile extends Wrapped, PlayerCore {
  seasons: { season: number; matches: number; teams: string[]; batting: BatLine | null; bowling: BowlLine | null; fielding: FieldLine }[];
  best: { scores: Score[]; figures: Figure[] };
  recent: { matchId: number; date: string; season: number; team: string; opponent: string; result: string; batting: string | null; bowling: string | null }[];
}
export interface Compare extends Wrapped { players: [PlayerCore, PlayerCore]; sharedMatches: { sameTeam: number; opposingTeams: number } }

export interface TeamLine { team: string; played: number; won: number; lost: number; tied: number; superOverWins: number; noResult: number; firstSeason: number; lastSeason: number; seasons: number; titles: number; finals: number; alsoAppearsAs: string[] }
export interface TeamsList extends Wrapped { teams: TeamLine[]; groupingNote: string }
/** Toss decisions and results (decided = matches with a recorded winner; ties / no results excluded). */
export interface TossLine { tosses: number; choseBat: number; choseField: number; decided: number; tossWinnerWon: number }
export interface TeamToss { matches: number; won: TossLine; lostTossDecided: number; lostTossWon: number }
export interface TeamDetail extends Wrapped {
  team: TeamLine;
  headToHead: { opponent: string; played: number; won: number; lost: number; tied: number; noResult: number }[];
  seasons: { season: number; played: number; won: number; lost: number; playoffStages: string | null; champion: boolean }[];
  topRunScorers: BatLeader[]; topWicketTakers: BowlLeader[]; highestTotals: TeamTotal[];
  vs: string | null; vsMatches: { id: number; season: number; date: string; venue: string; stage: string | null; teams: [string, string]; result: string }[];
  /** Absent from responses cached before the toss stats were added. */
  toss?: TeamToss;
}
export interface VenuesList extends Wrapped {
  venues: { venue: string; city: string | null; matches: number; firstSeason: number; lastSeason: number; averageFirstInnings: number | null; highestFirstInnings: number | null; battingFirstWins: number; chasingWins: number; toss?: TossLine | null }[];
  note: string;
}
export interface Records extends Wrapped {
  mostRuns: BatLeader[]; mostWickets: BowlLeader[]; mostSixes: BatLeader[]; highestScores: Score[]; bestFigures: Figure[]; highestTotals: TeamTotal[]; lowestTotals: TeamTotal[];
  fastestFifties: (Omit<Score, "runs" | "notOut" | "fours" | "sixes"> & { finalScore: number })[];
  fastestHundreds: (Omit<Score, "runs" | "notOut" | "fours" | "sixes"> & { finalScore: number })[];
  mostSixesInnings: Score[];
  mostCatches: { playerId: string; name: string; catches: number; stumpings: number }[];
  bestEconomy: { playerId: string; name: string; balls: number; overs: string; runs: number; wickets: number; economy: number | null }[];
  bestStrikeRate: { playerId: string; name: string; balls: number; runs: number; strikeRate: number | null }[];
  qualifications: Record<string, string>;
}

export interface AdminImports {
  source: HistSource;
  imports: { id: string; sourceUrl: string; sha256: string | null; byteSize: number | null; fileCount: number | null; status: "RUNNING" | "SUCCEEDED" | "FAILED" | "NOOP"; trigger: string; startedAt: string; finishedAt: string | null; matchesSeen: number; matchesCreated: number; matchesUpdated: number; matchesUnchanged: number; matchesSkipped: number; errorSummary: string | null; dataVersion: string | null }[];
  totals: { matches: number; players: number };
  coverage: { season: number; matches: number; leagueMatches: number; finalInData: boolean }[];
  latestFailures: { importId: string; status: string; items: { file: string; matchId: number | null; issues: string[] }[] } | null;
}

export const histPath = {
  hub: "/cricket-history",
  season: (s: number) => `/cricket-history/${s}`,
  match: (id: number) => `/cricket-history/match/${id}`,
  player: (id: string) => `/cricket-history/players/${id}`,
  team: (name: string) => `/cricket-history/teams/${encodeURIComponent(name)}`,
};

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "–";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "–" : d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}
export const fmtNum = (v: number | null | undefined, digits = 2) => (v === null || v === undefined ? "–" : v.toFixed(digits));
export const fmtNrr = (v: number | null) => (v === null ? "–" : `${v > 0 ? "+" : ""}${v.toFixed(3)}`);
