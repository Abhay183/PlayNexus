"use client";
import Link from "next/link";
import { useState } from "react";
import { Star } from "lucide-react";
import type { GameCard } from "@/lib/types";
import { cn, formatNumber, timeAgo } from "@/lib/format";
import { Tabs } from "@/components/ui/tabs";

type ChartKey = "popular" | "new" | "rated";
const LABELS: Record<ChartKey, string> = { popular: "Most played", new: "New releases", rated: "Top rated" };

/** What the right-hand column says for each chart; every number is from the game record. */
function stat(g: GameCard, chart: ChartKey, sameDay: boolean) {
  if (chart === "rated" && g.rating != null) return <span className="inline-flex items-center gap-1 font-semibold text-fg"><Star size={13} fill="currentColor" className="text-sun" aria-hidden />{g.rating.toFixed(1)}<span className="font-normal text-subtle">({formatNumber(g.ratingCount)})</span></span>;
  if (chart === "new") return sameDay ? null : <span>{timeAgo(g.createdAt)}</span>;
  return <span className="tabular-nums">{formatNumber(g.playCount)} {g.playCount === 1 ? "play" : "plays"}</span>;
}

/**
 * Ranked charts with tabs: most played (all time), newest, best rated. Charts with no data (e.g. nothing
 * rated yet) are left out rather than shown empty. Up to nine entries in three columns.
 */
export function TopCharts({ popular, newest, rated }: { popular: GameCard[]; newest: GameCard[]; rated: GameCard[] }) {
  const lists: Record<ChartKey, GameCard[]> = { popular: popular.slice(0, 9), new: newest.slice(0, 9), rated: rated.slice(0, 9) };
  const keys = (Object.keys(lists) as ChartKey[]).filter((k) => lists[k].length >= 3);
  const [chart, setChart] = useState<ChartKey>(keys[0] ?? "new");
  if (!keys.length) return null;
  const list = lists[chart];
  // Games added together (a catalogue import) would all read "2m ago" – say nothing rather than repeat it.
  const times = lists.new.map((g) => new Date(g.createdAt).getTime());
  const sameDay = times.length > 0 && Math.max(...times) - Math.min(...times) < 86_400_000;
  return (
    <section aria-labelledby="charts" className="mb-16">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-3">
        <h2 id="charts" className="font-display text-[1.375rem] font-semibold leading-tight tracking-[-0.015em] sm:text-2xl">Top charts</h2>
        {keys.length > 1 && <Tabs label="Chart" value={chart} onChange={setChart} items={keys.map((k) => ({ value: k, label: LABELS[k] }))} />}
      </div>
      <ol className="grid gap-x-8 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((g, n) => (
          <li key={g.slug} className="border-b border-line/70">
            <Link href={`/games/${g.slug}`} className="group flex items-center gap-4 py-3">
              <span className={cn("w-7 shrink-0 text-right font-display text-2xl font-bold tabular-nums leading-none", n < 3 ? "text-fg" : "text-subtle")}>{n + 1}</span>
              {g.thumbnailUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={g.thumbnailUrl} alt="" loading="lazy" className="h-14 w-[5.75rem] shrink-0 rounded-lg object-cover ring-1 ring-inset ring-fg/[0.07] transition-transform duration-300 group-hover:scale-[1.03]" />
              ) : <span className="h-14 w-[5.75rem] shrink-0 rounded-lg" style={{ backgroundColor: `${g.accentColor}33` }} />}
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold transition-colors group-hover:text-accent">{g.title}</span>
                <span className="block truncate text-[0.8125rem] text-muted">{g.category?.name ?? "Game"}{g.multiplayer ? " · Online" : ""}</span>
              </span>
              <span className="shrink-0 text-[0.8125rem] text-muted">{stat(g, chart, sameDay)}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
