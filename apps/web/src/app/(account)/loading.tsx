import { PanelsSkeleton } from "@/components/ui/skeletons";

/** Renders inside the account layout (its sidebar stays visible). */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" className="space-y-6">
      <span className="sr-only">Loading…</span>
      <div className="space-y-2"><div className="skeleton h-8 w-56 rounded-lg" /><div className="skeleton h-4 w-80 max-w-full rounded" /></div>
      <PanelsSkeleton />
      <div className="grid gap-6 lg:grid-cols-2"><div className="skeleton h-72 rounded-2xl" /><div className="skeleton h-72 rounded-2xl" /></div>
    </div>
  );
}
