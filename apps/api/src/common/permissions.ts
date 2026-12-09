import { Role } from "@prisma/client";

/**
 * Code-defined role → permission matrix. Enforced server-side by RolesGuard.
 * Kept in code (not DB tables) because the role set is fixed and this is easier
 * to review and test; move to tables if dynamic roles are ever required.
 */
export type Permission =
  | "admin.dashboard"
  | "games.manage"
  | "users.view"
  | "users.moderate"
  | "users.roles"
  | "reports.review"
  | "tournaments.manage"
  | "content.manage"
  /** Versioned league datasets (team / player / award names). Admin-only: publishing names has licensing implications. */
  | "league.manage"
  /** Historical (Cricsheet) data imports: triggers a download from cricsheet.org and rewrites Hist* tables. */
  | "history.manage"
  | "audit.view";

const MATRIX: Record<Role, Permission[]> = {
  USER: [],
  SUPPORT: ["admin.dashboard", "users.view", "reports.review"],
  MODERATOR: ["admin.dashboard", "users.view", "users.moderate", "reports.review", "content.manage"],
  ADMIN: [
    "admin.dashboard", "games.manage", "users.view", "users.moderate", "reports.review",
    "tournaments.manage", "content.manage", "league.manage", "history.manage", "audit.view",
  ],
  SUPER_ADMIN: [
    "admin.dashboard", "games.manage", "users.view", "users.moderate", "users.roles", "reports.review",
    "tournaments.manage", "content.manage", "league.manage", "history.manage", "audit.view",
  ],
};

export const can = (role: Role, p: Permission) => MATRIX[role].includes(p);
export const permissionsFor = (role: Role) => MATRIX[role];

/** Rank used to stop staff modifying accounts at or above their own level. */
export const ROLE_RANK: Record<Role, number> = { USER: 0, SUPPORT: 1, MODERATOR: 2, ADMIN: 3, SUPER_ADMIN: 4 };
