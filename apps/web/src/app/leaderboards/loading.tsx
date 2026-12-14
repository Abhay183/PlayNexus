import { PageShell, TableSkeleton, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell narrow>
      <div className="pt-2"><TitleSkeleton /></div>
      <div className="mb-6 flex gap-6 border-b border-line pb-3">{Array.from({ length: 2 }, (_, i) => <div key={i} className="skeleton h-5 w-36 rounded" />)}</div>
      <div className="mb-5 grid grid-cols-3 gap-6">{Array.from({ length: 3 }, (_, i) => <div key={i} className="space-y-3 border-t-2 border-line pt-3"><div className="skeleton h-10 w-8 rounded" /><div className="skeleton h-4 w-24 rounded" /></div>)}</div>
      <TableSkeleton />
    </PageShell>
  );
}
