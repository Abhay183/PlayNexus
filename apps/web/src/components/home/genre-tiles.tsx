import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Car, LayoutGrid, Puzzle, Swords, Trophy, Users } from "lucide-react";
import type { GameCard } from "@/lib/types";
import { SectionHeader } from "@/components/ui/primitives";

interface Genre { title: string; href: string; games: GameCard[]; icon: React.ReactNode; from: string; to: string; blurb: string }

/** Compact genre entry points – replaces sparse one-card rails with a dense, scannable grid. */
export function GenreTiles({ multiplayer, racing, action, sports, puzzle }: Record<"multiplayer" | "racing" | "action" | "sports" | "puzzle", GameCard[]>) {
  const genres: Genre[] = [
    { title: "Multiplayer", href: "/multiplayer", games: multiplayer, icon: <Users size={20} />, from: "#00D4FF", to: "#2563eb", blurb: "Live matches vs real players" },
    { title: "Action", href: "/categories/action", games: action, icon: <Swords size={20} />, from: "#FF4D6D", to: "#805CFF", blurb: "Fast reflexes, big moments" },
    { title: "Racing", href: "/categories/racing", games: racing, icon: <Car size={20} />, from: "#FFB547", to: "#FF4D6D", blurb: "Speed, drift and dodge" },
    { title: "Sports", href: "/categories/sports", games: sports, icon: <Trophy size={20} />, from: "#22C98A", to: "#0ea5a4", blurb: "Score, shoot and save" },
    { title: "Puzzle & Brain", href: "/categories/puzzle", games: puzzle, icon: <Puzzle size={20} />, from: "#9B80FF", to: "#6a46f5", blurb: "Think, plan and solve" },
  ].filter((g) => g.games.length > 0);
  if (!genres.length) return null;
  return (
    <section className="mb-12" aria-label="Browse by genre">
      <SectionHeader title="Browse by Genre" subtitle="Jump straight into what you feel like playing" icon={<LayoutGrid size={20} />}
        action={<Link href="/categories" className="text-sm font-medium text-violet-soft hover:text-fg">All categories</Link>} />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5">
        {genres.map((g) => (
          <Link key={g.href} href={g.href} className="group relative isolate flex min-h-44 flex-col overflow-hidden rounded-2xl border border-white/[0.08] p-5 transition-all duration-300 hover:-translate-y-1 hover:border-white/20"
            style={{ background: `linear-gradient(135deg, ${g.from}26, ${g.to}14 60%, transparent), #12182a` }}>
            <div className="absolute -right-10 -top-10 -z-10 h-40 w-40 rounded-full opacity-40 blur-3xl transition-opacity group-hover:opacity-70" style={{ background: g.from }} aria-hidden />
            <span className="grid h-10 w-10 place-items-center rounded-xl text-white shadow-lg" style={{ background: `linear-gradient(135deg, ${g.from}, ${g.to})` }}>{g.icon}</span>
            <h3 className="mt-3 font-display text-lg font-bold">{g.title}</h3>
            <p className="text-xs text-muted">{g.blurb}</p>
            <div className="mt-auto flex items-end justify-between pt-4">
              <div className="flex -space-x-3">
                {g.games.slice(0, 3).map((x) => x.thumbnailUrl && (
                  <Image key={x.id} src={x.thumbnailUrl} alt="" width={56} height={36} unoptimized className="h-9 w-14 rounded-md object-cover shadow-lg ring-2 ring-[#12182a] transition-transform duration-300 group-hover:translate-x-1" />
                ))}
              </div>
              <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-xs font-semibold text-fg/80">{g.games.length} game{g.games.length === 1 ? "" : "s"}<ArrowRight size={14} className="transition-transform group-hover:translate-x-1" /></span>
            </div>
          </Link>
        ))}
      </div>
    </section>
  );
}
