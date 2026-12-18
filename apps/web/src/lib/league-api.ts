/**
 * Typed client for the Nexus Premier League API (apps/api/src/league – contract in LEAGUE_CONTRACT §6).
 * Engine types are shared with the server through the mirrored engine in src/league/engine.
 */
import { api } from "./api";
import type {
  BallEvent, BatInput, BowlInput, BracketRound, CompetitionFormat, CompetitionStructure, Conditions, DatasetIssue, Difficulty, FieldPreset, LeagueDataset, MatchResult, MatchState,
  Overs, PlayerSeasonStats, PointsRule, RoundRobinFinish, Scorecard, SeasonLength, Seeding, Stage, TableRow,
} from "@/league/engine";

export type SeasonStatus = "ACTIVE" | "COMPLETED" | "ABANDONED";
export type FixtureStatus = "SCHEDULED" | "IN_PROGRESS" | "COMPLETED";

export interface AwardEntry { playerId: string; teamId: string; name: string; value: number; detail: string }

/** In /league/history each record also carries the datasetId of its season (team names come from that version). */
export interface SeasonRecords {
  highestTotal?: { teamId: string; vs: string; runs: number; wickets: number; overs: string; matchId: string; datasetId?: string } | null;
  bestBatting?: { playerId: string; teamId: string; name: string; runs: number; balls: number; notOut: boolean; matchId: string; datasetId?: string } | null;
  bestBowling?: { playerId: string; teamId: string; name: string; wickets: number; runs: number; matchId: string; datasetId?: string } | null;
  mostSixes?: { playerId: string; teamId: string; name: string; sixes: number; datasetId?: string } | null;
}

export type StageReached = "LEAGUE" | "ELIM" | "Q1" | "Q2" | "FINAL" | "CHAMPION";

/** goldBat / goldBall are internal keys (run leader / wicket leader); display names come from the dataset's `awards`. */
export interface SeasonAwardsFull {
  goldBat: AwardEntry | null;
  goldBall: AwardEntry | null;
  mvp: AwardEntry | null;
  emerging: AwardEntry | null;
  records?: SeasonRecords;
  userFinish?: { leaguePosition: number; stageReached: StageReached };
}

export type TieRule = "SUPER_OVER" | "SHARED";
export type ConditionsMode = "RANDOM" | "FIXED";

export interface SeasonInfo {
  id: string; teamId: string; datasetId: string; overs: Overs; length: SeasonLength; difficulty: Difficulty; status: SeasonStatus;
  championTeamId: string | null; awards: SeasonAwardsFull | null; createdAt: string; completedAt: string | null;
  /** Present from the engine-v3 API on (older API responses omit them). */
  engineVersion?: number; pointsRule?: PointsRule; tieRule?: TieRule; conditionsMode?: ConditionsMode; conditions?: Conditions | null;
}

export interface CreateSeasonBody {
  teamId: string; overs: Overs; length: SeasonLength; difficulty: Difficulty;
  pointsRule?: { win: number; tie: number; loss: number }; tieRule?: TieRule; conditionsMode?: ConditionsMode; conditions?: Conditions;
}

export interface SeasonListItem extends Omit<SeasonInfo, "awards"> { matchesTotal: number; matchesCompleted: number }

export type FixtureResult = Pick<MatchResult, "winner" | "text" | "type" | "margin" | "superOvers" | "teams">;

export interface FixtureSummary {
  id: string; stage: Stage; matchday: number; home: string; away: string; isUserMatch: boolean; status: FixtureStatus;
  completedAt: string | null; result: FixtureResult | null;
  /** Custom tournaments: group ("A" / "B"), knockout round + slot, and a display label ("Group A", "Semi-final" …). */
  group?: string | null; round?: number | null; slot?: number | null; label?: string;
}

/** Public descriptor of a dataset version (full data: leagueApi.dataset(id)). */
export interface DatasetRef { id: string; name: string; version: number }

export interface SeasonDetail {
  season: SeasonInfo;
  dataset: DatasetRef;
  fixtures: FixtureSummary[];
  table: TableRow[];
  leaders: { runs: PlayerSeasonStats[]; wickets: PlayerSeasonStats[]; mvp: PlayerSeasonStats[]; sixes: PlayerSeasonStats[] };
  nextMatch: (FixtureSummary & { pendingAiBefore: number }) | null;
  nextAction: "ADVANCE" | "PLAY" | "DONE";
  playoffs: { leagueComplete: boolean; qualified: string[]; q1: FixtureSummary | null; elim: FixtureSummary | null; q2: FixtureSummary | null; final: FixtureSummary | null };
  progress: { completed: number; total: number; leagueMatches: number };
}

