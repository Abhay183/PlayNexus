import { PanelsSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <div className="mx-auto max-w-[1920px] px-[max(0.5rem,env(safe-area-inset-left))] py-2 sm:px-4 sm:py-3" role="status" aria-busy="true">
      <span className="sr-only">Loading game…</span>
      <div className="relative overflow-hidden rounded-md border border-line bg-bg-2" style={{ height: "max(417px, calc(100dvh - 83px))" }}>
        <div className="flex h-14 items-center gap-3 border-b border-line px-3">
          <div className="skeleton h-9 w-9 rounded" /><div className="skeleton h-9 w-9 rounded" /><div className="skeleton h-5 w-40 rounded" />
          <div className="ml-auto flex gap-2">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-9 w-9 rounded" />)}</div>
        </div>
        <div className="absolute inset-0 top-14 grid place-items-center">
          <div className="flex flex-col items-center gap-4">
            <div className="h-10 w-10 animate-spin rounded-full border-[3px] border-line-strong border-t-accent" />
            <p className="text-sm font-medium text-muted">Loading game…</p>
          </div>
        </div>
      </div>
      <div className="mt-4"><PanelsSkeleton /></div>
    </div>
  );
}
