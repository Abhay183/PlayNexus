/**
 * Nexus Premier League (NPL) engine – shared types.
 * MIRRORED: apps/web/src/league/engine/* and apps/api/src/league/engine/* must stay
 * byte-identical (apps/api/test/league-mirror.test.ts enforces it). Edit the web copy, then copy it over.
 * Pure TypeScript: no imports outside this folder, no DOM, no Node APIs.
 */

export type Role = "BAT" | "BOWL" | "AR" | "WK";
export type Hand = "R" | "L";
/** Pace: fast / medium. Spin: off (finger), leg (wrist), orthodox (left-arm finger), wrist (left-arm wrist). */
export type BowlType = "fast" | "medium" | "off" | "leg" | "orthodox" | "wrist" | "none";
/** Overs per innings: 2 / 5 / 10 / 20 in engine v1–v2; any whole number 1–50 from engine v3. */
export type Overs = number;
/** BEGINNER and LEGEND exist from engine v3 (EASY / NORMAL / HARD keep their v2 values). */
export type Difficulty = "BEGINNER" | "EASY" | "NORMAL" | "HARD" | "LEGEND";
export type Phase = "powerplay" | "middle" | "death";

export interface Ratings {
  /** Batting technique 1-100 (survival, placement). */
  tech: number;
  /** Batting power 1-100 (boundary hitting). */
  power: number;
  /** Bowling skill 1-100 (wicket-taking, deception). */
  skill: number;
  /** Bowling control 1-100 (accuracy, economy). */
  control: number;
  /** Fielding 1-100 (keeping for WKs). */
  field: number;
}

export interface Player {
  id: string;
  teamId: string;
  name: string;
  /** Surname used in scorecards / commentary ("c Kumar b Fraser"). Unique league-wide. */
  short: string;
  role: Role;
  bat: Hand;
  bowl: BowlType;
  /** Bowling arm. */
  arm: Hand;
  overseas: boolean;
  /** Fictional player's nationality code (IND, AUS, ENG, RSA, NZ, WI, SL, AFG, BAN, ...). */
  nation: string;
  age: number;
  r: Ratings;
}

export interface Team {
  id: string;
  name: string;
  short: string;
  city: string;
  colors: { primary: string; secondary: string; accent: string };
  motto: string;
  ground: string;
  /** One-line description of the squad's character. */
  style: string;
}

/**
 * The teams + players a match or season is played with. Game logic never reads module-level data:
 * every function that needs a player takes a Roster (seasons store the dataset they were created with,
 * so publishing a new dataset never changes an existing season or its deterministic replay).
 */
export interface Roster {
  teams: Team[];
  players: Player[];
}

/* ------------------------------ deliveries ------------------------------ */

export type PaceDelivery = "good_length" | "yorker" | "bouncer" | "slower" | "wide_yorker";
export type SpinDelivery = "stock" | "arm_ball" | "flighted" | "quicker" | "wrong_un";
export type DeliveryKind = PaceDelivery | SpinDelivery;
/** Lines a bowler can aim at (relative to the batter: "off" = outside off stump). */
export type InputLine = "off" | "middle" | "leg" | "wide-off";
/** Lines a delivery can actually end up on ("down-leg" only happens by mistake → wide). */
export type Line = InputLine | "down-leg";
export type Length = "yorker" | "full" | "good" | "short" | "bouncer" | "full_toss";

export interface Delivery {
  kind: DeliveryKind;
  /** Where the bowler aimed. */
  aim: InputLine;
  /** Where it actually went. */
  line: Line;
  length: Length;
  /** km/h */
  speed: number;
  /** Execution quality 0..1 (1 = exactly as intended). */
  quality: number;
  /** Illegal delivery, decided at release (before the batter plays). */
  extra: "wd" | "nb" | null;
  /** Human label, e.g. "Yorker, middle stump, 143 km/h". */
  label: string;
}

/** defend / ground / loft exist in every engine version; drive / cut / pull / sweep from engine v3. */
export type Shot = "defend" | "ground" | "loft" | "drive" | "cut" | "pull" | "sweep";
export type Direction = "off" | "straight" | "leg";

/* ------------------------------ engine v3: bowling plan, field, conditions ------------------------------ */

/** Length a bowler aims for (v3). Spinners can't choose "bouncer". */
export type BowlLength = "yorker" | "full" | "good" | "short" | "bouncer";
/** Pace bowlers: slower ball / stock / effort ball. Spinners: flighted / stock / flat & quicker. */
export type PaceBand = "slow" | "stock" | "quick";
/** Spin variations (v3): stock turn, arm ball (goes straight on), wrong'un (wrist spinners only). Pace: "none". */
export type Variation = "none" | "arm_ball" | "wrong_un";

export type FieldPreset = "attacking" | "balanced" | "defensive" | "death" | "spin_trap";

export type Pitch = "flat" | "green" | "dry" | "slow";
export type Weather = "clear" | "overcast" | "humid";
export interface Conditions {
  pitch: Pitch;
  weather: Weather;
  /** Day/night match: with humid weather, dew forms late in the second innings. */
  night: boolean;
}