export interface SeasonStats { players: PlayerSeasonStats[]; teams: TableRow[]; awards: SeasonAwardsFull | null; provisional: boolean }

export interface HistoryResponse {
  seasons: { id: string; teamId: string; datasetId: string; overs: Overs; length: SeasonLength; difficulty: Difficulty; championTeamId: string | null; awards: SeasonAwardsFull | null; createdAt: string; completedAt: string | null }[];
  summary: { completed: number; abandoned: number; titles: number };
  records: SeasonRecords;
}

export interface MatchView {
  id: string; seasonId: string;
  /** SEASON or a custom TOURNAMENT (name = the tournament's name); older API responses omit it. */
  competition?: { kind: "SEASON" | "TOURNAMENT"; name: string | null };
  /** Tournament matches: "Group A", "Quarter-final", "Final" …; null for seasons. */
  stageLabel?: string | null; group?: string | null; round?: number | null; datasetId: string; stage: Stage; matchday: number; home: string; away: string; isUserMatch: boolean; userTeamId: string;
  overs: Overs; difficulty: Difficulty; status: FixtureStatus; seasonStatus: SeasonStatus; completedAt: string | null;
  /** Engine version of the season (v3+: conditions / field / new shots). */
  engineVersion?: number; conditions?: Conditions | null; tieRule?: TieRule;
  result: MatchResult | null; state: MatchState | null; scorecard: Scorecard | null;
  minBallIntervalMs: number; nextBallAllowedAt: string | null;
  /** Match state sequence number (actions applied); sent back as `seq` with the next action. Older API responses omit it. */
  seq?: number;
}

/* ------------------------------ custom tournaments ------------------------------ */

export interface TournamentFinish { reached: string; position: number | null; group: string | null }
export type TournamentAwards = Omit<SeasonAwardsFull, "userFinish"> & { userFinish?: TournamentFinish };

export interface TournamentInfo extends Omit<SeasonInfo, "awards" | "length"> {
  kind: "TOURNAMENT"; name: string; format: CompetitionFormat; structure: CompetitionStructure; awards: TournamentAwards | null;
}

export interface TournamentListItem {
  id: string; name: string | null; format: CompetitionFormat; teamId: string; datasetId: string; overs: Overs; difficulty: Difficulty; status: SeasonStatus;
  championTeamId: string | null; createdAt: string; completedAt: string | null; teams: number; rounds: 1 | 2; finish: RoundRobinFinish;
  matchesCompleted: number; matchesTotal: number; matchesScheduled: number;
}

export interface CreateTournamentBody {
  name: string; format: CompetitionFormat; teamIds: string[]; teamId: string; seeding: Seeding; rounds?: 1 | 2; finish?: RoundRobinFinish;
  overs: Overs; difficulty: Difficulty; pointsRule?: { win: number; tie: number; loss: number }; tieRule?: TieRule; conditionsMode?: ConditionsMode; conditions?: Conditions;
}

export interface TournamentDetail {
  tournament: TournamentInfo;
  dataset: DatasetRef;
  fixtures: FixtureSummary[];
  /** ROUND_ROBIN: the league table. */
  table: TableRow[] | null;
  /** GROUPS: one table per group. */
  groups: { id: string; table: TableRow[] }[];
  /** KNOCKOUT (always) / GROUPS (once the groups are complete): the bracket. */
  bracket: BracketRound[] | null;
  /** ROUND_ROBIN with a final or playoffs. */
  playoffs: { leagueComplete: boolean; qualified: string[]; q1: FixtureSummary | null; elim: FixtureSummary | null; q2: FixtureSummary | null; final: FixtureSummary | null } | null;
  leaders: SeasonDetail["leaders"];
  nextMatch: (FixtureSummary & { pendingAiBefore: number }) | null;
  nextAction: "ADVANCE" | "PLAY" | "DONE";
  /** total = all matches the format will have; scheduled = created so far (knockout rounds unlock as they go). */
  progress: { completed: number; scheduled: number; total: number };
}

export interface TournamentStats { players: PlayerSeasonStats[]; awards: TournamentAwards | null; provisional: boolean }

export interface ActionResponse { match: MatchView; events: BallEvent[]; ballsPlayed: number }

/**
 * Idempotency of a match action: `seq` = the MatchView.seq the action was made against (409 + the current match if the
 * match has moved on), `key` = client idempotency key (a retry with the same key returns the stored result).
 */
export interface ActMeta { seq?: number; key?: string }
/** 409 body of a stale action: the current match, so the client can resync. */
export interface StaleBody { code: "STALE_SEQ"; message: string; match: MatchView }

