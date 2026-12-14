import type { Metadata } from "next";
import Link from "next/link";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Category, GameCard } from "@/lib/types";
import { PageHeading } from "@/components/games/game-browser";
import { CatalogueTabs } from "@/components/games/catalogue-tabs";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";

export const revalidate = 120; // ISR – public catalogue only
export const metadata: Metadata = { title: "Game Categories", description: "Browse free online games by category: racing, action, puzzle, sports, multiplayer and more.", alternates: { canonical: "/categories" } };

export default async function CategoriesPage() {
  const [cats, list] = await Promise.all([
    publicGet<Category[]>("/categories", REVALIDATE.categories, [TAGS.categories]),
    publicGet<{ items: GameCard[] }>("/games?pageSize=48&sort=popular", REVALIDATE.catalogue, [TAGS.games]),
  ]);
  // Real artwork and titles per category, taken from the games that are actually in it (most played first).
  const inCat = new Map<string, GameCard[]>();
  for (const g of list?.items ?? []) for (const c of g.categories) inCat.set(c.slug, [...(inCat.get(c.slug) ?? []), g]);
  const withGames = (cats ?? []).filter((c) => c.gameCount > 0).sort((a, b) => b.gameCount - a.gameCount || a.name.localeCompare(b.name));
  const comingSoon = (cats ?? []).filter((c) => c.gameCount === 0);

  return (
    <div className="mx-auto max-w-7xl px-4 pb-12 sm:px-6 lg:px-8">
      <PageHeading title="Categories" subtitle="Games sorted by what you do in them. Most games sit in two or three." />
      <CatalogueTabs current="categories" />
      {!cats ? (
        <EmptyState mascot="oops" title="We can't load the categories" description="The game server isn't answering. Give it a minute and reload." action={<LinkButton href="/categories" variant="secondary">Reload</LinkButton>} />
      ) : (
        <>
          <ul className="grid gap-x-10 border-t border-line md:grid-cols-2">
            {withGames.map((c) => {
              const games = inCat.get(c.slug) ?? [];
              const art = games.filter((g) => g.thumbnailUrl).slice(0, 3);
              return (
                <li key={c.slug} className="border-b border-line">
                  <Link href={`/categories/${c.slug}`} className="group flex items-center gap-4 py-4">
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline gap-2.5">
                        <span className="font-display text-2xl font-semibold leading-tight group-hover:text-accent">{c.name}</span>
                        <span className="text-sm tabular-nums text-subtle">{c.gameCount}</span>
                      </span>
                      <span className="mt-0.5 line-clamp-2 block text-sm text-muted">
                        {games.length ? games.slice(0, 3).map((g) => g.title).join(", ") + (c.gameCount > 3 ? " and more" : "") : c.description}
                      </span>
                    </span>
                    {art.length > 0 && (
                      <span className="hidden shrink-0 gap-1.5 min-[420px]:flex" aria-hidden>
                        {art.map((g, i) => (
                          <span key={g.slug} className={`block h-12 w-[76px] overflow-hidden rounded border border-line ${i > 0 ? "max-sm:hidden" : ""}`} style={{ backgroundColor: `${g.accentColor}1f` }}>
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img src={g.thumbnailUrl!} alt="" loading="lazy" decoding="async" className="h-full w-full object-cover" />
                          </span>
                        ))}
                      </span>
                    )}
                  </Link>
                </li>
              );
            })}
          </ul>
          {comingSoon.length > 0 && (
            <p className="mt-8 text-sm text-muted">
              <span className="font-medium text-fg">Nothing in these yet:</span> {comingSoon.map((c) => c.name).join(", ")}.
            </p>
          )}
        </>
      )}
    </div>
  );
}
