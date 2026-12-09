import { LeaguePromo } from "@/components/league/league-promo";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Play, Trophy } from "lucide-react";
import type { GameCard } from "@/lib/types";

/** Spotlight band for the sports catalogue (cricket, table tennis, golf, football, basketball). */
export function SportsArena({ games }: { games: GameCard[] }) {
  if (games.length < 3) return null;
  const [lead, ...rest] = games;
  return (
    <section aria-labelledby="sports-arena" className="relative mb-12 overflow-hidden rounded-3xl border border-white/[0.08] p-5 sm:p-8"
      style={{ background: "radial-gradient(80% 120% at 0% 0%, #22C98A2e, transparent 55%), radial-gradient(70% 120% at 100% 100%, #00D4FF1f, transparent 60%), #0f1524" }}>
      <div className="pointer-events-none absolute inset-0 opacity-[0.06] [background-image:repeating-linear-gradient(90deg,#fff_0_2px,transparent_2px_80px)]" aria-hidden />
      <div className="relative mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-success"><Trophy size={14} /> Sports Arena</p>
          <h2 id="sports-arena" className="font-display text-2xl font-bold tracking-tight sm:text-3xl">Cricket, table tennis, golf &amp; more</h2>
          <p className="mt-1 text-sm text-muted">Bat, bowl, putt and rally against a CPU that gets smarter on every difficulty.</p>
        </div>
        <Link href="/categories/sports" className="inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-4 py-2 text-sm font-semibold hover:bg-white/10">All sports games <ArrowRight size={16} /></Link>
      </div>
      <LeaguePromo className="relative mb-4" />
      <div className="relative grid gap-4 lg:grid-cols-[1.3fr_2fr]">
        <Link href={`/play/${lead.slug}`} className="group relative min-h-64 overflow-hidden rounded-2xl border border-white/10">
          {lead.thumbnailUrl && <Image src={lead.thumbnailUrl} alt="" fill unoptimized className="object-cover transition-transform duration-500 group-hover:scale-105" />}
          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/60 via-45% to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5">
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: lead.accentColor }}>{lead.category?.name ?? "Sports"}</p>
            <h3 className="font-display text-2xl font-bold">{lead.title}</h3>
            <p className="mt-1 line-clamp-2 text-sm text-fg/75">{lead.shortDescription}</p>
            <span className="mt-3 inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-bold text-bg transition-transform group-hover:-translate-y-0.5"><Play size={15} fill="currentColor" /> Play now</span>
          </div>
        </Link>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {rest.slice(0, 6).map((g) => (
            <Link key={g.slug} href={`/play/${g.slug}`} className="group overflow-hidden rounded-xl border border-white/[0.08] bg-black/20 transition-all hover:-translate-y-1 hover:border-white/25">
              <div className="relative aspect-[16/10] overflow-hidden">
                {g.thumbnailUrl && <Image src={g.thumbnailUrl} alt="" fill unoptimized className="object-cover transition-transform duration-500 group-hover:scale-105" />}
                <span className="absolute inset-0 grid place-items-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100"><Play size={26} fill="currentColor" /></span>
              </div>
              <div className="p-2.5">
                <p className="truncate text-sm font-semibold">{g.title}</p>
                <p className="truncate text-xs text-muted">{g.category?.name ?? "Sports"}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
