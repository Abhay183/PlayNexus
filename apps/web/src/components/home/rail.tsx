"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/format";

/**
 * A store shelf: a titled, horizontally scrolling row with previous/next buttons (desktop) and swipe +
 * scroll-snap (touch). Children are the items; each should be a fixed-width element.
 */
export function Rail({ id, title, subtitle, href, linkLabel = "See all", children }: {
  id: string; title: string; subtitle?: ReactNode; href?: string; linkLabel?: string; children: ReactNode;
}) {
  const scroller = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    setEdge({ start: el.scrollLeft < 4, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 4 });
  }, []);

  useEffect(() => {
    measure();
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [measure]);

  const page = (dir: 1 | -1) => {
    const el = scroller.current;
    if (el) el.scrollBy({ left: dir * el.clientWidth * 0.9, behavior: "smooth" });
  };

  const arrow = "grid h-9 w-9 place-items-center rounded-lg border border-line bg-card text-muted transition-colors hover:border-line-strong hover:text-fg disabled:pointer-events-none disabled:opacity-35";
  return (
    <section aria-labelledby={id} className="mb-16">
      <div className="mb-5 flex items-end justify-between gap-4 border-b border-line pb-3">
        <div className="min-w-0">
          <h2 id={id} className="font-display text-[1.375rem] font-semibold leading-tight tracking-[-0.015em] sm:text-2xl">{title}</h2>
          {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {href && <Link href={href} className="mr-1 text-sm font-semibold text-muted transition-colors hover:text-fg">{linkLabel}</Link>}
          <span className="hidden gap-1.5 pointer-fine:flex">
            <button type="button" className={arrow} onClick={() => page(-1)} disabled={edge.start} aria-label={`Scroll ${title} back`}><ChevronLeft size={18} /></button>
            <button type="button" className={arrow} onClick={() => page(1)} disabled={edge.end} aria-label={`Scroll ${title} forward`}><ChevronRight size={18} /></button>
          </span>
        </div>
      </div>
      <ul ref={scroller} onScroll={measure}
        className={cn("no-scrollbar -mx-4 grid snap-x snap-mandatory auto-cols-[minmax(15rem,72%)] grid-flow-col gap-5 overflow-x-auto scroll-px-4 px-4 pb-2 pt-1",
          "sm:-mx-6 sm:auto-cols-[minmax(15rem,40%)] sm:scroll-px-6 sm:px-6 lg:mx-0 lg:auto-cols-[calc((100%-3.75rem)/4)] lg:scroll-px-0 lg:px-0")}>
        {children}
      </ul>
    </section>
  );
}
