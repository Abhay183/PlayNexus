import { PageShell, PanelsSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell narrow>
      <div className="flex flex-col gap-6 border-b border-line pb-8 sm:flex-row sm:items-end">
        <div className="skeleton h-24 w-24 rounded-full" />
        <div className="flex-1 space-y-2.5"><div className="skeleton h-10 w-56 rounded" /><div className="skeleton h-4 w-40 rounded" /></div>
      </div>
      <div className="mt-8"><PanelsSkeleton /></div>
      <div className="mt-8 grid gap-10 md:grid-cols-2"><div className="skeleton h-64 rounded-md" /><div className="skeleton h-64 rounded-md" /></div>
    </PageShell>
  );
}
