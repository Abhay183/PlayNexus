"use client";
import { useEffect, useRef, useState } from "react";

/** Whether motion previews are allowed right now (site preferences, OS setting, data saver, touch). */
export function previewsAllowed() {
  if (typeof window === "undefined") return false;
  const h = document.documentElement.dataset;
  if (h.motion === "reduce" || h.bandwidth === "low" || h.effects === "reduced") return false;
  if (h.motion !== "full" && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return false;
  const c = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  return !c?.saveData;
}

/**
 * Gameplay preview for a card: after the pointer rests on the card for a moment, a muted clip of the game
 * fades in over the artwork. Nothing is downloaded until then. Fill the card's media box with it
 * (absolute inset-0). Hovering the nearest [data-preview-zone] ancestor (or the parent) starts it.
 */
export function HoverPreview({ src, delay = 450 }: { src: string; delay?: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [active, setActive] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const zone = ref.current?.closest<HTMLElement>("[data-preview-zone]") ?? ref.current?.parentElement;
    if (!zone) return;
    let timer = 0;
    const enter = () => { if (previewsAllowed()) timer = window.setTimeout(() => setActive(true), delay); };
    const leave = () => { window.clearTimeout(timer); setActive(false); setReady(false); };
    zone.addEventListener("pointerenter", enter);
    zone.addEventListener("pointerleave", leave);
    zone.addEventListener("focusout", leave);
    return () => {
      window.clearTimeout(timer);
      zone.removeEventListener("pointerenter", enter);
      zone.removeEventListener("pointerleave", leave);
      zone.removeEventListener("focusout", leave);
    };
  }, [delay]);

  return (
    <span ref={ref} aria-hidden className="pointer-events-none absolute inset-0 z-[1] block overflow-hidden">
      {active && (
        <video
          src={src}
          muted
          loop
          playsInline
          autoPlay
          preload="auto"
          onPlaying={() => setReady(true)}
          className={`h-full w-full origin-top scale-[1.14] object-cover object-top transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`}
        />
      )}
    </span>
  );
}
