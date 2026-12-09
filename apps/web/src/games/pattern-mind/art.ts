/** Pattern Mind – inline SVG drawing for matrix figures and odd-one-out shapes (original art, drawn in code). */
import { FIG_COLORS, type Figure, type OddShape } from "./puzzles";

/** Lighter rim colour for each figure colour. */
const RIM = ["#C9B9FF", "#9BEEFF", "#8FF0C8", "#FFDCA0", "#FFB8DA"] as const;
const SIZE_SCALE = [0.62, 0.86, 1.12] as const;

/** Directional glyphs drawn pointing "up" at rot 0, roughly within radius 32. */
const GLYPHS: string[] = [
  "M0 -31 L25 -4 L10 -4 L10 29 L-10 29 L-10 -4 L-25 -4 Z", // arrow
  "M0 0 L12.2 -26.2 A29 29 0 1 1 -12.2 -26.2 Z", // pac (mouth opens toward the pointing direction)
  "M0 -33 C10 -19 22 -7 22 7 A22 22 0 0 1 -22 7 C-22 -7 -10 -19 0 -33 Z", // drop
  "M0 -33 L21 5 L0 21 L-21 5 Z", // kite
  "M0 -27 L29 5 L29 25 L0 -5 L-29 25 L-29 5 Z", // chevron
  "", // half-square (special)
];

function glyph(shape: number, color: string, rim: string): string {
  if (shape === 5) {
    return `<rect x="-23" y="-23" width="46" height="46" rx="5" fill="${color}" fill-opacity="0.14" stroke="${rim}" stroke-width="3"/>` +
      `<path d="M-23 -18 a5 5 0 0 1 5 -5 H0 V23 H-18 a5 5 0 0 1 -5 -5 Z" fill="${color}"/>`;
  }
  return `<path d="${GLYPHS[shape]}" fill="${color}" stroke="${rim}" stroke-width="2.6" stroke-linejoin="round"/>` +
    `<path d="${GLYPHS[shape]}" fill="url(#pmSheen)" opacity="0.5"/>`;
}

/** Shared gradient defs, included once per page by the game root. */
export const SVG_DEFS = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<linearGradient id="pmSheen" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.55"/><stop offset="0.55" stop-color="#fff" stop-opacity="0"/></linearGradient>
</defs></svg>`;

/** SVG markup for one matrix cell / option. */
export function figureSVG(f: Figure): string {
  const color = FIG_COLORS[f.color], rim = RIM[f.color];
  const cy = f.count > 0 ? -8 : 0;
  const sc = SIZE_SCALE[f.size] * (f.count > 0 ? 0.88 : 1);
  let pips = "";
  if (f.count > 0) {
    const gap = 12.5;
    const x0 = -((f.count - 1) * gap) / 2;
    for (let i = 0; i < f.count; i++) pips += `<circle cx="${x0 + i * gap}" cy="40" r="4.6" fill="#F7F8FC"/>`;
  }
  return `<svg viewBox="-50 -50 100 100" aria-hidden="true"><g style="color:${color}" class="pm-glow">` +
    `<g transform="translate(0 ${cy}) rotate(${f.rot * 45}) scale(${sc})">${glyph(f.shape, color, rim)}</g></g>${pips}</svg>`;
}

function polygon(sides: number, r: number): string {
  const off = sides % 2 === 0 ? Math.PI / sides : 0;
  const pts: string[] = [];
  for (let i = 0; i < sides; i++) {
    const a = -Math.PI / 2 + off + (i / sides) * Math.PI * 2;
    pts.push(`${(Math.cos(a) * r).toFixed(2)},${(Math.sin(a) * r).toFixed(2)}`);
  }
  return pts.join(" ");
}

/** SVG markup for an odd-one-out shape item. */
export function oddShapeSVG(s: OddShape): string {
  const color = FIG_COLORS[s.color], rim = RIM[s.color];
  const sc = SIZE_SCALE[s.size];
  let body: string;
  if (s.sides === 0) {
    const d = "M-15 -24 H-3 V12 H15 V24 H-15 Z";
    body = `<g transform="rotate(${s.rot * 45}) scale(${s.mirrored ? -1.25 : 1.25} 1.25)"><path d="${d}" fill="${color}" stroke="${rim}" stroke-width="2.2" stroke-linejoin="round"/><path d="${d}" fill="url(#pmSheen)" opacity="0.5"/></g>`;
  } else {
    const pts = polygon(s.sides, 38);
    body = `<g transform="scale(${sc})"><polygon points="${pts}" fill="${color}" stroke="${rim}" stroke-width="2.6" stroke-linejoin="round"/>` +
      `<polygon points="${pts}" fill="url(#pmSheen)" opacity="0.45"/></g>`;
  }
  let dots = "";
  if (s.dots > 0) {
    const rr = s.dots === 1 ? 0 : s.dots <= 4 ? 11 : 14;
    for (let i = 0; i < s.dots; i++) {
      const a = -Math.PI / 2 + (i / s.dots) * Math.PI * 2;
      dots += `<circle cx="${(Math.cos(a) * rr).toFixed(2)}" cy="${(Math.sin(a) * rr).toFixed(2)}" r="4.2" fill="#0B0F1E" stroke="#F7F8FC" stroke-width="1.6"/>`;
    }
  }
  return `<svg viewBox="-50 -50 100 100" aria-hidden="true"><g style="color:${color}" class="pm-glow">${body}</g>${dots}</svg>`;
}
