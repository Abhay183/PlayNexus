"use client";
import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Gauge, Info, Play, Sparkles, Star, Users } from "lucide-react";
import type { GameCard } from "@/lib/types";
import { cn, difficultyLabel, formatNumber } from "@/lib/format";

const INTERVAL = 7000;
const NEW_DAYS = 14;

/** Full-width featured carousel. Slides are real catalogue games; badges come from real fields only. */
export function HeroCarousel({ slides }: { slides: GameCard[] }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const n = slides.length;
  const go = useCallback((d: number) => setI((x) => (x + d + n) % n), [n]);

  useEffect(() => {
    if (n < 2 || paused) return;
    if (document.documentElement.dataset.motion === "reduce") return;
    const t = window.setInterval(() => { if (!document.hidden) setI((x) => (x + 1) % n); }, INTERVAL);
    return () => window.clearInterval(t);
  }, [n, paused, i]);

  if (!n) return null;
  const g = slides[i];
  // eslint-disable-next-line react-hooks/purity -- render-time "now" is fine for a coarse 14-day badge
  const isNew = Date.now() - new Date(g.createdAt).getTime() < NEW_DAYS * 86_400_000;
  const accent = g.accentColor || "#805CFF";

  return (
    <section
      aria-roledescription="carousel" aria-label="Featured games"
      className="relative -mx-4 mb-6 overflow-hidden border-line sm:mx-0 sm:mt-6 sm:rounded-3xl sm:border"
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}
      onKeyDown={(e) => { if (e.key === "ArrowRight") go(1); if (e.key === "ArrowLeft") go(-1); }}
    >
      {/* Backdrop: blurred art + accent light + grid */}
      <div className="absolute inset-0" aria-hidden>
        {slides.map((s, k) => s.thumbnailUrl && (
          <Image key={s.slug} src={s.thumbnailUrl} alt="" fill unoptimized priority={k === 0}
            className={cn("scale-110 object-cover blur-2xl transition-opacity duration-1000", k === i ? "opacity-45" : "opacity-0")} />
        ))}
        <div className="absolute inset-0 transition-[background] duration-1000" style={{ background: `radial-gradient(70% 90% at 85% 40%, ${accent}40, transparent 60%), radial-gradient(60% 80% at 0% 100%, #805CFF26, transparent 60%)` }} />
        <div className="absolute inset-0 bg-gradient-to-r from-bg via-bg/80 to-bg/30" />
        <div className="absolute inset-0 bg-gradient-to-t from-bg via-transparent to-bg/40" />
        <div className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:44px_44px] [mask-image:radial-gradient(70%_70%_at_70%_40%,#000,transparent)]" />
      </div>

      <div className="relative grid items-center gap-8 px-5 pb-6 pt-10 sm:px-10 md:grid-cols-[1.05fr_1fr] md:pt-14 lg:px-14">
        <div key={g.slug} className="max-w-xl animate-rise" aria-live="polite">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {isNew ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-[#FF4D6D] to-[#FFB547] px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white shadow-lg shadow-[#FF4D6D]/30"><Sparkles size={12} /> New release</span>
            ) : g.featured ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-violet px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white shadow-lg shadow-violet/30"><Star size={12} fill="currentColor" /> Featured</span>
            ) : null}
            {g.categories.slice(0, 3).map((c) => (
              <Link key={c.slug} href={`/categories/${c.slug}`} className="rounded-full border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-medium text-fg/85 backdrop-blur transition-colors hover:border-white/30 hover:text-fg">{c.name}</Link>
            ))}
          </div>
          <h1 className="font-display text-4xl font-bold leading-[1.02] tracking-tight sm:text-5xl lg:text-6xl">{g.title}</h1>
          <p className="mt-4 line-clamp-3 text-base text-fg/75 sm:text-lg">{g.shortDescription}</p>
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            <span className="flex items-center gap-1.5"><Gauge size={15} style={{ color: accent }} /> {difficultyLabel[g.difficulty]}</span>
            {g.multiplayer && <span className="flex items-center gap-1.5"><Users size={15} className="text-cyan" /> Live multiplayer</span>}
            {g.playCount > 0 && <span className="flex items-center gap-1.5"><Play size={13} className="text-success" fill="currentColor" /> {formatNumber(g.playCount)} plays</span>}
          </div>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href={`/play/${g.slug}`} className="group inline-flex h-12 items-center gap-2 rounded-xl px-6 font-semibold text-white shadow-xl transition-transform hover:-translate-y-0.5 active:translate-y-0"
              style={{ background: `linear-gradient(135deg, #805CFF, ${accent === "#805CFF" ? "#00D4FF" : accent})`, boxShadow: `0 12px 34px -10px ${accent}` }}>
              <Play size={18} fill="currentColor" className="transition-transform group-hover:scale-110" /> Play now
            </Link>
            <Link href={`/games/${g.slug}`} className="inline-flex h-12 items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-5 font-semibold backdrop-blur transition-colors hover:border-white/30 hover:bg-white/10">
              <Info size={18} /> Details
            </Link>
          </div>
        </div>

        <Link key={`art-${g.slug}`} href={`/play/${g.slug}`} aria-label={`Play ${g.title}`} className="group relative hidden animate-zoom md:block">
          <div className="absolute -inset-6 rounded-[2rem] opacity-60 blur-3xl transition-opacity group-hover:opacity-90" style={{ background: accent }} aria-hidden />
          <div className="relative aspect-[16/10] overflow-hidden rounded-2xl border border-white/15 shadow-2xl ring-1 ring-black/40 transition-transform duration-500 group-hover:scale-[1.02]">
            {g.thumbnailUrl && <Image src={g.thumbnailUrl} alt="" fill unoptimized className="object-cover" />}
            <div className="absolute inset-0 bg-gradient-to-t from-black/50 via-transparent to-transparent" />
            <span className="absolute bottom-4 right-4 grid h-14 w-14 place-items-center rounded-full bg-white/15 text-white ring-1 ring-white/30 backdrop-blur-md transition-transform group-hover:scale-110"><Play size={24} fill="currentColor" /></span>
          </div>
        </Link>
      </div>

      {/* Selector */}
      {n > 1 && (
        <div className="relative flex items-center gap-3 px-5 pb-6 sm:px-10 lg:px-14">
          <div className="flex min-w-0 flex-1 gap-2 overflow-x-auto pb-1 [scrollbar-width:none]" role="tablist" aria-label="Choose featured game">
            {slides.map((s, k) => (
              <button key={s.slug} role="tab" aria-selected={k === i} aria-label={s.title} onClick={() => setI(k)}
                className={cn("group relative flex w-44 shrink-0 items-center gap-2.5 overflow-hidden rounded-xl border p-1.5 pr-3 text-left transition-all",
                  k === i ? "border-white/25 bg-white/10" : "border-white/[0.06] bg-black/20 opacity-70 hover:opacity-100")}>
                {s.thumbnailUrl && <Image src={s.thumbnailUrl} alt="" width={48} height={30} unoptimized className="h-[30px] w-12 shrink-0 rounded-md object-cover" />}
                <span className="truncate text-xs font-semibold">{s.title}</span>
                {k === i && <span key={`p-${i}-${paused}`} className={cn("absolute inset-x-0 bottom-0 h-0.5 origin-left bg-gradient-to-r from-violet to-cyan", !paused && "animate-[progress_7s_linear_both]")} aria-hidden />}
              </button>
            ))}
          </div>
          <div className="hidden gap-1.5 sm:flex">
            <button onClick={() => go(-1)} className="grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-white/5 text-fg/80 hover:bg-white/10 hover:text-fg" aria-label="Previous game"><ChevronLeft size={18} /></button>
            <button onClick={() => go(1)} className="grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-white/5 text-fg/80 hover:bg-white/10 hover:text-fg" aria-label="Next game"><ChevronRight size={18} /></button>
          </div>
        </div>
      )}
    </section>
  );
}
