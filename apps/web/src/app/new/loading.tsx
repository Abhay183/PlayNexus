import { GridSkeleton, PageShell, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <TitleSkeleton />
      <div className="mb-6 flex flex-wrap gap-2">{Array.from({ length: 6 }, (_, i) => <div key={i} className="skeleton h-9 w-24 rounded-full" />)}</div>
      <GridSkeleton count={15} />
    </PageShell>
  );
}
