import Image from "next/image";
import Link from "next/link";
import { ArrowRight, Brain, Play } from "lucide-react";
import type { GameCard } from "@/lib/types";
import { Mascot } from "@/components/ui/mascot";

const TOPICS = [
  { slug: "logic", label: "Logic" },
  { slug: "brain", label: "Brain" },
  { slug: "educational", label: "Knowledge" },
  { slug: "word", label: "Word" },
  { slug: "puzzle", label: "Puzzle" },
];

/** Spotlight band for logic, knowledge, word and puzzle games. Newest first; only real catalogue entries. */
export function BrainZone({ games }: { games: GameCard[] }) {
  if (games.length < 3) return null;
  // Games whose main category is a brain genre lead; tag-only matches (e.g. a sports game tagged "puzzle") go last.
  const core = (g: GameCard) => (TOPICS.some((t) => t.slug === g.category?.slug) ? 1 : 0);
  const sorted = [...games].sort((a, b) => core(b) - core(a) || +new Date(b.createdAt) - +new Date(a.createdAt));
  const [lead, ...rest] = sorted;
  const counts = TOPICS.map((t) => ({ ...t, n: games.filter((g) => g.categories.some((c) => c.slug === t.slug)).length })).filter((t) => t.n > 0);
  return (
    <section aria-labelledby="brain-zone" className="relative mb-12 overflow-hidden rounded-3xl border border-white/[0.08] p-5 sm:p-8"
      style={{ background: "radial-gradient(80% 120% at 100% 0%, #805CFF33, transparent 55%), radial-gradient(70% 120% at 0% 100%, #FFB5471a, transparent 60%), #10142a" }}>
      <div className="pointer-events-none absolute inset-0 opacity-[0.05] [background-image:radial-gradient(#fff_1px,transparent_1px)] [background-size:22px_22px]" aria-hidden />
      <div className="relative mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-4">
          <Mascot pose="play" size={86} className="hidden shrink-0 sm:block" float={false} />
          <div>
            <p className="mb-1 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-violet-soft"><Brain size={14} /> Brain Zone</p>
            <h2 id="brain-zone" className="font-display text-2xl font-bold tracking-tight sm:text-3xl">Logic, knowledge &amp; word games</h2>
            <p className="mt-1 text-sm text-muted">Train your thinking: quizzes that teach, puzzles that click, and patterns to crack.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {counts.map((t) => (
            <Link key={t.slug} href={`/categories/${t.slug}`} className="rounded-full border border-white/12 bg-white/5 px-3 py-1.5 text-xs font-semibold text-fg/85 transition-colors hover:border-white/30 hover:text-fg">
              {t.label} <span className="text-muted">{t.n}</span>
            </Link>
          ))}
          <Link href="/categories/logic" className="inline-flex items-center gap-1.5 rounded-full bg-violet px-3.5 py-1.5 text-xs font-bold text-white hover:bg-violet-soft">All <ArrowRight size={14} /></Link>
        </div>
      </div>
      <div className="relative grid gap-4 lg:grid-cols-[1.3fr_2fr]">
        <Link href={`/play/${lead.slug}`} className="group relative min-h-64 overflow-hidden rounded-2xl border border-white/10">
          {lead.thumbnailUrl && <Image src={lead.thumbnailUrl} alt="" fill unoptimized className="object-cover transition-transform duration-500 group-hover:scale-105" />}
          <div className="absolute inset-0 bg-gradient-to-t from-black/95 via-black/60 via-45% to-transparent" />
          <div className="absolute inset-x-0 bottom-0 p-5">
            <p className="text-xs font-semibold uppercase tracking-wider" style={{ color: lead.accentColor }}>{lead.category?.name ?? "Brain"}</p>
            <h3 className="font-display text-2xl font-bold">{lead.title}</h3>
            <p className="mt-1 line-clamp-2 text-sm text-fg/75">{lead.shortDescription}</p>
            <span className="mt-3 inline-flex items-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-bold text-bg transition-transform group-hover:-translate-y-0.5"><Play size={15} fill="currentColor" /> Play now</span>
          </div>
        </Link>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-4">
          {rest.slice(0, 8).map((g, i) => (
            <Link key={g.slug} href={`/play/${g.slug}`} className={`group overflow-hidden rounded-xl border border-white/[0.08] bg-black/20 transition-all hover:-translate-y-1 hover:border-white/25 ${i >= 6 ? "hidden xl:block" : ""}`}>
              <div className="relative aspect-[16/10] overflow-hidden">
                {g.thumbnailUrl && <Image src={g.thumbnailUrl} alt="" fill unoptimized className="object-cover transition-transform duration-500 group-hover:scale-105" />}
                <span className="absolute inset-0 grid place-items-center bg-black/40 opacity-0 transition-opacity group-hover:opacity-100"><Play size={26} fill="currentColor" /></span>
              </div>
              <div className="p-2.5">
                <p className="truncate text-sm font-semibold">{g.title}</p>
                <p className="truncate text-xs text-muted">{g.category?.name ?? "Brain"}</p>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
