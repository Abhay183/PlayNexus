import { PageShell } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="skeleton mb-6 mt-6 h-64 rounded-3xl" />
      <div className="skeleton mb-8 h-11 w-44 rounded-lg" />
      <div className="skeleton mb-3 h-6 w-32 rounded-lg" />
      <div className="mb-10 flex gap-6 overflow-hidden">
        {[4, 2, 1].map((n, c) => (
          <div key={c} className="flex w-[220px] shrink-0 flex-col justify-around gap-4" style={{ height: 4 * 112 }}>
            {Array.from({ length: n }, (_, i) => <div key={i} className="skeleton h-[84px] rounded-xl" />)}
          </div>
        ))}
      </div>
    </PageShell>
  );
}