/** A published dataset version (immutable). */
export interface PublicDataset extends DatasetRef { status?: DatasetStatus; publishedAt: string | null; data: LeagueDataset }

export interface LeagueMeta {
  engineVersion: number;
  /** The currently PUBLISHED dataset: league / award names, teams and squads for new seasons and exhibitions. */
  dataset: PublicDataset;
  rules: { maxActiveSeasons: number; minBallIntervalMs: number; xp?: Record<string, number>; leagueGamesPerTeam?: Record<SeasonLength, number> } & Record<string, unknown>;
}

/* ------------------------------ admin: datasets (permission league.manage) ------------------------------ */

export type DatasetStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";
export interface DatasetListItem {
  id: string; name: string; version: number; status: DatasetStatus; notes: string | null; createdAt: string; updatedAt: string; publishedAt: string | null;
  createdBy: string | null; leagueName: string; counts: { teams: number; players: number; overseas: number }; seasons: number; errors: number;
}
export interface DatasetValidationReport { ok: boolean; errors: DatasetIssue[]; warnings: DatasetIssue[] }
export interface DatasetDetail extends Omit<DatasetListItem, "leagueName" | "counts" | "errors"> {
  data: LeagueDataset;
  validation: DatasetValidationReport;
  /** Only on import: file-level problems (bad CSV cells etc.). */
  importIssues?: DatasetIssue[];
}

const dsPath = (id: string) => `/admin/league/datasets/${encodeURIComponent(id)}`;

export const adminLeagueApi = {
  list: () => api<DatasetListItem[]>("/admin/league/datasets"),
  get: (id: string) => api<DatasetDetail>(dsPath(id)),
  /** New draft copied from `fromId` (default: the published version). */
  createDraft: (body: { fromId?: string; name?: string }) => api<DatasetDetail>("/admin/league/datasets", { json: body }),
  /** Multipart (the JSON body limit is 100 KB): `data` file = dataset JSON, plus name / notes. */
  saveDraft: (id: string, patch: { data?: LeagueDataset; name?: string; notes?: string }) => {
    const fd = new FormData();
    if (patch.name !== undefined) fd.append("name", patch.name);
    if (patch.notes !== undefined) fd.append("notes", patch.notes);
    if (patch.data !== undefined) fd.append("data", new Blob([JSON.stringify(patch.data)], { type: "application/json" }), "dataset.json");
    return api<DatasetDetail>(dsPath(id), { method: "PATCH", body: fd });
  },
  /** Import JSON or CSV files into a NEW draft. */
  importDraft: (input: { format: "json" | "csv"; name?: string; files: Partial<Record<"json" | "teams" | "players" | "league", File | Blob>> }) => {
    const fd = new FormData();
    fd.append("format", input.format);
    if (input.name) fd.append("name", input.name);
    for (const [k, f] of Object.entries(input.files)) if (f) fd.append(k, f, k === "json" ? "dataset.json" : `${k}.csv`);
    return api<DatasetDetail>("/admin/league/datasets/import", { method: "POST", body: fd });
  },
  publish: (id: string) => api<DatasetDetail>(`${dsPath(id)}/publish`, { method: "POST" }),
  archive: (id: string) => api<DatasetDetail>(`${dsPath(id)}/archive`, { method: "POST" }),
  remove: (id: string) => api<{ ok: true }>(dsPath(id), { method: "DELETE" }),
};

