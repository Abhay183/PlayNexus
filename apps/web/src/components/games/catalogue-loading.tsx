import { GridSkeleton, PageShell, TitleSkeleton } from "@/components/ui/skeletons";

/** Shared loading state for the catalogue pages (title, tabs, filter row, grid). */
export function CatalogueLoading() {
  return (
    <PageShell>
      <div className="pt-2"><TitleSkeleton /></div>
      <div className="mb-6 flex gap-6 border-b border-line pb-3">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-5 w-20 rounded" />)}</div>
      <div className="mb-6 flex flex-wrap gap-2 border-b border-line pb-4"><div className="skeleton h-10 min-w-0 flex-1 basis-64 rounded" />{Array.from({ length: 3 }, (_, i) => <div key={i} className="skeleton h-10 w-36 rounded" />)}</div>
      <GridSkeleton count={15} />
    </PageShell>
  );
}
