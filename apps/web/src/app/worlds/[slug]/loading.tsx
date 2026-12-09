import { GridSkeleton, PageShell } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="skeleton mb-3 h-4 w-40 rounded" />
      <div className="skeleton mb-10 h-72 rounded-3xl sm:h-80" />
      <div className="mb-4 flex items-center gap-3"><div className="skeleton h-9 w-9 rounded-xl" /><div className="skeleton h-6 w-52 rounded-lg" /></div>
      <div className="mb-12 grid gap-4 md:grid-cols-2 xl:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <div key={i} className="skeleton h-32 rounded-2xl" />)}</div>
      <GridSkeleton count={10} />
    </PageShell>
  );
}
