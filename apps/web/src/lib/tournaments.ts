/** Types and small helpers for the tournaments API (apps/api/src/tournaments). */

export type TournamentFormat = "SINGLE_ELIMINATION" | "DOUBLE_ELIMINATION" | "ROUND_ROBIN";
export type TournamentStatus = "DRAFT" | "REGISTRATION" | "IN_PROGRESS" | "COMPLETED" | "CANCELLED";
export type TournamentMatchStatus = "PENDING" | "READY" | "COMPLETED" | "BYE";

export interface TUser { id: string; username: string; displayName: string; avatarUrl: string | null }
export interface TGame { slug: string; title: string; thumbnailUrl: string | null; accentColor: string }

export interface TournamentListItem {
  id: string; slug: string; title: string; format: TournamentFormat; status: TournamentStatus;
  maxParticipants: number; participantCount: number; startsAt: string; registrationClosesAt: string | null; endedAt: string | null;
  registrationOpen: boolean; game: TGame; winner: TUser | null;
}

export interface TournamentMatch {
  id: string; bracket: string; round: number; position: number; status: TournamentMatchStatus; label: string;
  playerA: TUser | null; playerB: TUser | null; winnerId: string | null; completedAt: string | null; roomOpen: boolean;
}

export interface StandingRow { user: TUser | null; played: number; wins: number; draws: number; losses: number; points: number; rank: number }

export interface TournamentDetail {
  id: string; slug: string; title: string; description: string; rules: string; format: TournamentFormat; status: TournamentStatus;
  maxParticipants: number; registrationClosesAt: string | null; startsAt: string; endedAt: string | null;
  game: TGame & { turnTimeMs: number | null };
  participantCount: number; registrationOpen: boolean; winner: TUser | null; rounds: number;
  participants: { user: TUser; seed: number | null; eliminated: boolean; finalRank: number | null; points: number }[];
  matches: TournamentMatch[];
  standings: StandingRow[] | null;
  viewer: { registered: boolean; readyMatchIds: string[] } | null;
}

export interface AdminTournament {
  id: string; slug: string; title: string; description: string; rules: string; format: TournamentFormat; status: TournamentStatus;
  maxParticipants: number; registrationClosesAt: string | null; startsAt: string; endedAt: string | null; createdAt: string;
  participantCount: number; matchCount: number; game: { slug: string; title: string }; winner: TUser | null;
}

export const FORMAT_LABEL: Record<TournamentFormat, string> = {
  SINGLE_ELIMINATION: "Single elimination",
  DOUBLE_ELIMINATION: "Double elimination",
  ROUND_ROBIN: "Round robin",
};

export const STATUS_LABEL: Record<TournamentStatus, string> = {
  DRAFT: "Draft", REGISTRATION: "Registration open", IN_PROGRESS: "Live", COMPLETED: "Completed", CANCELLED: "Cancelled",
};

export const STATUS_TONE = { DRAFT: "default", REGISTRATION: "cyan", IN_PROGRESS: "success", COMPLETED: "violet", CANCELLED: "danger" } as const;

/** Formats an admin may pick. Double elimination is not implemented server-side, so it's not offered. */
export const SELECTABLE_FORMATS: TournamentFormat[] = ["SINGLE_ELIMINATION", "ROUND_ROBIN"];
