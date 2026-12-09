/**
 * PlayNexus game integration contract.
 *
 * Every game is a module exporting `create(ctx)` that mounts into `ctx.container`
 * and returns a `GameInstance`. The platform launcher owns all chrome (loading,
 * instructions, pause overlay, sound toggle, fullscreen, game-over screen, score
 * submission); games only implement gameplay and report results via the context.
 */
export type Difficulty = "EASY" | "NORMAL" | "HARD";

export interface SoundApi {
  readonly muted: boolean;
  /** Play a named preset effect. Synthesised with WebAudio – no audio assets. */
  play(effect: SoundEffect): void;
  /** Low-level tone for custom effects. */
  tone(freq: number, durationMs: number, opts?: { type?: OscillatorType; volume?: number; slideTo?: number }): void;
}

export type SoundEffect =
  // core
  | "click" | "select" | "move" | "tick" | "score" | "hit" | "explode" | "jump" | "powerup" | "lose" | "win" | "error"
  // physical
  | "place" | "flip" | "pop" | "bounce" | "land" | "thud" | "swipe" | "whoosh"
  // arcade
  | "laser" | "coin" | "combo" | "levelup"
  // launcher / UI
  | "countdown" | "go" | "achievement";

export interface GameResult {
  score: number;
  /** For games with a win condition (puzzles, versus AI). */
  won?: boolean;
  /**
   * Replay log for games the server verifies by re-playing the round from the session seed
   * (see apps/api/src/sessions/replays). Sent to the API as-is; the client's score must match it.
   */
  proof?: unknown;
  /** Optional score breakdown lines shown on the launcher's game-over screen. */
  breakdown?: { label: string; value: string }[];
}

export interface GameContext {
  /** Element the game renders into. The launcher sizes it; games must fill it. */
  container: HTMLElement;
  difficulty: Difficulty;
  sound: SoundApi;
  /** Live score for the launcher HUD. Call whenever the score changes. */
  reportScore(score: number): void;
  /** Call exactly once when a run ends. The game must stop updating afterwards. */
  gameOver(result: GameResult): void;
  /**
   * Player's rendering quality preference (from /preferences), fixed for the lifetime of the instance.
   * canvasGame() already caps the canvas pixel ratio by it; games may also use it to spawn fewer
   * particles or skip expensive effects. Undefined means "high" (older callers).
   */
  quality?: GameQuality;
  /** True when the player (or their OS) asked for reduced motion: prefer fewer shakes, flashes and particles. */
  reducedMotion?: boolean;
  /**
   * Server-issued seed of the current run's session (resolves to null when there is no session,
   * e.g. offline). Deterministic, replay-verified games deal from it. Call it from start()/restart().
   */
  sessionSeed?: () => Promise<string | null>;
}

export type GameQuality = "high" | "balanced" | "performance";

export interface GameInstance {
  start(): void;
  pause(): void;
  resume(): void;
  /** Reset to a fresh run and start it. */
  restart(): void;
  /** Remove listeners, cancel frames, empty the container. */
  destroy(): void;
}

export interface GameModule {
  create(ctx: GameContext): GameInstance;
}

/** Client-side metadata the launcher needs beyond what the API stores. */
export interface GameClientMeta {
  /** On-screen controls the launcher renders on touch devices. */
  touchControls: "none" | "dpad" | "dpad+action" | "leftright" | "leftright+action";
  hasDifficulty: boolean;
  /** Aspect ratio (w/h) used to size the stage. */
  aspect: number;
  /**
   * The game lays itself out responsively (e.g. DOM quizzes) and works in any stage shape:
   * the launcher fills the available height, and skips the landscape prompt and orientation lock.
   */
  fluid?: boolean;
}
