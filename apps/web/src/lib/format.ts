import { extendTailwindMerge } from "tailwind-merge";

/** tailwind-merge that knows our custom theme scales (globals.css @theme): `text-hero` is a size, not a colour. */
const twMerge = extendTailwindMerge({ extend: { theme: { text: ["hero"] } } });
export const formatNumber = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1).replace(/\.0$/, "")}M` : n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}K` : String(n);

/** Full number with thousands separators ("1,110"), for targets a player has to hit exactly. */
const EXACT = new Intl.NumberFormat("en-US");
export const formatExact = (n: number) => EXACT.format(n);

export function formatDuration(sec: number) {
  if (sec < 60) return `${sec}s`;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m ${sec % 60}s`;
}

export function timeAgo(iso: string | Date) {
  const d = typeof iso === "string" ? new Date(iso) : iso;
  const s = Math.floor((Date.now() - d.getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)}d ago`;
  return d.toLocaleDateString();
}

export const difficultyLabel = { EASY: "Easy", NORMAL: "Medium", HARD: "Hard" } as const;

/** Joins class names; later Tailwind classes win over conflicting earlier ones (e.g. a caller's `h-11` beats a default `h-10`). */
export function cn(...parts: (string | false | null | undefined)[]) {
  return twMerge(parts.filter(Boolean).join(" "));
}

export const siteUrl = () => process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
