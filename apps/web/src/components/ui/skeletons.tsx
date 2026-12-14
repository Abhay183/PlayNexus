import { cn } from "@/lib/format";
import { GameCardSkeleton } from "./game-card";

/** Route-level loading skeletons. Shapes mirror the real pages so nothing jumps when content arrives. */

const Bone = ({ className }: { className?: string }) => <div className={cn("skeleton rounded", className)} />;

export function PageShell({ children, narrow = false }: { children: React.ReactNode; narrow?: boolean }) {
  return (
    <div className={cn("mx-auto px-4 py-8 sm:px-6 lg:px-8", narrow ? "max-w-5xl" : "max-w-7xl")} role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading…</span>
      {children}
    </div>
  );
}

/** `withIcon` is kept for compatibility; titles no longer carry an icon tile. */
export function TitleSkeleton(props: { withIcon?: boolean }) {
  void props;
  return (
    <div className="mb-6 space-y-2"><Bone className="h-9 w-56" /><Bone className="h-4 w-80 max-w-[60vw]" /></div>
  );
}

export function GridSkeleton({ count = 10 }: { count?: number }) {
  return (
    <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {Array.from({ length: count }, (_, i) => <GameCardSkeleton key={i} />)}
    </div>
  );
}

export function RailSkeleton({ count = 5 }: { count?: number }) {
  return (
    <section className="mb-12">
      <Bone className="mb-4 h-7 w-44" />
      <div className="flex gap-4 overflow-hidden">
        {Array.from({ length: count }, (_, i) => <div key={i} className="w-[240px] shrink-0 sm:w-[260px]"><GameCardSkeleton /></div>)}
      </div>
    </section>
  );
}

export function HeroSkeleton() {
  return (
    <div className="mb-12 grid gap-6 border-b border-line pb-10 pt-6 md:grid-cols-[1.4fr_1fr] md:items-end lg:pt-10">
      <Bone className="aspect-[16/10] w-full rounded-md" />
      <div className="space-y-4">
        <Bone className="h-4 w-28" />
        <Bone className="h-14 w-4/5" />
        <Bone className="h-4 w-full max-w-md" /><Bone className="h-4 w-2/3 max-w-sm" />
        <div className="flex gap-3 pt-3"><Bone className="h-12 w-32" /><Bone className="h-12 w-28" /></div>
      </div>
    </div>
  );
}

export function TableSkeleton({ rows = 8 }: { rows?: number }) {
  return (
    <div className="overflow-hidden rounded-md border border-line">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 border-b border-line px-4 py-3 last:border-0">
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
        <div key={i} className="space-y-3 rounded-md border border-line bg-card p-4">
          <Bone className="h-4 w-1/2" /><Bone className="h-8 w-2/3" /><Bone className="h-3 w-full" />
        </div>
      ))}
    </div>
  );
}
