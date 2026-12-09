"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gamepad2, History, Play, Smartphone, Sparkles, Trash2 } from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { formatNumber, timeAgo } from "@/lib/format";
import { recentLocal } from "@/lib/preferences-recent";
import type { GameCard } from "@/lib/types";
import { GameRail } from "@/components/games/game-rail";
import { SectionHeader } from "@/components/ui/primitives";

interface Recent { slug: string; title: string; thumbnailUrl: string | null; accentColor: string; shortDescription: string; lastPlayedAt: string }

/**
 * Continue Playing.
 * - Signed in with server history: the server rail (recent games across devices).
 * - Guests, or signed-in players without server history yet: "Continue on this device", built from
 *   games this browser launched (lib/preferences-recent.ts), with a Clear control.
 */
export function ContinuePlaying() {
  const { data: me, isLoading } = useMe();
  const { data, isLoading: recentLoading } = useQuery({ queryKey: ["recent"], queryFn: () => api<Recent[]>("/me/recent"), enabled: !!me });
  const local = useSyncExternalStore(recentLocal.subscribe, recentLocal.get, recentLocal.getServer);
  if (isLoading || (me && recentLoading)) return null;
  if (me && data?.length) {
    return (
      <section className="mb-12" aria-label="Continue playing">
        <SectionHeader title="Continue Playing" subtitle="Jump straight back in" icon={<History size={20} />} action={<Link href="/history" className="text-sm font-medium text-violet-soft hover:text-fg">Full history</Link>} />
        <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 sm:-mx-6 sm:px-6">
          {data.map((g) => (
            <RecentCard key={g.slug} slug={g.slug} title={g.title} thumbnailUrl={g.thumbnailUrl} meta={`Played ${timeAgo(g.lastPlayedAt)}`} />
          ))}
        </div>
      </section>
    );
  }
  if (!local.length) return null;
  return (
    <section className="mb-12" aria-label="Continue on this device">
      <SectionHeader title="Continue on this device" subtitle="Games you played in this browser – saved only here" icon={<Smartphone size={20} />}
        action={<button type="button" onClick={() => recentLocal.clear()} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium text-muted transition-colors hover:bg-white/5 hover:text-fg"><Trash2 size={14} /> Clear</button>} />
      <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 sm:-mx-6 sm:px-6" data-testid="local-recent">
        {local.map((g) => (
          <RecentCard key={g.slug} slug={g.slug} title={g.title} thumbnailUrl={g.thumbnailUrl}
            meta={`Played ${timeAgo(g.lastPlayedAt)}${g.bestScore !== null ? ` · Best here ${formatNumber(g.bestScore)}` : ""}`} />
        ))}
      </div>
    </section>
  );
}

function RecentCard({ slug, title, thumbnailUrl, meta }: { slug: string; title: string; thumbnailUrl: string | null; meta: string }) {
  return (
    <Link href={`/play/${slug}`} className="group flex w-[280px] shrink-0 items-center gap-3 rounded-xl border border-line bg-card p-2.5 transition-colors hover:border-violet/50">
      {thumbnailUrl
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={thumbnailUrl} alt="" className="h-14 w-24 shrink-0 rounded-lg object-cover" loading="lazy" />
        : <span className="grid h-14 w-24 shrink-0 place-items-center rounded-lg bg-bg-2 text-muted" aria-hidden><Gamepad2 size={20} /></span>}
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{title}</p>
        <p className="truncate text-xs text-muted">{meta}</p>
      </div>
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-violet/20 text-violet-soft transition-colors group-hover:bg-violet group-hover:text-white"><Play size={14} fill="currentColor" /></span>
    </Link>
  );
}

export function Recommended() {
  const { data: me } = useMe();
  const { data } = useQuery({ queryKey: ["recommended", me?.id ?? "guest"], queryFn: () => api<{ personalised: boolean; items: GameCard[] }>("/games/recommended") });
  if (!data?.items.length) return null;
  return (
    <GameRail
      title={data.personalised ? "Recommended For You" : "Popular Picks"}
      subtitle={data.personalised ? "Based on the categories you play most" : "Play a few games and we'll tailor this to you"}
      icon={<Sparkles size={20} />}
      games={data.items}
    />
  );
}
