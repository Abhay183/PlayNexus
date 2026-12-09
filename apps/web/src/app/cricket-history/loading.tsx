import { PanelsSkeleton, TableSkeleton, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <div className="py-8" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <TitleSkeleton withIcon={false} />
      <PanelsSkeleton count={4} />
      <div className="mt-6"><TableSkeleton rows={8} /></div>
    </div>
  );
}
