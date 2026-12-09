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
