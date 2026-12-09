/**
 * Smart Game Discovery – a transparent, deterministic, rules-based recommender.
 *
 * PURE MODULE: no React, no fetch, no browser globals, relative imports only, so it can be
 * unit-tested with `node --test` (see discovery.test.ts). Every reason it returns is derived
 * from real metadata passed in by the caller – nothing here invents a statistic.
 *
 * Inputs:
 *  - catalogue metadata from GET /games/discovery (categories, difficulty, touch/keyboard,
 *    multiplayer, play counts, ratings, createdAt, real session medians when ≥ N samples)
 *  - client meta from the game registry (DOM "fluid" layout, has a Hard mode)
 *  - optional per-user signals (games played, favourites) from the existing /me endpoints
 *  - live open public room counts from GET /multiplayer/rooms
 */

export type Difficulty = "EASY" | "NORMAL" | "HARD";

export interface DiscoveryGame {
  id: string;
  slug: string;
  title: string;
  shortDescription: string;
  thumbnailUrl: string | null;
  accentColor: string;
  multiplayer: boolean;
  singlePlayer: boolean;
  difficulty: Difficulty;
  moduleKey: string;
  featured: boolean;
  playCount: number;
  rating: number | null;
  ratingCount: number;
  createdAt: string;
  category: { slug: string; name: string } | null;
  categories: { slug: string; name: string }[];
  supportsTouch: boolean;
  supportsKeyboard: boolean;
  pointerControls: boolean;
  minSessionSec: number;
  engine: string;
  sessionSamples: number;
  /** Median completed-session length in seconds; null unless the server had enough samples. */
  medianSessionSec: number | null;
  topScore: { score: number; username: string; displayName: string; lowerIsBetter: boolean } | null;
}

export interface DiscoveryData { generatedAt: string; minSessionSamples: number; games: DiscoveryGame[] }

/** Facts the scorer needs beyond the API payload (from the client game registry). */
export interface ClientFacts {
  /** DOM-based "fluid" layout instead of a continuously redrawn canvas. */
  lightweight: boolean;
  /** The game offers a difficulty picker (so a Hard mode exists). */
  hasHardMode: boolean;
}

export type ScoredInput = DiscoveryGame & ClientFacts;

export type Mood = "relaxing" | "challenge" | "competitive" | "quick" | "new" | "friends";
export type TimePref = "short" | "medium" | "long";
export type Skill = "beginner" | "experienced";
export type ControlPref = "keyboard" | "mouse" | "touch";
export type PlayMode = "solo" | "multi";
export type DeviceTier = "low" | "standard" | "high";

export interface Answers {
  mood?: Mood;
  time?: TimePref;
  skill?: Skill;
  controls?: ControlPref;
  mode?: PlayMode;
  /** Explicit override; when absent the detected tier is used. */
  device?: DeviceTier;
}

export interface UserSignals { played: ReadonlySet<string>; favorites: ReadonlySet<string> }

export interface ScoreContext {
  /** Epoch ms – injected so results are deterministic and testable. */
  now: number;
  /** slug -> number of open public rooms right now. */
  openRooms: Readonly<Record<string, number>>;
  user?: UserSignals | null;
  /** Detected device tier, used when answers.device is not set. */
  detectedDevice?: DeviceTier | null;
}

export interface Reason { text: string; weight: number }
export interface ScoredGame { game: ScoredInput; score: number; reasons: Reason[] }

// ---------------------------------------------------------------- category groups

const RELAXED = ["casual", "puzzle", "logic", "brain", "word", "educational", "classic"];
const FAST_ACTION = ["action", "shooting", "racing", "endless-runner", "fighting"];
const SKILL_TEST = ["action", "shooting", "strategy", "logic"];
const TURN_BASED = ["board", "strategy", "logic", "puzzle", "word", "card"];
const LONG_GENRES = ["board", "strategy", "card", "simulation"];
const MEDIUM_GENRES = ["puzzle", "logic", "word", "educational", "brain"];

const has = (g: Pick<DiscoveryGame, "categories">, slugs: string[]) => g.categories.some((c) => slugs.includes(c.slug));

/** Days a game counts as "recently added". */
export const NEW_WINDOW_DAYS = 14;
/** Thresholds (seconds) for measured median session lengths. */
export const SHORT_MAX_SEC = 5 * 60;
export const MEDIUM_MAX_SEC = 15 * 60;

// ---------------------------------------------------------------- session length

export type LengthBucket = "short" | "medium" | "long";
export interface SessionLength { bucket: LengthBucket; source: "measured" | "genre"; medianSec: number | null; samples: number }

