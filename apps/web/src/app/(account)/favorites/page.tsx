"use client";
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { GameCard } from "@/lib/types";
import { GameGrid } from "@/components/games/game-rail";
import { GameCardSkeleton } from "@/components/ui/game-card";
import { Alert, EmptyState } from "@/components/ui/primitives";
import { LinkButton } from "@/components/ui/button";
import { errorMessage } from "@/components/auth-forms";

export default function FavoritesPage() {
  // Shares the ["favorites"] cache with the heart buttons, so toggling updates this list.
  const { data, isLoading, error } = useQuery({ queryKey: ["favorites"], queryFn: () => api<GameCard[]>("/me/favorites") });
  return (
    <div>
      <header className="mb-8">
        <h1 className="flex items-baseline gap-3 font-display text-[2.25rem] font-semibold leading-none">
          Favourites {!!data?.length && <span className="font-sans text-sm font-medium tabular-nums text-subtle">{data.length}</span>}
        </h1>
        <p className="mt-2 text-sm text-muted">Games you&apos;ve hearted. Tap the heart again to take one off the list.</p>
      </header>
      {error ? <Alert>{errorMessage(error)}</Alert> : isLoading ? (
        <div className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-4 md:grid-cols-3 lg:grid-cols-4" role="status" aria-busy="true"><span className="sr-only">Loading…</span>{Array.from({ length: 4 }, (_, i) => <GameCardSkeleton key={i} />)}</div>
      ) : data?.length ? (
        <GameGrid games={data} />
      ) : (
        <EmptyState mascot="wave" title="Nothing here yet" description="Tap the heart on any game and it'll be kept here." action={<LinkButton href="/games" variant="secondary">Browse games</LinkButton>} />
      )}
    </div>
  );
}
