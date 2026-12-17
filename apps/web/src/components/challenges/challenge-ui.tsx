"use client";
import { useSyncExternalStore } from "react";
import type { ChallengeTier } from "@/lib/types";
import { cn } from "@/lib/format";

/** Tier colours: mint / sun / danger, the same three the rest of the site uses for easy / medium / hard. */
export const TIER: Record<ChallengeTier, { label: string; chip: string; bar: string }> = {
  EASY: { label: "Easy", chip: "bg-mint-soft text-mint", bar: "bg-mint" },
  MEDIUM: { label: "Medium", chip: "bg-sun-soft text-sun", bar: "bg-sun" },
  HARD: { label: "Hard", chip: "bg-danger/12 text-danger", bar: "bg-danger" },
};
export const tierOf = (t?: ChallengeTier) => TIER[t ?? "MEDIUM"];

export function TierChip({ tier, className }: { tier?: ChallengeTier; className?: string }) {
  const t = tierOf(tier);
  return <span className={cn("inline-flex items-center rounded-md px-1.5 py-0.5 text-xs font-semibold", t.chip, className)}>{t.label}</span>;
}

/* One shared 1-second clock for every countdown on the page; null on the server and before hydration. */
const subscribe = (cb: () => void) => { const id = setInterval(cb, 1000); return () => clearInterval(id); };
const nowSec = () => Math.floor(Date.now() / 1000);
export function useNowSec(): number | null {
  return useSyncExternalStore(subscribe, nowSec, () => null);
}

/** "07:42:13" until `iso`, or null before the clock is running. */
export function useCountdown(iso?: string) {
  const now = useNowSec();
  if (now === null || !iso) return null;
  const left = Math.max(0, Math.floor(new Date(iso).getTime() / 1000) - now);
  const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60), s = left % 60;
  return [h, m, s].map((n) => String(n).padStart(2, "0")).join(":");
}

/** The UTC reset as a time on the player's own clock, e.g. "5:30 AM". Client-only. */
export function useLocalTime(iso?: string) {
  const now = useNowSec();
  if (now === null || !iso) return null;
  return new Date(iso).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}