/**
 * Real median when the server supplied one (≥ min samples), otherwise a clearly-labelled
 * estimate from the game's primary genre (board/strategy = long, puzzle/word/knowledge = medium,
 * everything else – arcade, sports, casual – short rounds).
 */
export function sessionLength(g: Pick<DiscoveryGame, "medianSessionSec" | "sessionSamples" | "categories"> & { category?: DiscoveryGame["category"] }): SessionLength {
  if (g.medianSessionSec !== null && g.medianSessionSec !== undefined) {
    const m = g.medianSessionSec;
    return { bucket: m <= SHORT_MAX_SEC ? "short" : m <= MEDIUM_MAX_SEC ? "medium" : "long", source: "measured", medianSec: m, samples: g.sessionSamples };
  }
  // The primary category decides (a cricket game tagged "strategy" still plays in short rounds).
  const primary = g.category?.slug;
  const bucket: LengthBucket = primary
    ? (LONG_GENRES.includes(primary) ? "long" : MEDIUM_GENRES.includes(primary) ? "medium" : "short")
    : has(g, LONG_GENRES) ? "long" : has(g, MEDIUM_GENRES) ? "medium" : "short";
  return { bucket, source: "genre", medianSec: null, samples: g.sessionSamples };
}

export function formatMinutes(sec: number) {
  if (sec < 60) return `${Math.max(1, Math.round(sec))} sec`;
  const m = Math.round(sec / 60);
  return `${m} min`;
}

function lengthReason(len: SessionLength): string {
  if (len.source === "measured" && len.medianSec !== null) return `Typical run ~${formatMinutes(len.medianSec)} (${len.samples} real plays)`;
  return len.bucket === "short" ? "Short rounds" : len.bucket === "medium" ? "Puzzle-length sessions" : "Settle-in strategy game";
}

// ---------------------------------------------------------------- helpers

export const isRecent = (g: Pick<DiscoveryGame, "createdAt">, now: number) => now - new Date(g.createdAt).getTime() <= NEW_WINDOW_DAYS * 86_400_000;

function popularityRank(games: DiscoveryGame[]): Map<string, number> {
  // 0..1 percentile by real play count; games with 0 plays get 0.
  const sorted = [...games].sort((a, b) => a.playCount - b.playCount);
  const n = sorted.length;
  return new Map(sorted.map((g, i) => [g.slug, g.playCount > 0 && n > 1 ? i / (n - 1) : 0]));
}

/** Hard constraints: games that cannot satisfy the answers at all. */
export function passesFilters(g: ScoredInput, a: Answers): boolean {
  if (a.mode === "solo" && !g.singlePlayer) return false;
  if ((a.mode === "multi" || a.mood === "friends") && !g.multiplayer) return false;
  if (a.controls === "keyboard" && !g.supportsKeyboard) return false;
  if (a.controls === "touch" && !g.supportsTouch) return false;
  if (a.controls === "mouse" && !g.pointerControls) return false;
  return true;
}

// ---------------------------------------------------------------- scorer

/**
 * Score one game. Weights are small integers so the ranking is easy to reason about;
 * each non-zero contribution carries the human-readable reason it came from.
 */
