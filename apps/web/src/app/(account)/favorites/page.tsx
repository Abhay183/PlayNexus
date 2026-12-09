"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { GameCard } from "@/lib/types";
import { GameGrid } from "@/components/games/game-rail";
import { GameCardSkeleton } from "@/components/games/game-card";
import { EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";

export default function FavoritesPage() {
  // Shares the ["favorites"] cache with the heart buttons, so toggling updates this list.
  const { data, isLoading } = useQuery({ queryKey: ["favorites"], queryFn: () => api<GameCard[]>("/me/favorites") });
  return (
    <div>
      <h1 className="mb-6 font-display text-3xl font-bold">Favorites</h1>
      {isLoading ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <GameCardSkeleton key={i} />)}</div>
      ) : data?.length ? (
        <GameGrid games={data} />
      ) : (
        <EmptyState mascot="wave" tone="coral" title="No favorites yet" description="Tap the heart on any game to keep it here." action={<LinkButton href="/games">Explore games</LinkButton>} />
      )}
    </div>
  );
}
