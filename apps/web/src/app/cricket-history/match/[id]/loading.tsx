import { PanelsSkeleton, TableSkeleton, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <div className="py-8" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <TitleSkeleton withIcon={false} />
      <div className="mb-6 grid gap-4 md:grid-cols-[2fr_1fr]"><div className="skeleton h-32 rounded-2xl" /><div className="skeleton h-32 rounded-2xl" /></div>
      <div className="skeleton mb-6 h-72 rounded-2xl" />
      <PanelsSkeleton count={2} />
      <div className="mt-6"><TableSkeleton rows={11} /></div>
    </div>
  );
}
