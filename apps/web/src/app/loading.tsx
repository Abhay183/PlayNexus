import { HeroSkeleton, RailSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8" role="status" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <HeroSkeleton />
      <RailSkeleton count={6} />
      <RailSkeleton count={6} />
    </div>
  );
}
