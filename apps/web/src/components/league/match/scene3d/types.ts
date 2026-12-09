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
}

export type CameraMode =
  | "broadcast" | "bowler" | "batter" | "ball" | "boundary" | "wicket" | "celebration" | "pavilion" | "overview"
  /** Side-on (square of the wicket) and the aerial "spider" camera – manual picks; the director never cuts to them. */
  | "side" | "spider";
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
}

/** Everything needed to rebuild a sequence exactly (replays). */
export interface RecordedSequence {
  event: BallEvent;
  context: MatchContext;
  /** User swing relative to ball arrival (ms; negative = early). */
  swing?: { at: number; shot: Shot; direction: Direction } | null;
  next?: MatchContext;
  hints?: { hatTrick?: boolean; lastWicket?: boolean };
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
