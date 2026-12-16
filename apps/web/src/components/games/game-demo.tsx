"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import type { DemoVideo } from "@/lib/demo-videos";

/**
 * Game page media: a short "how to play" clip of real gameplay (captions are burned into the video).
 * - Muted, inline, looping; plays only while on screen and pauses when scrolled away or the tab is hidden.
 * - Reduced motion (OS setting or the site's own preference) or low-bandwidth mode: shows the poster with a
 *   play button and never autoplays. The clip downloads only once it's about to be seen (preload="none").
 */
export function GameDemo({ demo, slug, title }: { demo: DemoVideo; slug: string; title: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [userPaused, setUserPaused] = useState(false);

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const html = document.documentElement;
    const reduced = html.dataset.motion === "reduce" || (html.dataset.motion !== "full" && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const lowData = html.dataset.bandwidth === "low";
    if (reduced || lowData) return;
    let visible = false;
    const sync = () => {
      if (visible && !document.hidden && !userPaused) void v.play().catch(() => undefined);
      else v.pause();
    };
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting && e.intersectionRatio > 0.35; sync(); }, { threshold: [0, 0.35, 0.6] });
    io.observe(v);
    document.addEventListener("visibilitychange", sync);
    return () => { io.disconnect(); document.removeEventListener("visibilitychange", sync); };
  }, [userPaused]);

  const toggle = () => {
    const v = ref.current;
    if (!v) return;
    if (v.paused) { setUserPaused(false); void v.play().catch(() => undefined); }
    else { setUserPaused(true); v.pause(); }
  };

  return (
    <figure className="overflow-hidden rounded-2xl border border-line bg-card">
      <div className="relative aspect-[16/10] overflow-hidden bg-[#111214]">
        {/* Portrait or square clips: a soft, blurred copy of the poster fills the sides instead of flat bars. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={demo.poster} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-2xl" />
        <video
          ref={ref}
          className="relative block h-full w-full object-contain"
          src={demo.src}
          poster={demo.poster}
          width={demo.width}
          height={demo.height}
          muted
          loop
          playsInline
          preload="none"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          aria-label={`How to play ${title}: gameplay demo`}
        />
      </div>
      <figcaption className="flex items-center gap-3 px-3 py-2.5">
        <button type="button" onClick={toggle} aria-label={playing ? "Pause demo" : "Play demo"}
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-line-strong bg-card text-fg transition-colors hover:border-fg/30 pointer-coarse:h-11 pointer-coarse:w-11">
          {playing ? <Pause size={16} fill="currentColor" aria-hidden /> : <Play size={16} fill="currentColor" aria-hidden />}
        </button>
        <span className="min-w-0 flex-1 text-sm">
          <span className="block font-bold leading-tight">How to play</span>
          <span className="block truncate text-xs text-muted">{Math.round(demo.durationSec)}-second demo of real gameplay</span>
        </span>
        <Link href={`/play/${slug}`}
          className="inline-flex h-10 shrink-0 items-center gap-2 rounded-lg bg-accent px-4 text-sm font-semibold text-accent-ink transition-colors hover:bg-accent-hover active:translate-y-[2px] pointer-coarse:h-11">
          <Play size={15} fill="currentColor" aria-hidden /> Play<span className="hidden sm:inline"> {title}</span>
        </Link>
      </figcaption>
    </figure>
  );
}
