import { cn } from "@/lib/format";
import type { MascotPose } from "./mascot";

/**
 * Small hand-drawn style spot illustrations for empty / error / celebration states. Ink outlines with flat
 * toy-colour fills, slightly uneven on purpose. Original artwork, pure SVG, decorative (aria-hidden).
 *
 * kind (re-uses the old mascot pose names so existing call sites keep working):
 *  play / wave → a game pad · lost → a folded map · oops → an unplugged cable · sleep → a moon · cheer → a trophy
 */
export function EmptyDoodle({ kind = "play", className }: { kind?: MascotPose; className?: string }) {
  const ink = "var(--color-fg)";
  const common = { fill: "none", stroke: ink, strokeWidth: 3, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <svg viewBox="0 0 64 64" className={cn("shrink-0", className)} aria-hidden>
      {kind === "lost" ? (
        <g>
          <path d="M8 16 L22 11 L42 17 L56 12 L56 49 L42 54 L22 48 L8 53 Z" {...common} fill="#dbeeff" />
          <path d="M22 11 L22 48 M42 17 L42 54" {...common} />
          <path d="M14 38 C20 30 27 40 33 31 S46 26 50 21" {...common} strokeDasharray="1 6" />
          <path d="M46 34 l6 6 M52 34 l-6 6" {...common} stroke="#ff6b4a" />
        </g>
      ) : kind === "oops" ? (
        <g>
          <rect x="6" y="22" width="20" height="20" rx="5" {...common} fill="#ffe2d9" />
          <path d="M26 28 h6 M26 36 h6" {...common} />
          <path d="M58 32 C50 32 50 46 40 46" {...common} />
          <rect x="34" y="40" width="10" height="12" rx="3" {...common} fill="#fff1c7" transform="rotate(-18 39 46)" />
          <path d="M33 18 l3 5 M40 14 l0 6 M47 18 l-3 5" {...common} stroke="#ff6b4a" />
        </g>
      ) : kind === "sleep" ? (
        <g>
          <path d="M40 10 A22 22 0 1 0 54 44 A18 18 0 0 1 40 10 Z" {...common} fill="#fff1c7" />
          <path d="M44 22 h8 l-8 9 h8" {...common} strokeWidth={2.5} />
          <circle cx="14" cy="14" r="1.8" fill={ink} />
          <circle cx="56" cy="56" r="1.8" fill={ink} />
        </g>
      ) : kind === "cheer" ? (
        <g>
          <path d="M20 10 h24 v12 a12 12 0 0 1 -24 0 Z" {...common} fill="#ffc83d" />
          <path d="M20 14 h-6 a6 6 0 0 0 6 10 M44 14 h6 a6 6 0 0 1 -6 10" {...common} />
          <path d="M32 34 v8 M24 52 h16 l-2 -10 h-12 Z" {...common} fill="#ffc83d" />
          <path d="M8 8 l3 3 M56 8 l-3 3 M6 30 h4 M54 30 h4" {...common} stroke="#5b3df5" />
        </g>
      ) : (
        <g>
          <path d="M14 22 C6 22 4 40 7 47 C9 53 16 52 20 46 L24 41 H40 L44 46 C48 52 55 53 57 47 C60 40 58 22 50 22 Z" {...common} fill="#e9e3ff" />
          <path d="M17 30 v8 M13 34 h8" {...common} />
          <circle cx="45" cy="31" r="2.4" fill="#ff6b4a" stroke={ink} strokeWidth={2} />
          <circle cx="50" cy="37" r="2.4" fill="#16b98a" stroke={ink} strokeWidth={2} />
          <path d="M28 12 C30 8 34 8 36 12" {...common} stroke="#5b3df5" />
        </g>
      )}
    </svg>
  );
}
