import { PageShell } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="skeleton mb-8 h-56 rounded-3xl sm:h-64" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6 lg:gap-5">
        {Array.from({ length: 7 }, (_, i) => <div key={i} className={`skeleton h-[260px] rounded-3xl ${i < 2 || i > 4 ? "lg:col-span-3" : "lg:col-span-2"}`} />)}
      </div>
    </PageShell>
  );
}
