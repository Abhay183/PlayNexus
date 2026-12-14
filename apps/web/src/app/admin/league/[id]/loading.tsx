export default function Loading() {
  return (
    <div role="status" aria-live="polite" aria-busy="true" className="space-y-4">
      <span className="sr-only">Loading…</span>
      <div className="skeleton h-5 w-32 rounded-md" />
      <div className="flex flex-wrap items-end justify-between gap-3"><div className="skeleton h-9 w-72 max-w-full rounded-md" /><div className="skeleton h-10 w-64 rounded-md" /></div>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]"><div className="skeleton h-[520px] rounded-md" /><div className="skeleton h-64 rounded-md" /></div>
    </div>
  );
}
