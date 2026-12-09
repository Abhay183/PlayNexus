import { PageShell, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <TitleSkeleton />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 9 }, (_, i) => <div key={i} className="skeleton h-40 rounded-2xl" />)}
      </div>
    </PageShell>
  );
}
