/**
 * Nexus Worlds – themed collections over the real catalogue.
 *
 * A world is just a typed rule (category slugs and/or "multiplayer games") plus a visual identity.
 * Membership and counts are always computed from live API data; a world with fewer than
 * MIN_WORLD_GAMES real games is hidden rather than padded.
 *
 * To add a world: append to WORLDS, pick a `motif` that WorldArt knows (components/worlds/world-art.tsx).
 */

export type WorldMotif = "velocity" | "combat" | "sports" | "mind" | "tactics" | "arcade" | "social";

export interface WorldDef {
  slug: string;
  name: string;
  tagline: string;
  description: string;
  /** Game belongs to the world if it has ANY of these category slugs… */
  categories: string[];
  /** …or (when true) if it supports online multiplayer. */
  includeMultiplayer?: boolean;
  /** Artwork motif drawn by WorldArt. */
  motif: WorldMotif;
  /** Palette: two gradient stops, a readable accent for text on dark, and a deep base. */
  colors: { from: string; to: string; accent: string; base: string };
}

export const MIN_WORLD_GAMES = 2;

export const WORLDS: WorldDef[] = [
  {
    slug: "mindscape",
    name: "Mindscape",
    tagline: "Where sharp minds come to play",
    description: "Logic grids, word puzzles, quizzes and pattern games – calm, clever and rewarding.",
    categories: ["puzzle", "logic", "brain", "word", "educational"],
    motif: "mind",
    colors: { from: "#805CFF", to: "#00D4FF", accent: "#B9A6FF", base: "#120F2E" },
  },
  {
    slug: "sportsverse",
    name: "Sportsverse",
    tagline: "Every pitch, court and green",
    description: "Cricket, football, basketball, golf and table tennis – quick matches with real physics.",
    categories: ["sports", "cricket", "football", "basketball"],
    motif: "sports",
    colors: { from: "#22C98A", to: "#0FA3B1", accent: "#6FF0BE", base: "#06231F" },
  },
  {
    slug: "arcade-galaxy",
    name: "Arcade Galaxy",
    tagline: "One more go. Always one more go.",
    description: "Neon classics and pick-up-and-play hits for a few spare minutes or a high-score chase.",
    categories: ["arcade", "casual", "hypercasual"],
    motif: "arcade",
    colors: { from: "#FF4DD2", to: "#00D4FF", accent: "#FF8BE3", base: "#1C0A2B" },
  },
  {
    slug: "social-arena",
    name: "Social Arena",
    tagline: "Real opponents, live",
    description: "Games you can play online against real people – quick match, public rooms or a private code for a friend.",
    categories: [],
    includeMultiplayer: true,
    motif: "social",
    colors: { from: "#00D4FF", to: "#3D7BFF", accent: "#7FE8FF", base: "#061A2E" },
  },
  {
    slug: "strategy-citadel",
    name: "Strategy Citadel",
    tagline: "Think three moves ahead",
    description: "Board classics and tactical duels where planning beats reflexes.",
    categories: ["strategy", "board", "card"],
    motif: "tactics",
    colors: { from: "#FFB547", to: "#805CFF", accent: "#FFD08A", base: "#1F1408" },
  },
  {
    slug: "combat-zone",
    name: "Combat Zone",
    tagline: "Fast reflexes only",
    description: "Shooters, dodgers and action runs that keep your thumbs busy.",
    categories: ["action", "shooting", "fighting"],
    motif: "combat",
    colors: { from: "#FF4D6D", to: "#FF7A1A", accent: "#FF97A9", base: "#26070F" },
  },
  {
    slug: "velocity",
    name: "Velocity World",
    tagline: "Full throttle, no brakes",
    description: "Racing and endless runs – pure speed, split-second lane changes and distance records.",
    categories: ["racing", "endless-runner", "racing-simulation", "flight-simulation"],
    motif: "velocity",
    colors: { from: "#FF7A1A", to: "#FFB547", accent: "#FFB27A", base: "#241004" },
  },
];

export interface WorldGameLike {
  slug: string;
  title: string;
  multiplayer: boolean;
  playCount: number;
  category: { slug: string } | null;
  categories: { slug: string }[];
}

export function inWorld(w: WorldDef, g: WorldGameLike) {
  return (w.includeMultiplayer && g.multiplayer) || g.categories.some((c) => w.categories.includes(c.slug));
}

/**
 * World members, sorted: games whose PRIMARY category is in the world first (they define it),
 * then by real play count, then title.
 */
export function worldGames<T extends WorldGameLike>(w: WorldDef, games: T[]): T[] {
  const core = (g: T) => (w.includeMultiplayer ? Number(g.multiplayer) : Number(!!g.category && w.categories.includes(g.category.slug)));
  return games.filter((g) => inWorld(w, g)).sort((a, b) => core(b) - core(a) || b.playCount - a.playCount || a.title.localeCompare(b.title));
}

/** Worlds with at least MIN_WORLD_GAMES real games, each with its sorted members. */
export function activeWorlds<T extends WorldGameLike>(games: T[]): { world: WorldDef; games: T[] }[] {
  return WORLDS.map((world) => ({ world, games: worldGames(world, games) })).filter((w) => w.games.length >= MIN_WORLD_GAMES);
}

export const getWorld = (slug: string) => WORLDS.find((w) => w.slug === slug) ?? null;
