import { PageShell } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <PageShell>
      <div className="skeleton mb-10 h-56 rounded-3xl" />
      <div className="mb-4 flex items-center gap-3"><div className="skeleton h-9 w-9 rounded-xl" /><div className="skeleton h-6 w-44 rounded-lg" /></div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-64 rounded-2xl" />)}
      </div>
    </PageShell>
  );
}
