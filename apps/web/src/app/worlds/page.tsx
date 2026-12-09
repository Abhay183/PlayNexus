import type { Metadata } from "next";
import Link from "next/link";
import { Compass, Orbit } from "lucide-react";
import { publicGet, REVALIDATE, TAGS } from "@/lib/server-api";
import type { DiscoveryData } from "@/lib/discovery";
import { activeWorlds } from "@/lib/worlds";
import { LinkButton } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/primitives";
import { WorldPortal } from "@/components/worlds/world-portal";
import s from "@/components/worlds/worlds.module.css";

export const revalidate = 120; // ISR – public discovery metadata only
export const metadata: Metadata = {
  title: "Nexus Worlds – Explore Games by Universe",
  description: "Explore PlayNexus by theme: Mindscape, Sportsverse, Arcade Galaxy, Social Arena and more – every world built from real games you can play free.",
  alternates: { canonical: "/worlds" },
};

/** Split n portals into rows of 2 (wide) or 3 so the 6-column grid is always filled. */
function spans(n: number): number[] {
  if (n <= 2) return Array(n).fill(3);
  const rows: number[] = [];
  let left = n;
  const twos = n % 3 === 1 ? 2 : n % 3 === 2 ? 1 : 0;
  for (let i = 0; i < twos; i++) { rows.push(2); left -= 2; }
  while (left > 0) { rows.push(3); left -= 3; }
  // Lead with a wide row, put any other wide row last: e.g. 7 -> [2, 3, 2].
  const ordered = rows.length > 2 && twos === 2 ? [2, ...rows.filter((r) => r === 3), 2] : rows;
  return ordered.flatMap((r) => Array(r).fill(r === 2 ? 3 : 2));
}

export default async function WorldsPage() {
  const data = await publicGet<DiscoveryData>("/games/discovery", REVALIDATE.catalogue, [TAGS.games]);
  const worlds = data ? activeWorlds(data.games) : [];
  const layout = spans(worlds.length);

  return (
    <div className="mx-auto max-w-[1400px] px-4 pb-16 sm:px-6">
      <header className="relative mb-8 mt-6 overflow-hidden rounded-3xl border border-white/[0.08] px-5 py-8 sm:px-10 sm:py-12"
        style={{ background: "radial-gradient(70% 140% at 100% 0%, #805CFF40, transparent 60%), radial-gradient(60% 120% at 0% 100%, #00D4FF26, transparent 60%), #0d1122" }}>
        <div className="relative z-[1] max-w-xl">
          <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.22em] text-cyan"><Orbit size={14} aria-hidden /> Explore</p>
          <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Nexus <span className="text-gradient">Worlds</span></h1>
          <p className="mt-3 text-muted sm:text-lg">Every game on PlayNexus lives in one or more themed worlds. Pick a universe that matches your mood and step through the portal.</p>
          {worlds.length > 0 && <p className="mt-4 text-sm text-fg/80"><b>{worlds.length}</b> worlds · <b>{data!.games.length}</b> games</p>}
          <div className="mt-5 flex flex-wrap gap-2">
            <LinkButton href="/discover" size="sm"><Compass size={15} /> Find my game</LinkButton>
          </div>
        </div>
        {/* Decorative orbit map: one planet per real world, in its colours. */}
        {worlds.length > 0 && (
          <svg viewBox="0 0 400 400" className="pointer-events-none absolute -right-24 top-1/2 hidden h-[460px] w-[460px] -translate-y-1/2 opacity-90 md:block lg:right-0" aria-hidden>
            <circle cx="200" cy="200" r="150" fill="none" stroke="#fff" strokeOpacity="0.08" strokeDasharray="3 7" />
            <circle cx="200" cy="200" r="95" fill="none" stroke="#fff" strokeOpacity="0.06" />
            <circle cx="200" cy="200" r="34" fill="url(#hub)" />
            <defs>
              <radialGradient id="hub"><stop offset="0" stopColor="#fff" /><stop offset="0.35" stopColor="#9b80ff" /><stop offset="1" stopColor="#805CFF" stopOpacity="0" /></radialGradient>
            </defs>
            <g className={s.orbit}>
              {worlds.map(({ world }, i) => {
                const ang = (i / worlds.length) * Math.PI * 2 - Math.PI / 2;
                const r = i % 2 ? 95 : 150;
                const x = 200 + Math.cos(ang) * r;
                const y = 200 + Math.sin(ang) * r;
                return (
                  <g key={world.slug}>
                    <line x1="200" y1="200" x2={x} y2={y} stroke={world.colors.from} strokeOpacity="0.18" />
                    <circle cx={x} cy={y} r={i % 2 ? 12 : 17} fill={world.colors.from} />
                    <circle cx={x - 4} cy={y - 4} r={i % 2 ? 4 : 6} fill="#fff" opacity="0.35" />
                  </g>
                );
              })}
            </g>
          </svg>
        )}
      </header>

      {worlds.length === 0 ? (
        <EmptyState mascot="oops" title="Worlds are offline for a moment" description="We couldn't load the game catalogue. Please try again shortly." action={<LinkButton href="/worlds">Retry</LinkButton>} />
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6 lg:gap-5" aria-label="Worlds">
          {worlds.map(({ world, games }, i) => (
            <li key={world.slug} className={`${layout[i] === 3 ? "lg:col-span-3" : "lg:col-span-2"} ${worlds.length % 2 === 1 && i === worlds.length - 1 ? "sm:col-span-2" : ""}`}>
              <WorldPortal world={world} games={games} size={layout[i] === 3 ? "lg" : "md"} />
            </li>
          ))}
        </ul>
      )}

      <p className="mt-8 text-center text-sm text-muted">
        Prefer the full list? <Link href="/games" className="font-medium text-violet-soft hover:text-fg">Browse all games</Link> or <Link href="/categories" className="font-medium text-violet-soft hover:text-fg">categories</Link>.
      </p>
    </div>
  );
}
