"use client";
import { useEffect, useState } from "react";
import { cn } from "@/lib/format";

/**
 * Counts down the current turn. `endsAt` is a local timestamp (received time +
 * the server's remaining milliseconds), so client clock skew doesn't matter.
 */
export function useCountdown(endsAt: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [endsAt]);
  return endsAt ? Math.max(0, endsAt - now) : null;
}

/** Thin progress bar + seconds label shown on the active player's card. */
export function TurnTimer({ endsAt, totalMs, className }: { endsAt: number | null; totalMs: number | null; className?: string }) {
  const left = useCountdown(endsAt);
  if (left === null || !totalMs) return null;
  const secs = Math.ceil(left / 1000);
  const frac = Math.min(1, left / totalMs);
  const urgent = left <= Math.min(10_000, totalMs * 0.25);
  return (
    <div className={cn("flex items-center gap-2", className)} role="timer" aria-label={`${secs} seconds left`}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
        <div className={cn("h-full rounded-full transition-[width] duration-300 ease-linear", urgent ? "bg-danger" : "bg-gradient-to-r from-violet to-cyan")} style={{ width: `${frac * 100}%` }} />
      </div>
      <span className={cn("w-10 text-right font-gaming text-sm font-bold tabular-nums", urgent ? "text-danger" : "text-fg/80")}>
        {secs >= 60 ? `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}` : `${secs}s`}
      </span>
    </div>
  );
}
