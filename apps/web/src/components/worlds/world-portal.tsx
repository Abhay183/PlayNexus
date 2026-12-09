import Link from "next/link";
import { ArrowRight, Users } from "lucide-react";
import type { WorldDef } from "@/lib/worlds";
import type { DiscoveryGame } from "@/lib/discovery";
import { cn } from "@/lib/format";
import { WorldArt } from "./world-art";
import { PortalTilt } from "./portal-tilt";

/** Large, keyboard-focusable portal into a world. All numbers are real catalogue counts. */
export function WorldPortal({ world, games, size = "md", headingLevel = "h2" }: { world: WorldDef; games: DiscoveryGame[]; size?: "lg" | "md"; headingLevel?: "h2" | "h3" }) {
  const H = headingLevel;
  const online = games.filter((g) => g.multiplayer).length;
  const preview = games.filter((g) => g.thumbnailUrl).slice(0, 3);
  return (
    <PortalTilt
      className={cn(
        "group relative isolate overflow-hidden rounded-3xl border border-white/10 shadow-[0_20px_60px_-30px_rgba(0,0,0,0.9)] transition-[transform,border-color,box-shadow] duration-300 hover:-translate-y-1 focus-within:-translate-y-1 motion-reduce:hover:translate-y-0 motion-reduce:focus-within:translate-y-0",
        size === "lg" ? "min-h-[300px] sm:min-h-[340px]" : "min-h-[250px] sm:min-h-[270px]",
      )}
      style={{ ["--world" as string]: world.colors.from, backgroundColor: world.colors.base }}
    >
      <div className="absolute inset-0 -z-10 transition-transform duration-700 group-hover:scale-[1.04] motion-reduce:group-hover:scale-100">
        <WorldArt world={world} />
      </div>
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/35 to-transparent" aria-hidden />
      <div className="pointer-events-none absolute inset-0 rounded-3xl opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus-within:opacity-100" style={{ boxShadow: `inset 0 0 0 1.5px ${world.colors.from}aa, 0 0 50px -10px ${world.colors.from}88` }} aria-hidden />
      <div className="flex h-full min-h-[inherit] flex-col justify-end p-5 sm:p-6">
        <div className="mb-auto flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-black/45 px-2.5 py-1 text-xs font-bold text-white backdrop-blur">{games.length} games</span>
          {online > 0 && <span className="inline-flex items-center gap-1 rounded-full bg-black/45 px-2.5 py-1 text-xs font-semibold backdrop-blur" style={{ color: world.colors.accent }}><Users size={12} /> {online} online-capable</span>}
        </div>
        <p className="text-xs font-bold uppercase tracking-[0.2em]" style={{ color: world.colors.accent }}>{world.tagline}</p>
        <H className={cn("font-display font-extrabold tracking-tight text-white", size === "lg" ? "text-3xl sm:text-4xl" : "text-2xl sm:text-[1.7rem]")}>
          {/* Whole card is clickable via the stretched link; it is the only tab stop. */}
          <Link href={`/worlds/${world.slug}`} className="outline-none after:absolute after:inset-0 after:rounded-3xl focus-visible:after:ring-2 focus-visible:after:ring-white/80">
            {world.name}
          </Link>
        </H>
        {size === "lg" && <p className="mt-1.5 max-w-md text-sm text-white/75">{world.description}</p>}
        <div className="mt-4 flex items-center justify-between gap-3">
          <div className="flex -space-x-3" aria-hidden>
            {preview.map((g) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={g.slug} src={g.thumbnailUrl!} alt="" loading="lazy" decoding="async" className="h-10 w-16 rounded-lg object-cover ring-2 ring-black/60" />
            ))}
          </div>
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-bg transition-transform group-hover:translate-x-0.5 motion-reduce:group-hover:translate-x-0">
            Enter world <ArrowRight size={14} aria-hidden />
          </span>
        </div>
      </div>
    </PortalTilt>
  );
}

/** Compact tile used on the home page and the "other worlds" strip. */
export function WorldChip({ world, count }: { world: WorldDef; count: number }) {
  return (
    <Link
      href={`/worlds/${world.slug}`}
      className="group relative isolate flex h-32 w-[210px] shrink-0 snap-start flex-col justify-end overflow-hidden rounded-2xl border border-white/10 p-3.5 outline-none transition-[transform,border-color] duration-300 hover:-translate-y-1 hover:border-white/30 focus-visible:ring-2 focus-visible:ring-white/80 motion-reduce:hover:translate-y-0 sm:h-36 sm:w-[230px]"
      style={{ backgroundColor: world.colors.base }}
    >
      <div className="absolute inset-0 -z-10"><WorldArt world={world} still /></div>
      <div className="absolute inset-0 -z-10 bg-gradient-to-t from-black/85 via-black/30 to-transparent" aria-hidden />
      <span className="font-display text-lg font-bold leading-tight text-white">{world.name}</span>
      <span className="text-xs font-semibold" style={{ color: world.colors.accent }}>{count} games</span>
    </Link>
  );
}