export function scoreGame(g: ScoredInput, a: Answers, ctx: ScoreContext, popularity: Map<string, number>): ScoredGame {
  const reasons: Reason[] = [];
  const add = (weight: number, text: string) => reasons.push({ text, weight });
  const len = sessionLength(g);
  const played = ctx.user?.played.has(g.slug) ?? false;
  const rooms = ctx.openRooms[g.slug] ?? 0;
  const device = a.device ?? ctx.detectedDevice ?? null;

  switch (a.mood) {
    case "relaxing":
      if (has(g, RELAXED)) add(3, "Laid-back genre");
      if (g.difficulty === "EASY") add(1, "Easy default difficulty");
      if (has(g, FAST_ACTION)) add(-2, "Fast-paced action");
      break;
    case "challenge":
      if (g.difficulty === "HARD") add(3, "Hard by default");
      else if (g.hasHardMode) add(1, "Has a Hard mode");
      if (has(g, SKILL_TEST)) add(2, "Tests your skill");
      if (g.topScore) add(1, "Leaderboard record to beat");
      break;
    case "competitive":
      if (g.multiplayer) add(3, "Live head-to-head online");
      if (g.topScore) add(2, "Leaderboard record to beat");
      break;
    case "quick":
      if (len.bucket === "short") add(3, lengthReason(len));
      else if (len.bucket === "long") add(-2, "Long sessions");
      break;
    case "new":
      if (ctx.user) {
        if (!played) add(3, "You haven't played it yet");
        else add(-3, "Already in your history");
      }
      if (isRecent(g, ctx.now)) add(2, "Added recently");
      break;
    case "friends":
      if (g.multiplayer) add(4, "Play online with friends");
      if (rooms > 0) add(3, `${rooms} open room${rooms === 1 ? "" : "s"} right now`);
      break;
  }

  if (a.time) {
    const order: LengthBucket[] = ["short", "medium", "long"];
    const d = Math.abs(order.indexOf(a.time) - order.indexOf(len.bucket));
    // Quick mood already credits short length; don't count the same reason twice.
    const dup = a.mood === "quick" && a.time === "short";
    if (d === 0 && !dup) add(3, lengthReason(len));
    else if (d === 1) add(1, len.bucket === "medium" ? "Medium-length sessions" : lengthReason(len));
    else if (d === 2) add(-2, a.time === "short" ? "Usually takes longer" : "Very short rounds");
  }

  if (a.skill === "beginner") {
    if (g.difficulty === "EASY") add(2, "Easy to pick up");
    else if (g.difficulty === "HARD") add(-2, "Hard by default");
  } else if (a.skill === "experienced") {
    if (g.difficulty === "HARD") add(2, "Hard by default");
    else if (g.hasHardMode) add(1, "Has a Hard mode");
    if (g.difficulty === "EASY" && !g.hasHardMode) add(-1, "Gentle difficulty");
  }

  if (a.controls === "touch" && g.supportsTouch) add(1, "Touch-friendly");
  if (a.controls === "keyboard" && g.supportsKeyboard) add(1, "Keyboard controls");
  if (a.controls === "mouse" && g.pointerControls) add(1, "Mouse-friendly");

  if (a.mode === "multi" && g.multiplayer && a.mood !== "friends" && a.mood !== "competitive") add(2, "Online multiplayer");
  if (a.mode === "solo" && g.singlePlayer && !g.multiplayer) add(0.5, "Built for solo play");
  // Online-only games need a second person; don't lead with them unless the user asked for people.
  if (!a.mode && !g.singlePlayer && a.mood !== "friends" && a.mood !== "competitive") add(-1.5, "Needs an online opponent");

  if (device === "low") {
    if (g.lightweight) add(3, "Light page-based UI");
    else if (has(g, TURN_BASED)) add(1, "Turn-based, no fast reflexes needed");
    if (has(g, FAST_ACTION)) add(-2, "Fast-moving graphics");
  }

  if (ctx.user?.favorites.has(g.slug) && a.mood !== "new") add(1, "In your favourites");
  if (a.mood !== "new" && a.mood !== "friends" && rooms > 0 && a.mode === "multi") add(1, `${rooms} open room${rooms === 1 ? "" : "s"} right now`);

  const pop = popularity.get(g.slug) ?? 0;
  if (pop >= 0.75) add(1, "Popular with players");
  else if (pop > 0) add(pop, ""); // silent tiebreaker
  if (g.rating !== null && g.ratingCount >= 3 && g.rating >= 4) add(1, `Rated ${g.rating.toFixed(1)} by ${g.ratingCount} players`);

  const score = Math.round(reasons.reduce((s, r) => s + r.weight, 0) * 100) / 100;
  return { game: g, score, reasons: reasons.filter((r) => r.text) };
}

/** Score, filter and rank the whole catalogue. Deterministic: ties break by play count, then slug. */
export function rankGames(games: ScoredInput[], a: Answers, ctx: ScoreContext): ScoredGame[] {
  const popularity = popularityRank(games);
  return games
    .filter((g) => passesFilters(g, a))
    .map((g) => scoreGame(g, a, ctx, popularity))
    .sort((x, y) => y.score - x.score || y.game.playCount - x.game.playCount || x.game.slug.localeCompare(y.game.slug));
}

/** One-line "why" from the strongest positive reasons (max 3), e.g. "Short rounds · Touch-friendly". */
export function whyLine(s: ScoredGame, max = 3): string {
  const seen = new Set<string>();
  return [...s.reasons]
    .filter((r) => r.weight > 0)
    .sort((x, y) => y.weight - x.weight)
    .filter((r) => !seen.has(r.text) && !!seen.add(r.text))
    .slice(0, max)
    .map((r) => r.text)
    .join(" · ");
}

export const hasAnswers = (a: Answers) => Object.values(a).some((v) => v !== undefined);

// ---------------------------------------------------------------- shelves

export interface Shelves {
  quick: ScoredInput[];
  tenMinute: ScoredInput[];
  long: ScoredInput[];
  beginner: ScoredInput[];
  challenging: ScoredInput[];
  light: ScoredInput[];
  openRooms: ScoredInput[];
}

