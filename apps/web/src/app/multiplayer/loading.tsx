import { PageShell, PanelsSkeleton, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <TitleSkeleton />
      <div className="skeleton mb-6 h-44 rounded-3xl" />
      <PanelsSkeleton count={4} />
      <div className="mt-6 space-y-3">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-16 rounded-xl" />)}</div>
    </PageShell>
  );
}
