import { PageShell, TableSkeleton, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell narrow>
      <TitleSkeleton />
      <div className="mb-5 flex flex-wrap gap-2">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-9 w-24 rounded-lg" />)}</div>
      <div className="mb-6 grid grid-cols-3 items-end gap-3">
        <div className="skeleton h-32 rounded-2xl" /><div className="skeleton h-40 rounded-2xl" /><div className="skeleton h-28 rounded-2xl" />
      </div>
      <TableSkeleton />
    </PageShell>
  );
}
