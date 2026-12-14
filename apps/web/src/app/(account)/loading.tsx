import { PanelsSkeleton } from "@/components/ui/skeletons";

/** Renders inside the account layout (its sidebar stays visible). */
export default function Loading() {
  return (
    <div role="status" aria-busy="true" className="space-y-8">
      <span className="sr-only">Loading…</span>
      <div className="space-y-2"><div className="skeleton h-9 w-56 rounded" /><div className="skeleton h-4 w-80 max-w-full rounded" /></div>
      <PanelsSkeleton />
      <div className="skeleton h-64 rounded-md" />
    </div>
  );
}