/** Field setting history entry: from legal ball `from` of the innings (and delivery index `n`). */
export interface FieldChange {
  n: number;
  from: number;
  preset: FieldPreset;
  /** Fielders outside the 30-yard circle after the fielding-restriction clamp. */
  out: number;
  by: "USER" | "AI";
}

export interface BatInput {
  shot: Shot;
  direction: Direction;
  /** Signed timing error in ms: negative = early, positive = late, 0 = perfect. Clamped to ±400. */
  timing: number;
}

/** Engine v1–v2 bowling input (also accepted in v3, where it is converted to a BowlPlan). */
export interface LegacyBowlInput {
  delivery: DeliveryKind;
  line: InputLine;
  /** Skill-meter accuracy 0..1 (1 = perfect). */
  accuracy: number;
}

/** Engine v3 bowling input: length + line + pace band (+ spin variation). */
export interface BowlPlan {
  length: BowlLength;
  line: InputLine;
  pace: PaceBand;
  variation: Variation;
  /** Skill-meter accuracy 0..1 (1 = perfect). */
  accuracy: number;
}

export type BowlInput = LegacyBowlInput | BowlPlan;

/* ------------------------------ match ------------------------------ */

/** hit_wicket only occurs from engine v3. */
export type DismissalKind = "bowled" | "caught" | "lbw" | "run_out" | "stumped" | "hit_wicket";

export interface Wicket {
  kind: DismissalKind;
  batter: string;
  /** Bowler credited (null for run outs). */
  bowler: string | null;
  fielder: string | null;
}

export type BallMode = "AI" | "USER_BAT" | "USER_BOWL";

/**
 * Engine v4 fielding layer: the notable piece of fielding on a delivery (null when there was none – dots, routine
 * singles, sixes, bowled / lbw, wides). `fielder` is a player id from the FIELDING side's XI (the keeper for
 * keeper catches and edges, the bowler for caught & bowled). See fielding.ts for the rules and rates.
 */
export type FieldingPlay =
  | { kind: "catch"; fielder: string; style: "regulation" | "diving" | "running" | "boundary" | "keeper" | "caught_and_bowled" }
  | { kind: "dropped"; fielder: string; chance: "hard" | "regulation" | "sitter" }
  /** Dive / slide at the rope: the ball stays in, runs = 4 − saved (saved 1 or 2). */
  | { kind: "boundary_save"; fielder: string; saved: number }
  /** Infield dive that stops a single (→ 0) or a ball racing to the fence (→ 0 / 1). */
  | { kind: "diving_stop"; fielder: string; saved: number }
  /** Fumble: `extra` run(s) given away (already included in `runs`). */
  | { kind: "misfield"; fielder: string; extra: number }
  /** hit = true → the wicket on this ball is the run out (wicket.fielder === fielder). */
  | { kind: "run_out_chance"; fielder: string; direct: boolean; hit: boolean }
  /** A boundary four the fielder chased / dived for but couldn't stop. */
  | { kind: "beaten"; fielder: string };

export interface BallEvent {
  /** Delivery index within the innings (0-based, counts extras). */
  n: number;
  /** 0-based over number. */
  over: number;
  /** Display label "over.ball", e.g. "4.3" (an extra shows the ball it precedes). */
  label: string;
  bowler: string;
  striker: string;
  nonStriker: string;
  mode: BallMode;
  delivery: Delivery;
  input: BatInput | BowlInput | null;
  /** User-batting feedback: timing quality 0..1 and contact 0..1. */
  timingQuality: number | null;
  contact: number | null;
  /** Runs off the bat. */
  runs: number;
  extras: { kind: "wd" | "nb" | "b" | "lb"; runs: number } | null;
  /** Total added to the score by this delivery. */
  total: number;
  legal: boolean;
  /** This delivery was a free hit. */
  freeHit: boolean;
  /** A dismissal was cancelled because of the free hit. */
  freeHitSaved: boolean;
  boundary: 4 | 6 | null;
  wicket: Wicket | null;
  /** Fielding region the ball went to (for wagon wheels), null for misses/extras. */
  region: string | null;
  commentary: string;
  /** Score after this delivery: [runs, wickets]. */
  score: [number, number];
  /** v3: field setting in force for this ball. */
  field?: FieldPreset;
  /** v4: fielding play on this ball (null = nothing notable). Absent on v1–v3 events. */
  fielding?: FieldingPlay | null;
}

