import { GridSkeleton, PageShell } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="skeleton mb-4 h-4 w-40 rounded" />
      <div className="mb-10 space-y-3 border-b border-line pb-8"><div className="skeleton h-14 w-72 rounded" /><div className="skeleton h-5 w-full max-w-xl rounded" /><div className="skeleton h-4 w-40 rounded" /></div>
      <div className="skeleton mb-4 h-7 w-32 rounded" />
      <GridSkeleton count={10} />
    </PageShell>
  );
}
