import { Suspense } from "react";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Category, GameCard, Paginated } from "@/lib/types";
import { EmptyState } from "@/components/ui/primitives";
import { Pagination } from "@/components/ui/pagination";
import { FilterBar } from "./filter-bar";
import { GameGrid } from "./game-rail";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

/** Server-rendered, URL-driven game listing shared by Explore / Trending / New / Category pages. */
export async function GameBrowser({ basePath, searchParams, fixed = {}, hideCategory, hideSort }: {
  basePath: string; searchParams: SP; fixed?: Record<string, string>; hideCategory?: boolean; hideSort?: boolean;
}) {
  const qs = new URLSearchParams();
  for (const key of ["q", "category", "multiplayer", "difficulty", "sort", "page"]) {
    const v = one(searchParams[key]);
    if (v) qs.set(key, v.slice(0, 80));
  }
  for (const [k, v] of Object.entries(fixed)) qs.set(k, v);
  qs.set("pageSize", "24");

  const [data, categories] = await Promise.all([publicGet<Paginated<GameCard>>(`/games?${qs}`, REVALIDATE.live, [TAGS.games]), publicGet<Category[]>("/categories", REVALIDATE.categories, [TAGS.categories])]);

  const hrefFor = (p: number) => {
    const n = new URLSearchParams();
    for (const key of ["q", "category", "multiplayer", "difficulty", "sort"]) {
      const v = one(searchParams[key]);
      if (v) n.set(key, v);
    }
    if (p > 1) n.set("page", String(p));
    return `${basePath}${n.size ? `?${n}` : ""}`;
  };

  return (
    <>
      <Suspense><FilterBar categories={categories ?? []} hideCategory={hideCategory} hideSort={hideSort} /></Suspense>
      {!data ? (
        <EmptyState mascot="oops" title="Couldn't load games" description="The game service is unavailable. Please try again shortly." />
      ) : data.items.length === 0 ? (
        <EmptyState mascot="lost" title="No games match those filters" description="Try a different search term or clear some filters." />
      ) : (
        <>
          <p className="mb-4 text-sm text-muted">{data.total} {data.total === 1 ? "game" : "games"}</p>
          <GameGrid games={data.items} />
          <Pagination page={data.page} totalPages={data.totalPages} hrefFor={hrefFor} />
        </>
      )}
    </>
  );
}

export function PageHeading({ title, subtitle, eyebrow }: { title: string; subtitle?: string; eyebrow?: string }) {
  return (
    <div className="mb-8 pt-8">
      {eyebrow && <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-cyan">{eyebrow}</p>}
      <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
      {subtitle && <p className="mt-2 max-w-2xl text-muted">{subtitle}</p>}
    </div>
  );
}
