import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/format";

/** Link-based pagination (crawlable, works without JS). */
export function Pagination({ page, totalPages, hrefFor }: { page: number; totalPages: number; hrefFor: (p: number) => string }) {
  if (totalPages <= 1) return null;
  const pages = Array.from({ length: totalPages }, (_, i) => i + 1).filter((p) => p === 1 || p === totalPages || Math.abs(p - page) <= 1);
  const item = "grid h-10 min-w-10 place-items-center rounded-full border border-line bg-card px-3 text-sm font-semibold tabular-nums transition-colors duration-150 hover:border-line-strong pointer-coarse:h-11 pointer-coarse:min-w-11";
  return (
    <nav className="mt-8 flex items-center justify-center gap-1.5" aria-label="Pagination">
      {page > 1 && <Link className={item} href={hrefFor(page - 1)} aria-label="Previous page"><ChevronLeft size={16} /></Link>}
      {pages.map((p, i) => (
        <span key={p} className="flex items-center gap-1.5">
          {i > 0 && pages[i - 1] !== p - 1 && <span className="px-1 text-muted">…</span>}
          <Link className={cn(item, p === page && "border-accent bg-accent text-accent-ink hover:border-accent")} href={hrefFor(p)} aria-current={p === page ? "page" : undefined}>{p}</Link>
        </span>
      ))}
      {page < totalPages && <Link className={item} href={hrefFor(page + 1)} aria-label="Next page"><ChevronRight size={16} /></Link>}
    </nav>
  );
}
