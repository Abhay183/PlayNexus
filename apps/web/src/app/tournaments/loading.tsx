import { PageShell, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell narrow>
      <div className="pt-2"><TitleSkeleton /></div>
      <div className="skeleton mb-4 h-7 w-48 rounded" />
      <div className="divide-y divide-line border-y border-line">
        {Array.from({ length: 4 }, (_, i) => (
          <div key={i} className="flex items-center gap-4 py-4"><div className="skeleton aspect-[16/10] w-[88px] rounded sm:w-[120px]" /><div className="flex-1 space-y-2"><div className="skeleton h-5 w-1/2 rounded" /><div className="skeleton h-4 w-1/3 rounded" /></div></div>
        ))}
      </div>
    </PageShell>
  );
}