export const leagueApi = {
  meta: () => api<LeagueMeta>("/league/meta"),
  /** A published (possibly since archived) dataset version – what seasons reference. Immutable, so cache forever. */
  dataset: (id: string) => api<PublicDataset>(`/league/datasets/${encodeURIComponent(id)}`),
  seasons: () => api<SeasonListItem[]>("/league/seasons"),
  createSeason: (body: CreateSeasonBody) => api<SeasonDetail>("/league/seasons", { json: body }),
  season: (id: string) => api<SeasonDetail>(`/league/seasons/${encodeURIComponent(id)}`),
  stats: (id: string) => api<SeasonStats>(`/league/seasons/${encodeURIComponent(id)}/stats`),
  advance: (id: string) => api<SeasonDetail & { simulated: FixtureSummary[] }>(`/league/seasons/${encodeURIComponent(id)}/advance`, { method: "POST" }),
  abandon: (id: string) => api<{ ok: true }>(`/league/seasons/${encodeURIComponent(id)}/abandon`, { method: "POST" }),
  history: () => api<HistoryResponse>("/league/history"),
  tournaments: () => api<TournamentListItem[]>("/league/tournaments"),
  createTournament: (body: CreateTournamentBody) => api<TournamentDetail>("/league/tournaments", { json: body }),
  tournament: (id: string) => api<TournamentDetail>(`/league/tournaments/${encodeURIComponent(id)}`),
  tournamentStats: (id: string) => api<TournamentStats>(`/league/tournaments/${encodeURIComponent(id)}/stats`),
  advanceTournament: (id: string) => api<TournamentDetail & { simulated: FixtureSummary[] }>(`/league/tournaments/${encodeURIComponent(id)}/advance`, { method: "POST" }),
  abandonTournament: (id: string) => api<{ ok: true }>(`/league/tournaments/${encodeURIComponent(id)}/abandon`, { method: "POST" }),
  deleteTournament: (id: string) => api<{ ok: true }>(`/league/tournaments/${encodeURIComponent(id)}`, { method: "DELETE" }),
  match: (id: string) => api<MatchView>(`/league/matches/${encodeURIComponent(id)}`),
  /** The match plus its season's dataset version in one request (the match page's first load). */
  matchWithDataset: (id: string) => api<MatchView & { dataset?: PublicDataset }>(`/league/matches/${encodeURIComponent(id)}?include=dataset`),
  toss: (id: string, call: "heads" | "tails", m: ActMeta = {}) => api<ActionResponse>(`/league/matches/${encodeURIComponent(id)}/toss`, { json: { call, ...m } }),
  decide: (id: string, choice: "bat" | "bowl", m: ActMeta = {}) => api<ActionResponse>(`/league/matches/${encodeURIComponent(id)}/decide`, { json: { choice, ...m } }),
  xi: (id: string, players: string[], keeper?: string, captain?: string, viceCaptain?: string, m: ActMeta = {}) =>
    api<ActionResponse>(`/league/matches/${encodeURIComponent(id)}/xi`, { json: { players, ...(keeper ? { keeper } : {}), ...(captain ? { captain } : {}), ...(viceCaptain ? { viceCaptain } : {}), ...m } }),
  field: (id: string, preset: FieldPreset, m: ActMeta = {}, spots?: string[]) =>
    api<ActionResponse>(`/league/matches/${encodeURIComponent(id)}/field`, { json: { preset, ...(preset === "custom" && spots ? { spots } : {}), ...m } }),
  bowler: (id: string, playerId: string, m: ActMeta = {}) => api<ActionResponse>(`/league/matches/${encodeURIComponent(id)}/bowler`, { json: { playerId, ...m } }),
  ball: (id: string, input: BatInput | BowlInput, m: ActMeta = {}) => api<ActionResponse>(`/league/matches/${encodeURIComponent(id)}/ball`, { json: { input, ...m } }),
  /** Engine v5: answer a pending REVIEW – take the review (DRS) or accept the on-field decision. */
  review: (id: string, take: boolean, m: ActMeta = {}) => api<ActionResponse>(`/league/matches/${encodeURIComponent(id)}/review`, { json: { take, ...m } }),
  simulateInnings: (id: string, m: ActMeta = {}) => api<ActionResponse>(`/league/matches/${encodeURIComponent(id)}/simulate-innings`, { json: m }),
  simulateMatch: (id: string, m: ActMeta = {}) => api<ActionResponse>(`/league/matches/${encodeURIComponent(id)}/simulate-match`, { json: m }),
};

/** Stage labels shown in fixtures, brackets and history. */
export const STAGE_LABEL: Record<Stage, string> = { LEAGUE: "League", Q1: "Qualifier 1", ELIM: "Eliminator", Q2: "Qualifier 2", FINAL: "Final", KO: "Knockout" };
export const FORMAT_LABEL: Record<CompetitionFormat, string> = { KNOCKOUT: "Knockout", ROUND_ROBIN: "Round robin", GROUPS: "Groups → knockout" };
export const STAGE_REACHED_LABEL: Record<StageReached, string> = {
  LEAGUE: "League stage", ELIM: "Eliminator", Q1: "Qualifier 1", Q2: "Qualifier 2", FINAL: "Runner-up", CHAMPION: "Champions",
};
export const DIFFICULTY_LABEL: Record<Difficulty, string> = { BEGINNER: "Beginner", EASY: "Easy", NORMAL: "Normal", HARD: "Hard", LEGEND: "Legend" };
/** "Quick (9 league games)" – games per team = (teams − 1), doubled for a full season. */
export function lengthLabel(length: SeasonLength, teams: number): string {
  const g = (teams - 1) * (length === "FULL" ? 2 : 1);
  return `${length === "QUICK" ? "Quick" : "Full"} (${g} league games)`;
}
