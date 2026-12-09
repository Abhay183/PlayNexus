import { PanelsSkeleton, TableSkeleton, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <div className="py-8" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <TitleSkeleton withIcon={false} />
      <div className="mb-5 flex gap-2">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-9 w-28 rounded-lg" />)}</div>
      <PanelsSkeleton count={4} />
      <div className="mt-6"><TableSkeleton rows={10} /></div>
    </div>
  );
}
