"use client";
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { Gamepad2, Play } from "lucide-react";
import { api } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { formatNumber, timeAgo } from "@/lib/format";
import { recentLocal } from "@/lib/preferences-recent";
import { SectionHeader } from "@/components/ui/primitives";
import { DailyRewardCard } from "./daily-reward";

interface Recent { slug: string; title: string; thumbnailUrl: string | null; accentColor: string; shortDescription: string; lastPlayedAt: string }

/**
 * "Your recent games" + daily reward, loaded after hydration (the home HTML is cached and identical for everyone).
 * - Signed in with server history: recent games across devices.
 * - Guests, or players without server history yet: games this browser launched (lib/preferences-recent.ts), with Clear.
 * Shown as a compact list (not artwork cards) so it doesn't repeat the catalogue rows below.
 */
export function ContinuePlaying() {
  const { data: me, isLoading } = useMe();
  const { data, isLoading: recentLoading } = useQuery({ queryKey: ["recent"], queryFn: () => api<Recent[]>("/me/recent"), enabled: !!me });
  const local = useSyncExternalStore(recentLocal.subscribe, recentLocal.get, recentLocal.getServer);
  if (isLoading || (me && recentLoading)) return null;
  const server = me && data?.length ? data.slice(0, 4).map((g) => ({ ...g, meta: `Played ${timeAgo(g.lastPlayedAt)}` })) : null;
  const rows = server ?? local.slice(0, 4).map((g) => ({ ...g, meta: `Played ${timeAgo(g.lastPlayedAt)}${g.bestScore !== null ? ` · best ${formatNumber(g.bestScore)}` : ""}` }));
  const reward = <DailyRewardCard />;
  if (!rows.length) return me ? <div className="mb-12">{reward}</div> : null;
  return (
    <section className="mb-12" aria-labelledby="recent-games">
      <SectionHeader id="recent-games" title={server ? "Your recent games" : "Played on this device"}
        subtitle={server ? undefined : "Saved in this browser only."}
        href={server ? "/history" : undefined} linkLabel="Full history"
        action={server ? undefined : <button type="button" onClick={() => recentLocal.clear()} className="text-sm font-medium text-muted hover:text-fg pointer-coarse:py-2">Clear</button>} />
      <div className={me ? "grid items-start gap-4 lg:grid-cols-[2fr_1fr]" : undefined}>
        <ul className="grid gap-x-6 sm:grid-cols-2" data-testid={server ? undefined : "local-recent"}>
          {rows.map((g) => (
            <li key={g.slug} className="border-t border-line">
              <Link href={`/play/${g.slug}`} className="group flex items-center gap-3 py-2.5">
                {g.thumbnailUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={g.thumbnailUrl} alt="" className="h-10 w-16 shrink-0 rounded object-cover" loading="lazy" />
                  : <span className="grid h-10 w-16 shrink-0 place-items-center rounded bg-card text-muted" aria-hidden><Gamepad2 size={18} /></span>}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold group-hover:text-accent">{g.title}</span>
                  <span className="block truncate text-xs text-muted">{g.meta}</span>
                </span>
                <Play size={16} className="shrink-0 text-subtle group-hover:text-accent" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
        {me && reward}
      </div>
    </section>
  );
}
