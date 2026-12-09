import { useId } from "react";
import type { WorldDef } from "@/lib/worlds";
import { cn } from "@/lib/format";
import s from "./worlds.module.css";

/**
 * Original, hand-written SVG artwork for each Nexus World: layered gradients, a "far" backdrop
 * layer and a "near" motif layer that shift slightly with the pointer (see PortalTilt).
 * Purely decorative – always aria-hidden.
 */
export function WorldArt({ world, className, still = false }: { world: WorldDef; className?: string; still?: boolean }) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const { from, to, base } = world.colors;
  const id = (n: string) => `${n}-${uid}`;
  const a = (cls: string) => (still ? undefined : cls);
  return (
    <svg viewBox="0 0 400 240" preserveAspectRatio="xMidYMid slice" className={cn("h-full w-full", className)} aria-hidden focusable="false">
      <defs>
        <linearGradient id={id("bg")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={base} />
          <stop offset="1" stopColor="#090B14" />
        </linearGradient>
        <radialGradient id={id("g1")} cx="0.85" cy="0.1" r="0.75">
          <stop offset="0" stopColor={from} stopOpacity="0.75" />
          <stop offset="1" stopColor={from} stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id("g2")} cx="0.05" cy="1" r="0.8">
          <stop offset="0" stopColor={to} stopOpacity="0.55" />
          <stop offset="1" stopColor={to} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id("ln")} x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor={from} />
          <stop offset="1" stopColor={to} />
        </linearGradient>
        <pattern id={id("dots")} width="16" height="16" patternUnits="userSpaceOnUse">
          <circle cx="2" cy="2" r="1" fill="#fff" opacity="0.18" />
        </pattern>
      </defs>
      <rect width="400" height="240" fill={`url(#${id("bg")})`} />
      <rect width="400" height="240" fill={`url(#${id("g1")})`} />
      <rect width="400" height="240" fill={`url(#${id("g2")})`} />
      <g className={s.far}><rect width="420" height="260" x="-10" y="-10" fill={`url(#${id("dots")})`} opacity="0.5" /></g>
      <Motif world={world} line={`url(#${id("ln")})`} a={a} />
    </svg>
  );
}

