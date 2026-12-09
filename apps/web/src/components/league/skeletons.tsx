import { PageShell, TableSkeleton, TitleSkeleton } from "@/components/ui/skeletons";

const Bone = ({ className }: { className?: string }) => <div className={`skeleton rounded-lg ${className ?? ""}`} />;

/** NPL route skeletons – shapes mirror the real pages. */
export function HubSkeleton() {
  return (
    <PageShell>
      <Bone className="mb-8 h-64 rounded-3xl" />
      <div className="mb-4 flex items-center gap-3"><Bone className="h-9 w-9 rounded-xl" /><Bone className="h-6 w-44" /></div>
      <div className="mb-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Bone key={i} className="h-40 rounded-2xl" />)}</div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{Array.from({ length: 10 }, (_, i) => <Bone key={i} className="h-24 rounded-2xl" />)}</div>
    </PageShell>
  );
}

export function WizardSkeleton() {
  return (
    <PageShell>
      <TitleSkeleton />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 6 }, (_, i) => <Bone key={i} className="h-56 rounded-2xl" />)}</div>
    </PageShell>
  );
}

export function SeasonSkeleton() {
  return (
    <PageShell>
      <Bone className="mb-3 h-5 w-28" />
      <div className="mb-6 space-y-4 rounded-3xl border border-line p-4 sm:p-6">
        <div className="flex items-start gap-4"><Bone className="h-16 w-14 rounded-2xl sm:h-[88px] sm:w-[76px]" /><div className="flex-1 space-y-2"><Bone className="h-3 w-40" /><Bone className="h-8 w-64 max-w-full" /></div></div>
        <Bone className="h-3 w-full max-w-md" />
        <div className="grid grid-cols-2 gap-2 min-[480px]:grid-cols-3 md:flex">{Array.from({ length: 5 }, (_, i) => <Bone key={i} className="h-14 md:w-28" />)}</div>
      </div>
      <div className="mb-6 flex gap-4 overflow-hidden border-b border-line pb-3">{Array.from({ length: 6 }, (_, i) => <Bone key={i} className="h-5 w-24 shrink-0" />)}</div>
      <div className="grid gap-5 lg:grid-cols-[1.35fr_1fr]"><div className="space-y-4"><Bone className="h-64 rounded-2xl" /><Bone className="h-28 rounded-xl" /></div><TableSkeleton rows={6} /></div>
    </PageShell>
  );
}

export function MatchSkeleton() {
  return (
    <PageShell>
      <Bone className="mb-3 h-8 w-72" />
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-2"><Bone className="h-16 rounded-2xl" /><Bone className="aspect-[16/10] w-full rounded-2xl" /><Bone className="h-24 rounded-xl" /></div>
        <Bone className="h-80 rounded-2xl" />
      </div>
    </PageShell>
  );
}

export function HistorySkeleton() {
  return (
    <PageShell narrow>
      <TitleSkeleton />
      <div className="mb-6 grid gap-3 sm:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <Bone key={i} className="h-24 rounded-2xl" />)}</div>
      <TableSkeleton rows={5} />
    </PageShell>
  );
}
