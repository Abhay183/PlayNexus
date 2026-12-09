/**
 * Original cricket-cap icon (inline SVG, drawn for PlayNexus) tinted with an award colour.
 * Used for the dataset's cap awards (defaults: "Run Leader Cap" orange, "Wicket Leader Cap" purple).
 */
import { cn } from "@/lib/format";
import type { CapAward } from "@/league/engine";

function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f))));
  return `#${ch.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export function CapIcon({ colour, size = 28, className, title }: { colour: string; size?: number; className?: string; title?: string }) {
  const c = /^#[0-9a-f]{6}$/i.test(colour) ? colour : "#805CFF";
  const dark = shade(c, -0.35), light = shade(c, 0.35);
  return (
    <svg viewBox="0 0 64 48" width={size} height={(size * 48) / 64} className={cn("shrink-0", className)} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      {/* peak */}
      <path d="M30 33c9-1 20 0 31 4 1 .4 1 1.6 0 2-11 3-24 3-33 0Z" fill={dark} />
      {/* crown */}
      <path d="M6 34C5 20 14 8 28 8s22 10 23 24c-7-2-14-2-21-1-9 1-17 2-24 3Z" fill={c} />
      {/* panel seams */}
      <path d="M28 8c-3 7-4 15-3 24M28 8c6 6 9 14 10 22M28 8c-8 5-13 14-15 24" fill="none" stroke={dark} strokeOpacity={0.55} strokeWidth={1.2} />
      {/* band + button + shine */}
      <path d="M6 34c8-1.5 16-2.6 24-3.2 7-.5 14-.3 21 1.2" fill="none" stroke={light} strokeWidth={2.2} strokeLinecap="round" />
      <circle cx="28" cy="8" r="2.4" fill={light} />
      <path d="M12 22c2-6 7-10 12-11" fill="none" stroke="#fff" strokeOpacity={0.35} strokeWidth={2} strokeLinecap="round" />
    </svg>
  );
}

function lum(hex: string) {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => { const x = v / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** The award colour lightened until it reads as text on dark cards (≥ 4.5:1 on #171D2E). */
export function capInk(colour: string): string {
  let c = /^#[0-9a-f]{6}$/i.test(colour) ? colour : "#B9A6FF";
  for (let i = 0; i < 8 && (lum(c) + 0.05) / (lum("#171D2E") + 0.05) < 4.5; i++) c = shade(c, 0.18);
  return c;
}

/** Cap icon + award name in the award's colour. */
export function CapTitle({ award, className, size = 22 }: { award: CapAward; className?: string; size?: number }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <CapIcon colour={award.colour} size={size} />
      <span style={{ color: capInk(award.colour) }}>{award.name}</span>
    </span>
  );
}