function Motif({ world, line, a }: { world: WorldDef; line: string; a: (c: string) => string | undefined }) {
  const { from, to, accent } = world.colors;
  switch (world.motif) {
    case "velocity":
      return (
        <>
          <g className={s.far}>
            <circle cx="250" cy="118" r="46" fill={to} opacity="0.35" />
            <circle cx="250" cy="118" r="30" fill={from} opacity="0.55" />
            <path d="M0 132 L400 132" stroke={accent} strokeOpacity="0.5" />
          </g>
          <g className={s.near}>
            <path d="M250 132 L60 260 L440 260 Z" fill="#000" opacity="0.45" />
            <path d="M250 132 L120 260 M250 132 L380 260" stroke={line} strokeWidth="3" />
            {[150, 175, 200, 228].map((y, i) => <path key={y} d={`M${250 - (y - 132) * 0.12} ${y} L${250 - (y - 132) * 0.06} ${y + 10 + i * 3}`} stroke="#fff" strokeOpacity="0.7" strokeWidth={2 + i} />)}
            {[40, 70, 96, 190, 212].map((y, i) => (
              <rect key={y} className={a(s.streak)} style={{ animationDelay: `${i * -0.55}s` }} x={300 - i * 30} y={y} width={60 + i * 18} height="2" rx="1" fill={i % 2 ? from : accent} opacity="0.8" />
            ))}
          </g>
        </>
      );
    case "combat":
      return (
        <>
          <g className={s.far}>
            {Array.from({ length: 7 }, (_, i) => <path key={i} d={`M${i * 70 - 40} 260 L${i * 70 + 60} -20`} stroke={from} strokeOpacity="0.14" strokeWidth="14" />)}
          </g>
          <g className={s.near}>
            <g className={a(s.spin)}>
              <circle cx="280" cy="110" r="70" fill="none" stroke={line} strokeWidth="2" strokeDasharray="18 10" />
            </g>
            <circle cx="280" cy="110" r="44" fill="none" stroke={accent} strokeOpacity="0.8" strokeWidth="2" />
            <circle cx="280" cy="110" r="6" fill={accent} className={a(s.pulse)} />
            <path d="M280 30 v40 M280 150 v40 M200 110 h40 M320 110 h40" stroke={accent} strokeWidth="3" strokeLinecap="round" />
            <path d="M60 190 l40 -24 l40 24 l-40 24 Z" fill={to} opacity="0.5" />
            <path d="M92 60 l18 -10 l18 10 v20 l-18 10 l-18 -10 Z" fill="none" stroke={from} strokeWidth="2" opacity="0.8" />
          </g>
        </>
      );
    case "sports":
      return (
        <>
          <g className={s.far}>
            {[60, 150, 250, 340].map((x) => <circle key={x} cx={x} cy="18" r="16" fill="#fff" opacity="0.10" />)}
          </g>
          <g className={s.near}>
            <path d="M40 240 L120 120 L280 120 L360 240 Z" fill={from} opacity="0.22" />
            <path d="M40 240 L120 120 L280 120 L360 240 Z M200 120 L200 240" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="2" />
            <ellipse cx="200" cy="170" rx="48" ry="18" fill="none" stroke="#fff" strokeOpacity="0.55" strokeWidth="2" />
            <path d="M150 120 v18 h100 v-18" fill="none" stroke="#fff" strokeOpacity="0.4" strokeWidth="2" />
            <g className={a(s.bob)}>
              <circle cx="300" cy="78" r="18" fill={accent} />
              <path d="M282 78 h36 M300 60 v36 M288 64 q8 14 0 28 M312 64 q-8 14 0 28" stroke={world.colors.base} strokeWidth="1.8" fill="none" />
            </g>
            <path d="M200 160 Q250 60 300 78" fill="none" stroke={accent} strokeDasharray="4 6" strokeWidth="2" opacity="0.8" />
          </g>
        </>
      );
    case "mind": {
      const nodes = [[230, 60], [300, 40], [340, 110], [270, 130], [200, 120], [310, 190], [230, 200], [160, 70]];
      const edges = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 0], [3, 5], [5, 6], [6, 4], [0, 7], [7, 4], [1, 3]];
      return (
        <>
          <g className={s.far}>
            {Array.from({ length: 6 }, (_, i) => <rect key={i} x={20 + i * 22} y={150 + (i % 2) * 22} width="18" height="18" rx="3" fill={i % 3 ? "#fff" : to} opacity={i % 3 ? 0.08 : 0.4} />)}
          </g>
          <g className={s.near}>
            {edges.map(([p, q], i) => <line key={i} x1={nodes[p][0]} y1={nodes[p][1]} x2={nodes[q][0]} y2={nodes[q][1]} stroke={line} strokeWidth="1.6" opacity="0.75" />)}
            {nodes.map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={i % 3 === 0 ? 7 : 4.5} fill={i % 2 ? to : accent} className={i % 3 === 0 ? a(s.pulse) : undefined} style={{ animationDelay: `${i * -0.7}s` }} />
            ))}
          </g>
        </>
      );
    }
    case "tactics": {
      const tiles = [];
      for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) {
        const x = 250 + (c - r) * 22;
        const y = 100 + (c + r) * 12;
        tiles.push(<path key={`${r}-${c}`} d={`M${x} ${y} l22 12 l-22 12 l-22 -12 Z`} fill={(r + c) % 2 ? from : "#fff"} opacity={(r + c) % 2 ? 0.45 : 0.1} />);
      }
      return (
        <>
          <g className={s.far}>
            <path d="M30 240 V150 h14 v12 h12 v-12 h14 v12 h12 v-12 h14 V240 Z" fill={to} opacity="0.35" />
          </g>
          <g className={s.near}>
            {tiles}
            <g className={a(s.bob)}>
              <path d="M240 96 h20 l-3 -10 h-14 Z M243 86 v-26 h14 v26 M238 60 h24 v-10 h-5 v5 h-4 v-5 h-6 v5 h-4 v-5 h-5 Z" fill={accent} />
            </g>
            <circle cx="296" cy="128" r="8" fill={to} />
            <path d="M290 140 h12 l-2 -6 h-8 Z" fill={to} />
          </g>
        </>
      );
    }
    case "arcade":
      return (
        <>
          <g className={s.far}>
            {[[30, 30], [90, 70], [150, 22], [200, 90], [360, 30], [380, 150], [60, 200], [170, 180], [330, 210]].map(([x, y], i) => (
              <circle key={i} cx={x} cy={y} r={i % 3 ? 1.4 : 2.2} fill="#fff" className={a(s.twinkle)} style={{ animationDelay: `${i * -0.6}s` }} />
            ))}
          </g>
          <g className={s.near}>
            <circle cx="300" cy="80" r="44" fill={line} opacity="0.9" />
            <ellipse cx="300" cy="82" rx="82" ry="16" fill="none" stroke={accent} strokeWidth="3" opacity="0.85" transform="rotate(-14 300 82)" />
            <g className={a(s.bob)} fill={accent}>
              {/* Original blocky ship */}
              <rect x="76" y="60" width="8" height="8" /><rect x="68" y="68" width="24" height="8" />
              <rect x="60" y="76" width="40" height="8" /><rect x="60" y="84" width="8" height="8" /><rect x="92" y="84" width="8" height="8" />
            </g>
            <rect x="78" y="34" width="4" height="14" fill={to} className={a(s.twinkle)} />
          </g>
        </>
      );
    case "social":
      return (
        <>
          <g className={s.far}>
            {[40, 70, 100].map((r, i) => <circle key={r} cx="290" cy="80" r={r} fill="none" stroke={from} strokeOpacity={0.35 - i * 0.08} strokeWidth="2" className={a(s.pulse)} style={{ animationDelay: `${i * -1.2}s` }} />)}
          </g>
          <g className={s.near}>
            <path d="M230 110 Q290 20 350 110" fill="none" stroke={line} strokeWidth="3" strokeDasharray="6 6" />
            {[[230, 110, from], [350, 110, to], [290, 50, accent]].map(([x, y, c], i) => (
              <g key={i}>
                <circle cx={x as number} cy={y as number} r="22" fill={c as string} opacity="0.95" />
                <circle cx={x as number} cy={(y as number) - 6} r="7" fill={world.colors.base} />
                <path d={`M${(x as number) - 11} ${(y as number) + 12} q11 -14 22 0`} fill={world.colors.base} />
              </g>
            ))}
          </g>
        </>
      );
  }
}
