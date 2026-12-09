import { PageShell } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="skeleton mb-4 h-4 w-64 rounded" />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <div className="skeleton aspect-[16/10] rounded-2xl" />
        <div className="space-y-4">
          <div className="flex gap-2"><div className="skeleton h-6 w-20 rounded-full" /><div className="skeleton h-6 w-16 rounded-full" /></div>
          <div className="skeleton h-10 w-3/4 rounded-lg" />
          <div className="skeleton h-4 w-1/2 rounded" />
          <div className="space-y-2 pt-2">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-4 rounded" style={{ width: `${95 - i * 12}%` }} />)}</div>
          <div className="flex gap-2 pt-3"><div className="skeleton h-12 w-36 rounded-xl" /><div className="skeleton h-12 w-12 rounded-xl" /><div className="skeleton h-12 w-12 rounded-xl" /></div>
        </div>
      </div>
      <div className="mt-10 grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-20 rounded-xl" />)}</div>
    </PageShell>
  );
}
