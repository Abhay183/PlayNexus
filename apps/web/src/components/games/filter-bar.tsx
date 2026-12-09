"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, useTransition } from "react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import type { Category } from "@/lib/types";
import { Select } from "@/components/ui/primitives";
import { cn } from "@/lib/format";

export function FilterBar({ categories, hideCategory, hideSort }: { categories: Category[]; hideCategory?: boolean; hideSort?: boolean }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, start] = useTransition();
  const urlQ = params.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  // Keep the input in sync when the URL changes (back/forward, header search).
  const [syncedQ, setSyncedQ] = useState(urlQ);
  if (urlQ !== syncedQ) { setSyncedQ(urlQ); setQ(urlQ); }

  const update = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v); else next.delete(k);
    }
    next.delete("page");
    start(() => router.push(`${pathname}${next.size ? `?${next}` : ""}`, { scroll: false }));
  };
  const active = ["q", "category", "multiplayer", "difficulty"].some((k) => params.get(k));

  return (
    <div className={cn("mb-6 rounded-xl border border-line bg-card/60 p-3 transition-opacity", pending && "opacity-70")}>
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <form className="relative flex-1" role="search" onSubmit={(e) => { e.preventDefault(); update({ q: q.trim() || null }); }}>
          <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input value={q} onChange={(e) => setQ(e.target.value)} maxLength={80} placeholder="Search by name or description…" aria-label="Search games"
            className="h-10 w-full rounded-lg border border-line bg-bg-2 pl-9 pr-3 text-sm focus:border-violet focus:outline-none focus:ring-2 focus:ring-violet/25" />
        </form>
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          <SlidersHorizontal size={16} className="hidden self-center text-muted sm:block" aria-hidden />
          {!hideCategory && (
            <Select aria-label="Category" value={params.get("category") ?? ""} onChange={(e) => update({ category: e.target.value || null })} className="sm:w-44">
              <option value="">All categories</option>
              {categories.filter((c) => c.gameCount > 0).map((c) => <option key={c.slug} value={c.slug}>{c.name} ({c.gameCount})</option>)}
            </Select>
          )}
          <Select aria-label="Game type" value={params.get("multiplayer") ?? ""} onChange={(e) => update({ multiplayer: e.target.value || null })} className="sm:w-40">
            <option value="">All game types</option>
            <option value="false">Single player</option>
            <option value="true">Multiplayer</option>
          </Select>
          <Select aria-label="Difficulty" value={params.get("difficulty") ?? ""} onChange={(e) => update({ difficulty: e.target.value || null })} className="sm:w-36">
            <option value="">Any difficulty</option>
            <option value="EASY">Easy</option>
            <option value="NORMAL">Medium</option>
            <option value="HARD">Hard</option>
          </Select>
          {!hideSort && (
            <Select aria-label="Sort by" value={params.get("sort") ?? "popular"} onChange={(e) => update({ sort: e.target.value === "popular" ? null : e.target.value })} className="sm:w-40">
              <option value="popular">Most played</option>
              <option value="trending">Trending</option>
              <option value="newest">Newest</option>
              <option value="rating">Top rated</option>
              <option value="az">A – Z</option>
            </Select>
          )}
          {active && (
            <button onClick={() => { setQ(""); start(() => router.push(pathname, { scroll: false })); }} className="col-span-2 inline-flex h-10 items-center justify-center gap-1 rounded-lg px-3 text-sm text-muted hover:bg-white/5 hover:text-fg">
              <X size={14} /> Clear
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
