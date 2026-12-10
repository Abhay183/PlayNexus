/**
 * Public types of the broadcast cricket scene (framework-free; safe to import from React code).
 *
 * The scene never decides outcomes: the engine/server decides every BallEvent and the scene
 * only choreographs it. Everything visual is drawn procedurally (original art, no assets).
 */
import type { BallEvent, BowlType, Delivery, Direction, DismissalKind, FieldPreset, Hand, Pitch, Role, Shot, Weather } from "../../../../league/engine/types";
import type { FieldSpot } from "../../../../league/engine/field";

export type SceneQuality = "high" | "medium" | "low";
export type TimeOfDay = "day" | "dusk" | "night";

/** Team kit colours (from the dataset's Team.colors). */
export interface Kit {
  primary: string;
  secondary: string;
  accent: string;
  /** Short team code (e.g. "SNC") – used on the big screen / flags. */
  short?: string;
  name?: string;
}

export interface SceneTeams {
  batting: Kit;
  bowling: Kit;
}

export interface SceneConditions {
  pitch: Pitch;
  weather: Weather;
  /** Day/night match – floodlights on. */
  night: boolean;
  /** Optional explicit sky; default: night → "night", else "day". */
  timeOfDay?: TimeOfDay;
}

/** One player as the scene needs them (names come from the dataset). */
export interface ScenePlayer {
  id: string;
  name: string;
  /** Surname / scorecard name. */
  short?: string;
  /** Batting hand. */
  hand?: Hand;
  role?: Role;
  bowl?: BowlType;
  /** Bowling arm. */
  arm?: Hand;
}

export interface SceneFielder extends ScenePlayer {
  /** Unit-field spot (field.ts convention: batter's stumps = (0,0), +x off side, −y towards the bowler, radius 1 = boundary). */
  spot?: FieldSpot;
}

export interface MatchContext {
  striker: ScenePlayer;
  nonStriker: ScenePlayer;
  bowler: ScenePlayer;
  keeper: ScenePlayer;
  /** The nine other fielders (bowler and keeper excluded). Missing spots → the "balanced" field. */
  fielders: SceneFielder[];
  bowlerType: "pace" | "spin";
  /** Striker's batting hand (mirrors the field for left-handers). */
  handedness: Hand;
  field?: FieldPreset;
  /** Kits can change at the innings break. */
  teams?: SceneTeams;
  /** Optional text for the stadium big screen, e.g. "SNC 54/2 · 6.3 ov" (real state only). */
  scoreText?: string;
  /**
   * v5 change of ends: the end the bowler bowls from this over (over % 2; default 0). The camera always sits behind
   * the bowler, so on end 1 the stadium dressing (pavilion, big screen, sight screens, crowd, lights / shadows) is
   * turned 180° and the umpires have swapped roles.
   */
  end?: 0 | 1;
  /** 0-based over of the ball (informational; `end` decides the orientation). */
  over?: number;
}

export type CameraMode =
  | "broadcast" | "bowler" | "batter" | "ball" | "boundary" | "wicket" | "celebration" | "pavilion" | "overview"
  /** Side-on (square of the wicket) and the aerial "spider" camera – manual picks; the director never cuts to them. */
  | "side" | "spider"
  /**
   * Fielding cams (v3): "chase" tracks the chasing fielder and the ball together (looking out from the middle),
   * "closeup" frames one player (catch, drop, dive, reaction), "rope" is a low camera on the rope beside the fielder.
   */
  | "chase" | "closeup" | "rope";
/** "auto" lets the director pick per sequence; any other mode is a manual override. */
export type CameraChoice = CameraMode | "auto";

/** Audio hooks (the scene plays no sound itself). */
export type SceneCue =
  | "runup" | "release" | "bounce" | "bat" | "edge" | "pad" | "keeper" | "stumps" | "catch" | "throw" | "pickup"
  | "boundary" | "four" | "six" | "crowd" | "crowdBig" | "groan" | "appeal" | "umpire" | "whoosh" | "dive";