const byPlays = (a: ScoredInput, b: ScoredInput) => b.playCount - a.playCount || a.slug.localeCompare(b.slug);

export function buildShelves(games: ScoredInput[], openRooms: Readonly<Record<string, number>>): Shelves {
  const bucket = (b: LengthBucket) => games.filter((g) => sessionLength(g).bucket === b).sort((x, y) => {
    // Measured lengths first – they are the most trustworthy.
    const mx = sessionLength(x).source === "measured" ? 1 : 0;
    const my = sessionLength(y).source === "measured" ? 1 : 0;
    return my - mx || byPlays(x, y);
  });
  return {
    quick: bucket("short"),
    tenMinute: bucket("medium"),
    long: bucket("long"),
    beginner: games.filter((g) => g.difficulty === "EASY").sort(byPlays),
    challenging: games.filter((g) => g.difficulty === "HARD" || (g.hasHardMode && has(g, SKILL_TEST))).sort((x, y) => Number(y.difficulty === "HARD") - Number(x.difficulty === "HARD") || byPlays(x, y)),
    light: games.filter((g) => g.lightweight).sort(byPlays),
    openRooms: games.filter((g) => g.multiplayer && (openRooms[g.slug] ?? 0) > 0).sort((x, y) => (openRooms[y.slug] ?? 0) - (openRooms[x.slug] ?? 0) || byPlays(x, y)),
  };
}

// ---------------------------------------------------------------- device detection

export interface DeviceSignals {
  /** navigator.hardwareConcurrency (logical cores) – may be undefined or clamped by privacy settings. */
  cores?: number | null;
  /** navigator.deviceMemory in GB – Chromium only, rounded and capped at 8. */
  memoryGb?: number | null;
  /** matchMedia("(pointer: coarse)") */
  coarsePointer?: boolean | null;
  /** navigator.connection.saveData */
  saveData?: boolean | null;
}

export interface DeviceGuess { tier: DeviceTier; confident: boolean; touchPrimary: boolean; notes: string[] }

/**
 * Best-effort guess from coarse browser hints. Browsers deliberately blur these values, so the
 * result is a hint for sorting only – the UI shows the raw signals and lets the user override.
 */
export function detectDevice(s: DeviceSignals): DeviceGuess {
  const notes: string[] = [];
  const cores = typeof s.cores === "number" && s.cores > 0 ? s.cores : null;
  const mem = typeof s.memoryGb === "number" && s.memoryGb > 0 ? s.memoryGb : null;
  if (cores) notes.push(`${cores} CPU thread${cores === 1 ? "" : "s"} reported`);
  if (mem) notes.push(`about ${mem >= 8 ? "8+" : mem} GB memory reported`);
  if (s.coarsePointer) notes.push("touch is the main input");
  if (s.saveData) notes.push("Data Saver is on");

  let tier: DeviceTier = "standard";
  if (s.saveData || (mem !== null && mem <= 2) || (cores !== null && cores <= 2)) tier = "low";
  else if (cores !== null && cores >= 8 && (mem === null || mem >= 8)) tier = "high";

  const confident = cores !== null && mem !== null;
  if (!cores && !mem && !s.saveData) notes.push("your browser doesn't share hardware details");
  return { tier, confident, touchPrimary: !!s.coarsePointer, notes };
}

// ---------------------------------------------------------------- persistence helpers

const MOODS: Mood[] = ["relaxing", "challenge", "competitive", "quick", "new", "friends"];
const TIMES: TimePref[] = ["short", "medium", "long"];
const SKILLS: Skill[] = ["beginner", "experienced"];
const CONTROLS: ControlPref[] = ["keyboard", "mouse", "touch"];
const MODES: PlayMode[] = ["solo", "multi"];
const DEVICES: DeviceTier[] = ["low", "standard", "high"];

/** Validate untrusted JSON (e.g. from localStorage) into Answers, dropping unknown values. */
export function parseAnswers(raw: unknown): Answers {
  if (!raw || typeof raw !== "object") return {};
  const r = raw as Record<string, unknown>;
  const pick = <T extends string>(v: unknown, allowed: T[]) => (typeof v === "string" && (allowed as string[]).includes(v) ? (v as T) : undefined);
  const out: Answers = {
    mood: pick(r.mood, MOODS), time: pick(r.time, TIMES), skill: pick(r.skill, SKILLS),
    controls: pick(r.controls, CONTROLS), mode: pick(r.mode, MODES), device: pick(r.device, DEVICES),
  };
  for (const k of Object.keys(out) as (keyof Answers)[]) if (out[k] === undefined) delete out[k];
  return out;
}
