export type Difficulty = "EASY" | "NORMAL" | "HARD";
export type Role = "USER" | "SUPPORT" | "MODERATOR" | "ADMIN" | "SUPER_ADMIN";

export interface CategoryRef { slug: string; name: string }
export interface Category extends CategoryRef { description: string; icon: string; gameCount: number }

export interface GameCard {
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
  category: CategoryRef | null;
  categories: CategoryRef[];
  recentPlays?: number;
}

export interface GameDetail extends GameCard {
  description: string;
  instructions: string;
  controls: { action: string; keys: string }[];
  supportsTouch: boolean;
  supportsKeyboard: boolean;
  engine: string;
  stats: { plays: number; uniquePlayers: number; favorites: number; topScore: { score: number; username: string } | null };
  viewer: { favorite: boolean; personalBest: number | null } | null;
}

export interface Paginated<T> { items: T[]; page: number; pageSize: number; total: number; totalPages: number }

export interface HomeData {
  featured: GameCard[];
  trending: GameCard[];
  mostPlayed: GameCard[];
  recentlyAdded: GameCard[];
  topRated: GameCard[];
  multiplayer: GameCard[];
  racing: GameCard[];
  action: GameCard[];
  sports: GameCard[];
  puzzle: GameCard[];
  totalGames: number;
}

export interface Me {
  id: string;
  email: string;
  username: string;
  role: Role;
  emailVerifiedAt: string | null;
  /** True when online play needs a confirmed email (server setting). */
  verificationRequired?: boolean;
  createdAt: string;
  /** False for accounts created with Google that never set a password. */
  hasPassword?: boolean;
  googleLinked?: boolean;
  profile: {
    displayName: string; avatarUrl: string | null; bio: string | null; country: string | null;
    isPrivate: boolean; showOnlineStatus: boolean; allowMessagesFrom: string; notificationPrefs: Record<string, boolean>;
  } | null;
  stats: { xp: number; level: number; currentStreak: number } | null;
}

export interface LevelProgress { level: number; xp: number; levelFloorXp: number; nextLevelXp: number; progress: number }

export interface LeaderboardEntry {
  rank: number; userId: string; username: string; displayName: string; avatarUrl: string | null;
  value: number; xp: number; level: number; wins: number; achievements: number;
}
export interface Leaderboard extends Paginated<LeaderboardEntry> { period: string; metric: "xp" | "score"; game?: { slug: string; title: string } }

export interface Achievement {
  id: string; code: string; name: string; description: string; icon: string; xpReward: number; unlockedAt: string | null; holders: number;
}

export type ChallengeTier = "EASY" | "MEDIUM" | "HARD";

export interface Challenge {
  id: string; date: string; targetScore: number; xpReward: number; completed: boolean;
  /** Older API builds don't send these; treat a missing tier as MEDIUM. */
  tier?: ChallengeTier; resetsAt?: string;
  game: { slug: string; title: string; thumbnailUrl: string | null; accentColor: string; moduleKey?: string };
}

export interface ChallengeSummary {
  streak: number;
  bestStreak: number;
  streakAtRisk: boolean;
  today: { completed: number; total: number; sweepBonus: number; sweepClaimed: boolean };
  totalCompleted: number;
  xpEarned: number;
  history: { date: string; total: number; completed: number }[];
  resetsAt: string;
}

export interface FinishResult {
  accepted: boolean;
  reason?: string;
  saved?: boolean;
  score?: number;
  personalBest?: number;
  isNewBest?: boolean;
  xpGained?: number;
  xpCapped?: boolean;
  levelUp?: number | null;
  newAchievements?: { code: string; name: string; description: string; icon: string; xpReward: number }[];
  challengeCompleted?: { challengeId: string; xpReward: number; tier?: ChallengeTier; streak?: number; remaining?: number; sweepBonus?: number | null } | null;
}

export interface Notification {
  id: string; type: string; title: string; body: string | null; link: string | null; readAt: string | null; createdAt: string;
}