export type OverlayKind =
  | "FOUR" | "SIX" | "WICKET" | "WALK_OFF" | "NEW_BATTER" | "WIDE" | "NO_BALL" | "FREE_HIT" | "BYES" | "LEG_BYES" | "RUNS" | "REPLAY" | "DOT";

export interface OverlayPayload {
  runs?: number;
  /** Dismissal details for WICKET. */
  dismissal?: DismissalKind;
  batter?: ScenePlayer;
  bowler?: ScenePlayer;
  fielder?: ScenePlayer | null;
  /** NEW_BATTER card data. */
  player?: ScenePlayer;
  team?: Kit;
  /** REPLAY on/off. */
  on?: boolean;
  /** Emitted by skip() for a moment the user jumped over – show briefly (or not at all), never queue it. */
  skipped?: boolean;
}

export interface SceneCallbacks {
  onCue?: (cue: SceneCue, intensity: number) => void;
  onOverlay?: (kind: OverlayKind, payload: OverlayPayload) => void;
  /** A presentation moment started / reached its hold / was left (HUD hint: hide the score bug while `hudHidden`). */
  onPresentation?: (e: PresentationEvent) => void;
  /** The render tier changed (auto quality stepping, or setQuality). */
  onQualityChange?: (q: SceneQuality, reason: "auto" | "manual") => void;
}

/**
 * Canvas band the cameras frame their subject in, as fractions of the canvas height (HUD insets). The canvas still
 * renders edge to edge; the strips under the HUD just show extra ground / stand. Each value is clamped to 0..0.45.
 */
export interface SafeArea { top?: number; bottom?: number }

export interface AutoQualityOptions {
  /** Lowest / highest tier the auto tuner may pick (default low / high). */
  min?: SceneQuality;
  max?: SceneQuality;
  /** Tier to start from (default: the current one). */
  start?: SceneQuality;
}

/* ---------------------------------------------------------------- presentation moments (v2) */

export type PresentationKind = "prematch" | "toss" | "walkout" | "inningsBreak" | "matchWin" | "trophy" | "overChange" | "thirdUmpire" | "drsReview";

export interface PresentationEvent {
  kind: PresentationKind;
  /** start: began · hold: scripted part finished, holding the end state · exit: left (HUD may return). */
  phase: "start" | "hold" | "exit";
  hudHidden: boolean;
}

/** Result of a presentation promise (never rejects). */
export interface PresentResult {
  /** Ended early by skip(). */
  skipped: boolean;
  /** False when it was replaced / stopped / destroyed before its scripted part ended. */
  completed: boolean;
}

/** A side for the presentation moments. Missing players get generic ids (rigs still look varied). */
export interface PresentTeam {
  kit: Kit;
  /** The XI (≤ 11 used). */
  players?: ScenePlayer[];
  /** Default: players[0]. */
  captainId?: string;
  keeperId?: string;
}

export interface TossPresentation {
  callerTeam: PresentTeam;
  otherTeam: PresentTeam;
  call: "heads" | "tails";
  result: "heads" | "tails";
  /** What the toss winner chose (shown as a gesture), if already known. */
  winnerChoice?: "bat" | "bowl" | null;
}

export interface WalkoutPresentation {
  battingTeam: PresentTeam;
  bowlingTeam: PresentTeam;
  /** Ends in this pre-ball tableau (fielders at their spots, openers at the crease). */
  context?: MatchContext;
}

export interface InningsBreakPresentation {
  /** The side that just batted. */
  battingTeam: PresentTeam;
  bowlingTeam: PresentTeam;
  /** Tableau the players walk off from (last ball's context). */
  context?: MatchContext;
  /** Big-screen lines (real values only), e.g. "NBR 154/6 (20)" and "TARGET 155". */
  scoreText?: string;
  targetText?: string;
}

export interface MatchWinPresentation {
  /** Winner relative to the innings of `context` (the side batting on the last ball). */
  winner: "batting" | "bowling";
  context?: MatchContext;
  battingTeam?: PresentTeam;
  bowlingTeam?: PresentTeam;
  /** Big-screen line, e.g. "PKM WON BY 17 RUNS". */
  resultText?: string;
}