export interface InningsState {
  index: number;
  /** 0 = main innings; 1..5 = super over number. */
  superOver: number;
  battingTeam: string;
  bowlingTeam: string;
  maxOvers: number;
  maxWickets: number;
  target: number | null;
  /** Batting order (player ids) available for this innings. */
  order: string[];
  runs: number;
  wickets: number;
  /** Legal balls bowled. */
  legal: number;
  /** All deliveries bowled (incl. extras). */
  deliveries: number;
  striker: string;
  nonStriker: string;
  /** Index into `order` of the next batter in. */
  next: number;
  /** Bowler of the current over (null between overs). */
  bowler: string | null;
  lastOverBowler: string | null;
  /** Legal balls bowled per bowler. */
  bowlerBalls: Record<string, number>;
  /** Players not allowed to bowl this innings (keeper, previous super-over bowler). */
  barredBowlers: string[];
  freeHit: boolean;
  bouncersThisOver: number;
  lastKind: DeliveryKind | null;
  /** The user's side is being simulated by the AI for the rest of this innings. */
  auto: boolean;
  /** v3: current field setting (preset as chosen; the restriction clamp is in fieldLog). */
  field?: FieldPreset;
  /** v3: every field change in this innings, in order. */
  fieldLog?: FieldChange[];
  balls: BallEvent[];
  done: boolean;
}

export interface MatchConfig {
  /** Unique id (the server uses the DB id). Part of every RNG key. */
  matchId: string;
  /** Secret seed (season seed on the server). Never sent to clients in server mode. */
  seed: string;
  overs: Overs;
  difficulty: Difficulty;
  home: string;
  away: string;
  /** Team the human controls, or null for AI vs AI. */
  userTeam: string | null;
  /** The two sides' teams and squads (a snapshot – see Roster). */
  roster: Roster;
  /** Outcome-model version (default ENGINE_VERSION). Seasons pass their own engineVersion so old seasons replay exactly. */
  engine?: number;
  /** v3: pitch + weather. Omitted → derived deterministically from seed + matchId (see conditions.ts). */
  conditions?: Conditions;
  /** v3: what a tie after the main innings means: "super_over" (default) or "shared" (match tied, no Super Over). */
  tie?: "super_over" | "shared";
}

export type TossCall = "heads" | "tails";
export type TossChoice = "bat" | "bowl";

export interface TossState {
  call: TossCall;
  coin: TossCall;
  winner: string;
  decision: TossChoice;
}

export interface XISelection {
  /** 11 player ids in batting order. */
  players: string[];
  keeper: string;
  /** v3: captain and vice-captain (both in the XI). Leadership only – no rating changes. */
  captain?: string;
  viceCaptain?: string;
}

export type MatchAction =
  | { type: "TOSS"; call: TossCall }
  | { type: "DECIDE"; choice: TossChoice }
  | { type: "XI"; players: string[]; keeper?: string; captain?: string; viceCaptain?: string }
  | { type: "FIELD"; preset: FieldPreset }
  | { type: "BOWLER"; playerId: string }
  | { type: "BAT"; input: BatInput }
  | { type: "BOWL"; input: BowlInput }
  | { type: "SIM_INNINGS" }
  | { type: "SIM_MATCH" };

export type Pending =
  | { kind: "TOSS" }
  | { kind: "DECIDE" }
  | { kind: "XI" }
  | { kind: "BOWLER"; innings: number; over: number; eligible: string[] }
  | { kind: "BAT"; innings: number; over: number; ball: number; striker: string; nonStriker: string; bowler: string; freeHit: boolean; delivery: Delivery }
  | {
    kind: "BOWL"; innings: number; over: number; ball: number; striker: string; nonStriker: string; bowler: string; freeHit: boolean; options: DeliveryKind[]; bouncerUsed: boolean;
    /** v3: what this bowler may choose. */
    lengths?: BowlLength[]; paces?: PaceBand[]; variations?: Variation[];
  };

export interface TeamResultLine {
  runs: number;
  wickets: number;
  /** Legal balls actually faced in the main innings. */
  balls: number;
  /** Balls counted for NRR (full quota if bowled out). */
  nrrBalls: number;
  allOut: boolean;
  boundaries: number;
}

export interface MatchResult {
  winner: string;
  loser: string;
  /** "tie" only with MatchConfig.tie = "shared" (winner / loser are then ""). */
  type: "runs" | "wickets" | "super_over" | "boundary_count" | "tie";
  /** Runs or wickets margin (0 for super-over / boundary-count decisions). */
  margin: number;
  /** Balls remaining when a chase was completed. */
  ballsLeft: number;
  superOvers: number;
  text: string;
  /** Main-innings figures per team (super overs excluded – used for NRR). */
  teams: Record<string, TeamResultLine>;
}

export interface MatchState {
  v: number;
  config: MatchConfig;
  phase: "TOSS" | "DECIDE" | "XI" | "PLAY" | "DONE";
  toss: TossState | null;
  xi: Record<string, XISelection>;
  innings: InningsState[];
  pending: Pending | null;
  result: MatchResult | null;
  /** Every accepted user action, in order (replaying them from createMatch reproduces this state). */
  actions: MatchAction[];
  /** SIM_MATCH used: AI plays the user's side for the rest of the match. */
  autoMatch: boolean;
}

export type ActionResult = { ok: true; state: MatchState; events: BallEvent[] } | { ok: false; error: string };
