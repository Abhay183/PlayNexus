import { PageShell } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="skeleton mb-4 h-4 w-48 rounded" />
      <div className="mb-8 space-y-3 border-b border-line pb-8"><div className="skeleton h-5 w-56 rounded" /><div className="skeleton h-12 w-2/3 rounded" /><div className="skeleton h-4 w-full max-w-xl rounded" /></div>
      <div className="skeleton mb-8 h-11 w-36 rounded" />
      <div className="skeleton mb-3 h-7 w-28 rounded" />
      <div className="mb-10 flex gap-6 overflow-hidden">
        {[4, 2, 1].map((n, c) => (
          <div key={c} className="flex w-[220px] shrink-0 flex-col justify-around gap-4" style={{ height: 4 * 112 }}>
            {Array.from({ length: n }, (_, i) => <div key={i} className="skeleton h-[84px] rounded-md" />)}
          </div>
        ))}
      </div>
    </PageShell>
  );
}
