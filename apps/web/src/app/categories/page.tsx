import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Category, GameCard } from "@/lib/types";
import { PageHeading } from "@/components/games/game-browser";
import { CategoryIcon } from "@/components/games/category-icon";
import { EmptyState } from "@/components/ui/primitives";

export const revalidate = 120; // ISR – public catalogue only
export const metadata: Metadata = { title: "Game Categories", description: "Browse free online games by category: racing, action, puzzle, sports, multiplayer and more.", alternates: { canonical: "/categories" } };

export default async function CategoriesPage() {
  const [cats, list] = await Promise.all([
    publicGet<Category[]>("/categories", REVALIDATE.categories, [TAGS.categories]),
    publicGet<{ items: GameCard[] }>("/games?pageSize=48&sort=popular", REVALIDATE.catalogue, [TAGS.games]),
  ]);
  // Real artwork per category, taken from the games that are actually in it.
  const art = new Map<string, GameCard[]>();
  for (const g of list?.items ?? []) for (const c of g.categories) art.set(c.slug, [...(art.get(c.slug) ?? []), g]);
  const withGames = cats?.filter((c) => c.gameCount > 0) ?? [];
  const comingSoon = cats?.filter((c) => c.gameCount === 0) ?? [];
  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6">
      <PageHeading eyebrow="Browse" title="Categories" subtitle="Find your next favourite game by genre." />
      {!cats ? (
        <EmptyState mascot="oops" title="Couldn't load categories" description="Please try again shortly." />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {withGames.map((c) => {
              const games = art.get(c.slug) ?? [];
              const accent = games[0]?.accentColor ?? "#805CFF";
              return (
                <Link key={c.slug} href={`/categories/${c.slug}`} className="group relative isolate flex min-h-40 flex-col overflow-hidden rounded-2xl border border-white/[0.08] p-4 transition-all duration-300 hover:-translate-y-1 hover:border-white/20"
                  style={{ background: `linear-gradient(140deg, ${accent}22, transparent 65%), #12182a` }}>
                  <div className="absolute -right-8 -top-8 -z-10 h-32 w-32 rounded-full opacity-30 blur-3xl transition-opacity group-hover:opacity-60" style={{ background: accent }} aria-hidden />
                  <div className="flex items-start justify-between gap-2">
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-white/[0.06] text-violet-soft ring-1 ring-white/10 transition-colors group-hover:text-cyan"><CategoryIcon name={c.icon} /></span>
                    <ArrowRight size={16} className="mt-1 -translate-x-1 text-muted opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" aria-hidden />
                  </div>
                  <p className="mt-3 font-display font-semibold">{c.name}</p>
                  <p className="text-xs text-muted">{c.gameCount} {c.gameCount === 1 ? "game" : "games"}</p>
                  {games.length > 0 && (
                    <div className="mt-auto flex -space-x-2 pt-3" aria-hidden>
                      {games.slice(0, 4).map((g) => g.thumbnailUrl && (
                        <Image key={g.slug} src={g.thumbnailUrl} alt="" width={56} height={36} unoptimized className="h-8 w-12 rounded-md object-cover ring-2 ring-[#12182a] transition-transform group-hover:-translate-y-0.5 sm:h-9 sm:w-14 max-sm:[&:nth-child(4)]:hidden" />
                      ))}
                    </div>
                  )}
                </Link>
              );
            })}
          </div>
          {comingSoon.length > 0 && (
            <>
              <h2 className="mb-3 mt-10 font-display text-lg font-semibold text-muted">Coming soon</h2>
              <div className="flex flex-wrap gap-2">
                {comingSoon.map((c) => <span key={c.slug} className="rounded-lg border border-dashed border-line px-3 py-1.5 text-sm text-muted">{c.name}</span>)}
              </div>
            </>
          )}
        </>
      )}
    </div>
  );
}
