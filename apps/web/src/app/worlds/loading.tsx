import { PageShell, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="pt-2"><TitleSkeleton /></div>
      {Array.from({ length: 4 }, (_, i) => (
        <div key={i} className="grid gap-5 border-t border-line py-7 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] md:gap-10">
          <div className="space-y-3"><div className="skeleton h-8 w-48 rounded" /><div className="skeleton h-4 w-full max-w-sm rounded" /><div className="skeleton h-4 w-24 rounded" /></div>
          <div className="grid grid-cols-3 gap-3">{Array.from({ length: 3 }, (_, j) => <div key={j} className="skeleton aspect-[16/10] rounded" />)}</div>
        </div>
      ))}
    </PageShell>
  );
}
