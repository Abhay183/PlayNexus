"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Play, Users } from "lucide-react";

/**
 * Phones and tablets: once the page's own Play buttons (the element with `watchId`) scroll out of view, a slim bar
 * pinned above the bottom navigation keeps Play one tap away. Desktop has the sticky side panel instead (lg:hidden).
 */
export function StickyPlayBar({ watchId, slug, title, thumbnailUrl, singlePlayer, multiplayer }: {
  watchId: string; slug: string; title: string; thumbnailUrl: string | null; singlePlayer: boolean; multiplayer: boolean;
}) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const el = document.getElementById(watchId);
    if (!el || typeof IntersectionObserver === "undefined") return;
    // Shown only when the buttons are above the viewport (scrolled past), not before the visitor reaches them.
    const io = new IntersectionObserver(([e]) => setShow(!e.isIntersecting && e.boundingClientRect.top < 0));
    io.observe(el);
    return () => io.disconnect();
  }, [watchId]);
  if (!singlePlayer && !multiplayer) return null;
  return (
    <div
      aria-hidden={!show}
      inert={!show || undefined}
      className={`fixed inset-x-2 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 transition-[opacity,transform] duration-200 lg:hidden ${show ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-3 opacity-0"}`}
      data-testid="sticky-play"
    >
      <div className="mx-auto flex max-w-xl items-center gap-3 rounded-md border border-line-strong bg-bg-2/95 p-2 pl-2 shadow-(--shadow-float) backdrop-blur">
        {thumbnailUrl
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={thumbnailUrl} alt="" className="h-10 w-16 shrink-0 rounded object-cover" />
          : null}
        <span className="min-w-0 flex-1 truncate font-semibold">{title}</span>
        {singlePlayer ? (
          <Link href={`/play/${slug}`} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md bg-accent px-4 font-semibold text-accent-ink active:scale-[0.98]">
            <Play size={16} fill="currentColor" aria-hidden /> Play
          </Link>
        ) : (
          <Link href={`/multiplayer?game=${slug}`} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-md bg-accent px-4 font-semibold text-accent-ink active:scale-[0.98]">
            <Users size={16} aria-hidden /> Play online
          </Link>
        )}
      </div>
    </div>
  );
}
