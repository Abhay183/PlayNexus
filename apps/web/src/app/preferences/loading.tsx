import { PageShell, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell narrow>
      <div className="mx-auto max-w-4xl">
        <TitleSkeleton />
        <div className="space-y-8">
          {[64, 44, 52, 28, 32].map((h, i) => <div key={i} className="skeleton rounded-md" style={{ height: `${h * 4}px` }} />)}
        </div>
      </div>
    </PageShell>
  );
}
