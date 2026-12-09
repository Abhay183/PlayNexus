import { PanelsSkeleton } from "@/components/ui/skeletons";

export default function Loading() {
  return (
    <div className="mx-auto max-w-[1920px] px-2 py-2 sm:px-4 sm:py-3" role="status" aria-busy="true">
      <span className="sr-only">Loading game…</span>
      <div className="relative overflow-hidden rounded-3xl border border-white/[0.07] bg-bg-2" style={{ height: "max(417px, calc(100dvh - 83px))" }}>
        <div className="flex h-14 items-center gap-3 border-b border-white/[0.06] px-3">
          <div className="skeleton h-9 w-9 rounded-xl" /><div className="skeleton h-9 w-9 rounded-lg" /><div className="skeleton h-5 w-40 rounded" />
          <div className="ml-auto flex gap-2">{Array.from({ length: 4 }, (_, i) => <div key={i} className="skeleton h-9 w-9 rounded-lg" />)}</div>
        </div>
        <div className="absolute inset-0 top-14 grid place-items-center">
          <div className="flex flex-col items-center gap-4">
            <div className="h-14 w-14 animate-spin rounded-full border-4 border-violet/25 border-t-violet" />
            <p className="text-sm font-medium text-muted">Loading game…</p>
          </div>
        </div>
      </div>
      <div className="mt-4"><PanelsSkeleton /></div>
    </div>
  );
}
