"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { api } from "./api";
import { disconnectSocket } from "./socket";
import type { Challenge, ChallengeSummary, Me } from "./types";

/** Last answer of /auth/me on this device ("1" signed in, "0" not): lets the header render before the API replies. */
export const SIGNED_IN_HINT = "pn.signedIn";
export function signedInHint(): boolean | null {
  try { const v = localStorage.getItem(SIGNED_IN_HINT); return v === "1" ? true : v === "0" ? false : null; } catch { return null; }
}

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      const me = await api<Me | null>("/auth/me");
      try { localStorage.setItem(SIGNED_IN_HINT, me ? "1" : "0"); } catch { /* not remembered */ }
      return me;
    },
    staleTime: 60_000,
  });
}

export function useLogout() {
  const qc = useQueryClient();
  const router = useRouter();
  return useMutation({
    mutationFn: () => api("/auth/logout", { method: "POST" }),
    onSuccess: () => {
      disconnectSocket();
      qc.clear();
      router.replace("/");
      router.refresh();
    },
  });
}

export function useFavorite(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => api<{ favorite: boolean }>(`/games/${slug}/favorite`, { method: on ? "POST" : "DELETE" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["favorites"] });
      void qc.invalidateQueries({ queryKey: ["game", slug] });
    },
  });
}

export function useFavoriteSlugs(enabled: boolean) {
  return useQuery({
    queryKey: ["favorites"],
    queryFn: () => api<{ slug: string }[]>("/me/favorites"),
    enabled,
    select: (rows) => new Set(rows.map((r) => r.slug)),
    staleTime: 60_000,
  });
}

/** The signed-in viewer's own data for a game (personal best, favourite). Fetched client-side so the game page itself can be cached for everyone. */
/** Today's challenges with this player's completion state (anonymous visitors get them all as not done). */
export function useTodaysChallenges() {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["challenges", "today", me?.id ?? null],
    queryFn: () => api<Challenge[]>("/challenges/today"),
    staleTime: 60_000,
  });
}

/** Signed-in player's challenge streak, today's progress and the last 14 days. */
export function useChallengeSummary() {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["challenges", "summary", me?.id ?? null],
    queryFn: () => api<ChallengeSummary>("/me/challenges"),
    enabled: !!me,
    staleTime: 30_000,
  });
}

export function useGameViewer(slug: string) {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["game", slug, "viewer", me?.id ?? null],
    queryFn: () => api<{ favorite: boolean; personalBest: number | null } | null>(`/games/${slug}/viewer`),
    enabled: !!me,
    staleTime: 30_000,
  });
}
