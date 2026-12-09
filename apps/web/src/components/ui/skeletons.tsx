import { cn } from "@/lib/format";
import { GameCardSkeleton } from "@/components/games/game-card";

/** Route-level loading skeletons. Shapes mirror the real pages so nothing jumps when content arrives. */

const Bone = ({ className }: { className?: string }) => <div className={cn("skeleton rounded-lg", className)} />;

export function PageShell({ children, narrow = false }: { children: React.ReactNode; narrow?: boolean }) {
  return (
    <div className={cn("mx-auto px-4 py-8 sm:px-6", narrow ? "max-w-5xl" : "max-w-[1400px]")} role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading…</span>
      {children}
    </div>
  );
}

export function TitleSkeleton({ withIcon = true }: { withIcon?: boolean }) {
  return (
    <div className="mb-6 flex items-center gap-3">
      {withIcon && <Bone className="h-11 w-11 rounded-xl" />}
      <div className="space-y-2"><Bone className="h-7 w-56" /><Bone className="h-4 w-80 max-w-[60vw]" /></div>
    </div>
  );
}

export function GridSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
      {Array.from({ length: count }, (_, i) => <GameCardSkeleton key={i} />)}
    </div>
  );
}

export function RailSkeleton({ count = 5 }: { count?: number }) {
  return (
    <section className="mb-10">
      <div className="mb-4 flex items-center gap-3"><Bone className="h-9 w-9 rounded-xl" /><Bone className="h-6 w-44" /></div>
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: count }, (_, i) => <div key={i} className="w-[260px] shrink-0 sm:w-[280px]"><GameCardSkeleton /></div>)}
      </div>
    </section>
  );
}

export function HeroSkeleton() {
  return (
    <div className="-mx-4 mb-8 overflow-hidden border-white/[0.07] bg-bg-2/60 px-5 pb-6 pt-10 sm:mx-0 sm:mt-6 sm:rounded-3xl sm:border sm:px-10 md:pt-14 lg:px-14">
      <div className="grid items-center gap-8 md:grid-cols-[1.05fr_1fr]">
        <div className="space-y-4">
          <div className="flex gap-2"><Bone className="h-6 w-28 rounded-full" /><Bone className="h-6 w-20 rounded-full" /></div>
          <Bone className="h-12 w-4/5 sm:h-14" />
          <Bone className="h-4 w-full max-w-md" /><Bone className="h-4 w-2/3 max-w-sm" />
          <div className="flex gap-3 pt-3"><Bone className="h-12 w-36 rounded-xl" /><Bone className="h-12 w-28 rounded-xl" /></div>
        </div>
        <Bone className="hidden aspect-[16/10] rounded-2xl md:block" />
      </div>
      <div className="mt-8 flex gap-2 overflow-hidden">{Array.from({ length: 5 }, (_, i) => <Bone key={i} className="h-[42px] w-44 shrink-0 rounded-xl" />)}</div>
    </div>
  );
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-2xl border border-white/[0.07] bg-card/60">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-white/[0.05] px-4 py-3 last:border-0">
          <Bone className="h-5 w-6" /><Bone className="h-9 w-9 rounded-full" />
          <div className="flex-1 space-y-1.5"><Bone className="h-4 w-40 max-w-[50%]" /><Bone className="h-3 w-24" /></div>
          <Bone className="h-5 w-16" />
        </div>
      ))}
    </div>
  );
}

export function PanelsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-3 rounded-2xl border border-white/[0.07] bg-card/60 p-4">
          <Bone className="h-4 w-1/2" /><Bone className="h-8 w-2/3" /><Bone className="h-3 w-full" />
        </div>
      ))}
    </div>
  );
}
