import { PageShell, RailSkeleton, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="pt-2"><TitleSkeleton /></div>
      <div className="mb-12 grid gap-6 lg:grid-cols-2">
        {Array.from({ length: 6 }, (_, r) => (
          <div key={r} className={`space-y-2.5 border-t border-line pt-4 ${r === 0 || r === 5 ? "lg:col-span-2" : ""}`}>
            <div className="skeleton h-4 w-28 rounded" />
            <div className="flex flex-wrap gap-2">{Array.from({ length: r === 0 ? 6 : 3 }, (_, i) => <div key={i} className="skeleton h-10 w-28 rounded" />)}</div>
          </div>
        ))}
      </div>
      <RailSkeleton />
    </PageShell>
  );
}
