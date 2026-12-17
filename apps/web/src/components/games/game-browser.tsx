import { Suspense, type ReactNode } from "react";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { Category, GameCard, Paginated } from "@/lib/types";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { Pagination } from "@/components/ui/pagination";
import { FilterBar } from "./filter-bar";
import { GameGrid } from "./game-rail";

type SP = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const KEYS = ["q", "category", "multiplayer", "difficulty", "sort"] as const;

/** Server-rendered, URL-driven game listing shared by the catalogue, trending, new and category pages. */
export async function GameBrowser({ basePath, searchParams, fixed = {}, hideCategory, hideSort }: {
  basePath: string; searchParams: SP; fixed?: Record<string, string>; hideCategory?: boolean; hideSort?: boolean;
}) {
  const qs = new URLSearchParams();
  for (const key of [...KEYS, "page"]) {
    const v = one(searchParams[key]);
    if (v) qs.set(key, v.slice(0, 80));
  }
  for (const [k, v] of Object.entries(fixed)) qs.set(k, v);
  qs.set("pageSize", "24");

  const [data, categories] = await Promise.all([
    publicGet<Paginated<GameCard>>(`/games?${qs}`, REVALIDATE.live, [TAGS.games]),
    publicGet<Category[]>("/categories", REVALIDATE.categories, [TAGS.categories]),
  ]);

  const hrefFor = (p: number) => {
    const n = new URLSearchParams();
    for (const key of KEYS) {
      const v = one(searchParams[key]);
      if (v) n.set(key, v);
    }
    if (p > 1) n.set("page", String(p));
    return `${basePath}${n.size ? `?${n}` : ""}`;
  };
  const filtered = KEYS.some((k) => k !== "sort" && one(searchParams[k]));

  return (
    <>
      <Suspense fallback={<div className="mb-6 h-[57px] border-b border-line" aria-hidden />}>
        <FilterBar categories={categories ?? []} hideCategory={hideCategory} hideSort={hideSort} />
      </Suspense>
      {!data ? (
        <EmptyState mascot="oops" title="We can't load the games" description="The game server isn't answering. Give it a minute and reload." action={<LinkButton href={hrefFor(1)} variant="secondary">Reload</LinkButton>} />
      ) : data.items.length === 0 ? (
        <EmptyState mascot="lost" title="Nothing matches that" description={filtered ? "Try another search term, or clear a filter or two." : "There are no games here yet."}
          action={filtered ? <LinkButton href={basePath} variant="secondary">Clear filters</LinkButton> : undefined} />
      ) : (
        <>
          <p className="mb-4 text-sm tabular-nums text-muted" aria-live="polite">
            {data.total} {data.total === 1 ? "game" : "games"}{data.totalPages > 1 && ` · page ${data.page} of ${data.totalPages}`}
          </p>
          <GameGrid games={data.items} />
          <Pagination page={data.page} totalPages={data.totalPages} hrefFor={hrefFor} />
        </>
      )}
    </>
  );
}

/**
 * Page title block used across the site: a big display title, an optional line under it and optional actions on the
 * right. `eyebrow` is accepted for older call sites but no longer rendered (no eyebrows in the redesign).
 */
export function PageHeading({ title, subtitle, action, className }: { title: ReactNode; subtitle?: ReactNode; eyebrow?: string; action?: ReactNode; className?: string }) {
  return (
    <div className={`mb-6 flex flex-col gap-4 pt-8 sm:flex-row sm:items-end sm:justify-between lg:pt-10 ${className ?? ""}`}>
      <div className="min-w-0">
        <h1 className="font-display text-[1.875rem] font-bold leading-tight tracking-[-0.022em] sm:text-[2.375rem]">{title}</h1>
        {subtitle && <p className="mt-1.5 max-w-2xl text-[0.9375rem] text-muted">{subtitle}</p>}
      </div>
      {action && <div className="flex shrink-0 flex-wrap gap-2">{action}</div>}
    </div>
  );
}
