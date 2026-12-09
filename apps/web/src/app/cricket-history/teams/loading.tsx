import { TableSkeleton, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <div className="py-8" role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <TitleSkeleton withIcon={false} />
      <div className="skeleton mb-4 h-10 w-full max-w-md rounded-lg" />
      <TableSkeleton rows={12} />
    </div>
  );
}
