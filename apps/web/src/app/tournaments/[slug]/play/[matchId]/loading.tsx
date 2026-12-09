import { PageShell } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell narrow>
      <div className="mx-auto max-w-xl py-8"><div className="skeleton h-56 rounded-2xl" /></div>
    </PageShell>
  );
}
