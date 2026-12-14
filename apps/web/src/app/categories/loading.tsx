import { PageShell, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="pt-2"><TitleSkeleton /></div>
      <div className="mb-6 flex gap-6 border-b border-line pb-3">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-5 w-20 rounded" />)}</div>
      <div className="grid gap-x-10 border-t border-line md:grid-cols-2">
        {Array.from({ length: 10 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 border-b border-line py-4">
            <div className="flex-1 space-y-2"><div className="skeleton h-6 w-40 rounded" /><div className="skeleton h-4 w-3/4 rounded" /></div>
            <div className="skeleton h-12 w-[76px] rounded" />
          </div>
        ))}
      </div>
    </PageShell>
  );
}
