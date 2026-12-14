import { PageShell, TableSkeleton, TitleSkeleton } from "@/components/ui/skeletons";

const Bone = ({ className }: { className?: string }) => <div className={`skeleton rounded ${className ?? ""}`} />;

/** NPL route skeletons – shapes mirror the real pages. */
export function HubSkeleton() {
  return (
    <PageShell>
      <div className="mb-10 space-y-3 border-b border-line pb-10"><Bone className="h-4 w-40" /><Bone className="h-14 w-full max-w-md" /><Bone className="h-16 w-full max-w-xl" /><div className="flex gap-3 pt-3"><Bone className="h-11 w-40" /><Bone className="h-11 w-40" /></div></div>
      <Bone className="mb-4 h-7 w-44" />
      <Bone className="mb-10 h-20 rounded-md" />
      <TableSkeleton rows={6} />
    </PageShell>
  );
}

export function WizardSkeleton() {
  return (
    <PageShell>
      <TitleSkeleton />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Bone key={i} className="h-56 rounded-md" />)}</div>
    </PageShell>
  );
}

export function SeasonSkeleton() {
  return (
    <PageShell>
      <Bone className="mb-3 h-5 w-28" />
      <div className="mb-6 space-y-4 border-b border-line pb-5">
        <div className="flex items-start gap-4"><Bone className="h-16 w-14 rounded-md sm:h-[88px] sm:w-[76px]" /><div className="flex-1 space-y-2"><Bone className="h-3 w-40" /><Bone className="h-8 w-64 max-w-full" /></div></div>
        <Bone className="h-3 w-full max-w-md" />
        <div className="grid grid-cols-2 gap-2 min-[480px]:grid-cols-3 md:flex">{Array.from({ length: 5 }, (_, i) => <Bone key={i} className="h-14 md:w-28" />)}</div>
      </div>
      <div className="mb-6 flex gap-4 overflow-hidden border-b border-line pb-3">{Array.from({ length: 6 }, (_, i) => <Bone key={i} className="h-5 w-24 shrink-0" />)}</div>
      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]"><div className="space-y-4"><Bone className="h-64 rounded-md" /><Bone className="h-28 rounded-md" /></div><TableSkeleton rows={6} /></div>
    </PageShell>
  );
}

export function MatchSkeleton() {
  return (
    <PageShell>
      <Bone className="mb-3 h-8 w-72" />
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-2"><Bone className="h-16 rounded-md" /><Bone className="aspect-[16/10] w-full rounded-md" /><Bone className="h-24 rounded-md" /></div>
        <Bone className="h-80 rounded-md" />
      </div>
    </PageShell>
  );
}

export function HistorySkeleton() {
  return (
    <PageShell narrow>
      <TitleSkeleton />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Bone key={i} className="h-24 rounded-md" />)}</div>
      <TableSkeleton rows={5} />
    </PageShell>
  );
}
