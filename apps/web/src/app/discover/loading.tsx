import { PageShell, RailSkeleton, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <TitleSkeleton />
      <div className="mb-10 space-y-5 rounded-3xl border border-white/[0.07] bg-card/50 p-5 sm:p-7">
        {Array.from({ length: 5 }, (_, r) => (
          <div key={r} className="space-y-2">
            <div className="skeleton h-4 w-40 rounded" />
            <div className="flex flex-wrap gap-2">{Array.from({ length: r === 0 ? 6 : 3 }, (_, i) => <div key={i} className="skeleton h-10 w-28 rounded-full" />)}</div>
          </div>
        ))}
      </div>
      <RailSkeleton />
      <RailSkeleton />
    </PageShell>
  );
}