/** v5 end of an over (see CricketScene.overChange). */
export interface OverChangePresentation {
  /** Overs completed (the big screen reads "END OF OVER {over}"). The next over is bowled from end `over % 2` unless `context.end` is set. */
  over: number;
  /** The next over's bowler (player or player id; default: the context's bowler). */
  nextBowler?: ScenePlayer | string;
  /** Context of the next ball (default: the current context). */
  context?: MatchContext;
  /** Big-screen line (real values only), default "END OF OVER {over}". */
  summary?: string;
}

/** v5 options of the thirdUmpire / drsReview moments. */
export interface ReviewPresentationOptions {
  /** Context of the reviewed ball (default: the context of the last resolved ball, else the current one). */
  context?: MatchContext;
  /** Context after the ball: an OUT decision ends with the incoming batter's walk-in (NEW_BATTER overlay). */
  next?: MatchContext;
}

export interface TrophyPresentationOptions {
  kit: Kit;
  playerIds: string[];
  players?: ScenePlayer[];
  captainId?: string;
  teamName?: string;
}

export interface PreMatchOptions {
  context?: Partial<MatchContext>;
  teams?: Partial<SceneTeams>;
  conditions?: Partial<SceneConditions>;
}

export interface CricketSceneOptions extends SceneCallbacks {
  quality?: SceneQuality;
  reducedMotion?: boolean;
  /** Fewer flashes / particles (the site-wide "reduce effects" preference). */
  reducedEffects?: boolean;
  teams: SceneTeams;
  conditions?: Partial<SceneConditions>;
  /** League branding for boards / big screen (dataset league name). Only league + PlayNexus branding is shown. */
  leagueName?: string;
  leagueShort?: string;
  /** Device pixel ratio override (tests); default window.devicePixelRatio capped per quality. */
  pixelRatio?: number;
  /** HUD insets the cameras keep the action out of (default { top: 0.06, bottom: 0.14 }). */
  safeArea?: SafeArea;
  /** WebGL context lost (show the 2D fallback / a message) and restored. */
  onContextLost?: () => void;
  onContextRestored?: () => void;
}

/** Visual-only swing request (the engine still decides the result). */
export interface SwingInput { shot: Shot; direction: Direction }

/** Optional hints the UI may know that the event itself doesn't carry. */
export interface ResolveOptions {
  /** Context after the ball (new striker etc.) – lets a wicket sequence end with the incoming batter's walk-in. */
  next?: MatchContext;
  hatTrick?: boolean;
  /** Last wicket of the innings / winning moment – bigger celebration. */
  lastWicket?: boolean;
  /** An AI ball shown after a simulate (dev counters keep it apart from user deliveries). */
  ai?: boolean;
  /**
   * v5: the decision on this ball is still open to a DRS review (pending REVIEW – pass the provisional event): the
   * appeal and the on-field decision play, the sequence stops before the celebration / walk-off and no WICKET /
   * WALK_OFF / NEW_BATTER overlays are emitted. Follow it with drsReview() (review taken) or resolve the final event.
   */
  provisional?: boolean;
}

/** Everything needed to rebuild a sequence exactly (replays). */
export interface RecordedSequence {
  event: BallEvent;
  context: MatchContext;
  /** User swing relative to ball arrival (ms; negative = early). */
  swing?: { at: number; shot: Shot; direction: Direction } | null;
  next?: MatchContext;
  hints?: { hatTrick?: boolean; lastWicket?: boolean; provisional?: boolean };
}

export interface ReplayOptions {
  /** Playback speed (default 0.5 = half speed). */
  speed?: number;
  camera?: CameraMode;
}

export interface DeliveryTiming {
  /** performance.now() moment of the release frame. */
  releaseAt: number;
  /** performance.now() moment the ball reaches the bat line (swing timing reference). */
  arriveAt: number;
}

export interface FrameStats {
  frames: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
}

export type { Delivery };
