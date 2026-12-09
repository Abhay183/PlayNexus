"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { api } from "./api";
import { disconnectSocket } from "./socket";
import type { Me } from "./types";

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: () => api<Me | null>("/auth/me"),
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
export function useGameViewer(slug: string) {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["game", slug, "viewer", me?.id ?? null],
    queryFn: () => api<{ viewer: { favorite: boolean; personalBest: number | null } | null }>(`/games/${slug}`),
    enabled: !!me,
    select: (g) => g.viewer,
    staleTime: 30_000,
  });
}
