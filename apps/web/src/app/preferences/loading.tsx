import { PageShell, TitleSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell narrow>
      <div className="mx-auto max-w-3xl">
        <TitleSkeleton withIcon={false} />
        <div className="space-y-6">
          {[64, 44, 52, 28, 32].map((h, i) => <div key={i} className="skeleton rounded-[var(--radius-card)]" style={{ height: `${h * 4}px` }} />)}
        </div>
      </div>
    </PageShell>
  );
}
