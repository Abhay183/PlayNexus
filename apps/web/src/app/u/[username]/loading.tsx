import { PageShell, PanelsSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell narrow>
      <div className="flex items-center gap-5 rounded-3xl border border-white/[0.07] bg-card/60 p-6">
        <div className="skeleton h-24 w-24 rounded-full" />
        <div className="flex-1 space-y-2.5"><div className="skeleton h-8 w-56 rounded-lg" /><div className="skeleton h-4 w-32 rounded" /><div className="skeleton h-2 w-64 max-w-full rounded-full" /></div>
      </div>
      <div className="mt-6"><PanelsSkeleton /></div>
      <div className="mt-6 grid gap-6 md:grid-cols-2"><div className="skeleton h-64 rounded-2xl" /><div className="skeleton h-64 rounded-2xl" /></div>
    </PageShell>
  );
}
