"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

export type Permission =
  | "admin.dashboard" | "games.manage" | "users.view" | "users.moderate" | "users.roles"
  | "reports.review" | "tournaments.manage" | "content.manage" | "audit.view" | "league.manage" | "history.manage";
export type StaffRole = "USER" | "SUPPORT" | "MODERATOR" | "ADMIN" | "SUPER_ADMIN";
export const ROLE_RANK: Record<StaffRole, number> = { USER: 0, SUPPORT: 1, MODERATOR: 2, ADMIN: 3, SUPER_ADMIN: 4 };
export const ROLE_LABEL: Record<StaffRole, string> = { USER: "Player", SUPPORT: "Support", MODERATOR: "Moderator", ADMIN: "Admin", SUPER_ADMIN: "Super admin" };

/** UI-only hint of what the signed-in staff member may do. The API enforces every permission itself. */
export function useAdminMe(enabled = true) {
  return useQuery({
    queryKey: ["admin-me"],
    queryFn: () => api<{ role: StaffRole; permissions: Permission[] }>("/admin/me"),
    enabled,
    staleTime: 60_000,
  });
}

export interface Paged<T> { items: T[]; total: number; page: number; pageSize: number; totalPages: number }

export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
