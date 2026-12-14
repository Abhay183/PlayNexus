import { TableSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <div className="mb-6 flex items-end justify-between gap-3"><div className="space-y-2"><div className="skeleton h-8 w-48 rounded-md" /><div className="skeleton h-4 w-96 max-w-[70vw] rounded-md" /></div><div className="skeleton h-10 w-48 rounded-md" /></div>
      <div className="skeleton mb-6 h-40 rounded-md" />
      <TableSkeleton rows={4} />
    </div>
  );
}
