import { PageShell, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="pt-2"><TitleSkeleton /></div>
      <div className="mb-8 grid grid-cols-2 gap-6 border-y border-line py-5 sm:grid-cols-3">{Array.from({ length: 3 }, (_, i) => <div key={i} className="space-y-2"><div className="skeleton h-3 w-24 rounded" /><div className="skeleton h-9 w-12 rounded" /></div>)}</div>
      <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="divide-y divide-line border-y border-line">{Array.from({ length: 4 }, (_, i) => <div key={i} className="flex items-center gap-4 py-3"><div className="skeleton aspect-[16/10] w-28 rounded" /><div className="flex-1 space-y-2"><div className="skeleton h-4 w-40 rounded" /><div className="skeleton h-3 w-3/4 rounded" /></div></div>)}</div>
        <div className="skeleton h-80 rounded-md" />
      </div>
    </PageShell>
  );
}
