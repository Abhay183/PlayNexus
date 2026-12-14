import { PageShell } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="skeleton mb-4 h-4 w-56 rounded" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 border-b border-line pb-10 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:gap-10">
        <div className="skeleton aspect-[16/10] rounded-md" />
        <div className="space-y-4 lg:pt-2">
          <div className="skeleton h-4 w-40 rounded" />
          <div className="skeleton h-12 w-3/4 rounded" />
          <div className="skeleton h-4 w-1/2 rounded" />
          <div className="space-y-2 pt-2">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-4 rounded" style={{ width: `${95 - i * 12}%` }} />)}</div>
          <div className="flex gap-2 pt-3"><div className="skeleton h-12 w-28 rounded" /><div className="skeleton h-12 w-24 rounded" /><div className="skeleton h-12 w-24 rounded" /></div>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-6 py-8 sm:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="space-y-2"><div className="skeleton h-3 w-16 rounded" /><div className="skeleton h-9 w-20 rounded" /></div>)}</div>
    </PageShell>
  );
}
