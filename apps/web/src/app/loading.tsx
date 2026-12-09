import { HeroSkeleton, RailSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <div className="mx-auto max-w-[1400px] px-4 sm:px-6" role="status" aria-busy="true">
      <span className="sr-only">Loading…</span>
      <HeroSkeleton />
      <RailSkeleton />
      <RailSkeleton />
    </div>
  );
}
