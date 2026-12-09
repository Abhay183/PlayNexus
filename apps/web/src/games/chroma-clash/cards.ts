/**
 * Chroma Clash card art – original, procedural SVG (no assets).
 *
 * Dark glass cards with a luminous suit-coloured edge, a diagonal "chroma slash" band and a
 * notched-hexagon centre plate. Every suit also has its own shape (star / circle / triangle /
 * diamond) on the plate, the corners and the watermark, so colours are never the only cue.
 * Gradients and shapes live once in a hidden sprite (spriteSvg) referenced with <use>.
 */
import { card, isWild, type Card, type Suit } from "./engine";

export const SUIT_COLORS = ["#8B6BFF", "#1FD6FF", "#FFB547", "#FF5C9A"] as const;
export const SUIT_DEEP = ["#2A1D63", "#06415A", "#5A3A0A", "#5C1233"] as const;
export const SUIT_SHAPES = ["Star", "Circle", "Triangle", "Diamond"] as const;

/** Suit shapes drawn in a 24×24 box centred on (12,12). */
export const SHAPE_PATHS = [
  "M12 1.6 14.6 9.4 22.4 12 14.6 14.6 12 22.4 9.4 14.6 1.6 12 9.4 9.4Z",
  "M12 2.4a9.6 9.6 0 1 0 0 19.2 9.6 9.6 0 1 0 0-19.2Z",
  "M12 2.2 22.2 20.6H1.8Z",
  "M12 1.4 22.6 12 12 22.6 1.4 12Z",
] as const;

const SKIP_ICON = `<g fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"><circle cx="12" cy="12" r="8.2"/><path d="m6.4 17.6 11.2-11.2"/></g>`;
const REV_ICON = `<g fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9.5a7.5 7.5 0 0 1 12.6-3.1L19.5 8"/><path d="M19.6 3.6V8h-4.4"/><path d="M19 14.5a7.5 7.5 0 0 1-12.6 3.1L4.5 16"/><path d="M4.4 20.4V16h4.4"/></g>`;

/** Hidden sprite with every gradient / symbol the cards reference. Mount once per game root. */
export function spriteSvg(): string {
  let defs = "";
  for (let s = 0; s < 4; s++) {
    defs += `<linearGradient id="cc-body-${s}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${SUIT_DEEP[s]}"/><stop offset=".55" stop-color="#11162A"/><stop offset="1" stop-color="#0B0F1D"/></linearGradient>`;
    defs += `<linearGradient id="cc-band-${s}" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${SUIT_COLORS[s]}" stop-opacity="0"/><stop offset=".5" stop-color="${SUIT_COLORS[s]}" stop-opacity=".55"/><stop offset="1" stop-color="${SUIT_COLORS[s]}" stop-opacity="0"/></linearGradient>`;
    defs += `<radialGradient id="cc-plate-${s}" cx=".5" cy=".38" r=".7"><stop offset="0" stop-color="${SUIT_COLORS[s]}"/><stop offset="1" stop-color="${SUIT_DEEP[s]}"/></radialGradient>`;
    defs += `<symbol id="cc-shape-${s}" viewBox="0 0 24 24"><path d="${SHAPE_PATHS[s]}"/></symbol>`;
  }
  defs += `<linearGradient id="cc-body-w" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1B1F38"/><stop offset="1" stop-color="#090C18"/></linearGradient>`;
  defs += `<linearGradient id="cc-back" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1B1640"/><stop offset=".5" stop-color="#0F1330"/><stop offset="1" stop-color="#07203A"/></linearGradient>`;
  defs += `<linearGradient id="cc-emblem" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#805CFF"/><stop offset="1" stop-color="#00D4FF"/></linearGradient>`;
  defs += `<pattern id="cc-back-pat" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(30)"><path d="M0 5h10" stroke="#ffffff" stroke-opacity=".05" stroke-width="2"/></pattern>`;
  defs += `<symbol id="cc-skip" viewBox="0 0 24 24">${SKIP_ICON}</symbol><symbol id="cc-rev" viewBox="0 0 24 24">${REV_ICON}</symbol>`;
  return `<svg class="cc-sprite" width="0" height="0" aria-hidden="true" focusable="false"><defs>${defs}</defs></svg>`;
}

/** Notched hexagon plate (centre 50,75). */
const PLATE = "M50 44 74 58V92L50 106 26 92V58Z";

function glyph(c: Card, x: number, y: number, size: number, color: string): string {
  if (c.kind === "num") {
    return `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="middle" dominant-baseline="central" class="cc-num">${c.value}</text>`;
  }
  if (c.kind === "draw2" || c.kind === "wild4") {
    return `<text x="${x}" y="${y}" font-size="${size * 0.82}" fill="${color}" text-anchor="middle" dominant-baseline="central" class="cc-num">+${c.kind === "draw2" ? 2 : 4}</text>`;
  }
  const s = size * 0.95;
  const id = c.kind === "skip" ? "cc-skip" : c.kind === "rev" ? "cc-rev" : "";
  if (id) return `<use href="#${id}" x="${x - s / 2}" y="${y - s / 2}" width="${s}" height="${s}" style="color:${color}"/>`;
  // Wild: four-point prism star
  return `<path transform="translate(${x - s / 2} ${y - s / 2}) scale(${s / 24})" d="${SHAPE_PATHS[0]}" fill="#fff"/>`;
}

function cornerMark(c: Card): string {
  if (c.kind === "num") return String(c.value);
  if (c.kind === "draw2") return "+2";
  if (c.kind === "wild4") return "+4";
  if (c.kind === "wild") return "W";
  return "";
}

function corners(c: Card, color: string): string {
  const mark = cornerMark(c);
  const s = c.suit;
  const one = (tx: string) => {
    let g = `<g transform="${tx}">`;
    if (mark) g += `<text x="13" y="17" font-size="17" fill="${color}" text-anchor="middle" dominant-baseline="central" class="cc-num">${mark}</text>`;
    else g += `<use href="#${c.kind === "skip" ? "cc-skip" : "cc-rev"}" x="5" y="9" width="16" height="16" style="color:${color}"/>`;
    if (s >= 0) g += `<use href="#cc-shape-${s}" x="7.5" y="29" width="11" height="11" fill="${color}"/>`;
    return g + "</g>";
  };
  return one("translate(0 0)") + one("rotate(180 50 75)");
}

/** Full card face as an SVG string (viewBox 0 0 100 150). */
export function faceSvg(id: number): string {
  const c = card(id);
  if (isWild(c)) return wildSvg(c);
  const s = c.suit as Suit;
  const col = SUIT_COLORS[s];
  return `<svg class="cc-svg" viewBox="0 0 100 150" aria-hidden="true">
<rect x="1.5" y="1.5" width="97" height="147" rx="12" fill="url(#cc-body-${s})"/>
<path d="M-10 118 110 22V56L-10 152Z" fill="url(#cc-band-${s})" opacity=".55"/>
<use href="#cc-shape-${s}" x="8" y="33" width="84" height="84" fill="${col}" opacity=".08"/>
<path d="${PLATE}" fill="url(#cc-plate-${s})" stroke="#fff" stroke-opacity=".35" stroke-width="1.5"/>
<path d="${PLATE}" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="5" transform="translate(50 75) scale(.86) translate(-50 -75)"/>
${glyph(c, 50, 76, 38, "#fff")}
${corners(c, col)}
<rect x="1.5" y="1.5" width="97" height="147" rx="12" fill="none" stroke="${col}" stroke-width="2.6"/>
<rect x="5" y="5" width="90" height="140" rx="9" fill="none" stroke="#fff" stroke-opacity=".08"/>
</svg>`;
}

function wildSvg(c: Card): string {
  // Four suit arcs around the plate – the "prism" that marks every wild.
  let arcs = "";
  for (let s = 0; s < 4; s++) {
    const a0 = (s * 90 - 90 + 6) * (Math.PI / 180), a1 = (s * 90 + 6 - 12) * (Math.PI / 180);
    const r = 33, cx = 50, cy = 75;
    const p = (a: number) => `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
    arcs += `<path d="M${p(a0)} A${r} ${r} 0 0 1 ${p(a1)}" fill="none" stroke="${SUIT_COLORS[s]}" stroke-width="9" stroke-linecap="round"/>`;
    const mid = (a0 + a1) / 2;
    arcs += `<use href="#cc-shape-${s}" x="${(cx + 45 * Math.cos(mid) - 4).toFixed(2)}" y="${(cy + 45 * Math.sin(mid) - 4).toFixed(2)}" width="8" height="8" fill="${SUIT_COLORS[s]}"/>`;
  }
  const mark = c.kind === "wild4" ? "+4" : "";
  return `<svg class="cc-svg" viewBox="0 0 100 150" aria-hidden="true">
<rect x="1.5" y="1.5" width="97" height="147" rx="12" fill="url(#cc-body-w)"/>
<path d="M-10 118 110 22V56L-10 152Z" fill="url(#cc-emblem)" opacity=".12"/>
${arcs}
<circle cx="50" cy="75" r="23" fill="#0B0F1D" stroke="#fff" stroke-opacity=".25" stroke-width="1.5"/>
${mark ? `<text x="50" y="76" font-size="27" fill="#fff" text-anchor="middle" dominant-baseline="central" class="cc-num">${mark}</text>` : `<path transform="translate(36 61) scale(1.17)" d="${SHAPE_PATHS[0]}" fill="url(#cc-emblem)"/>`}
<text x="13" y="17" font-size="${mark ? 15 : 17}" fill="#fff" text-anchor="middle" dominant-baseline="central" class="cc-num">${mark || "W"}</text>
<text x="87" y="133" font-size="${mark ? 15 : 17}" fill="#fff" text-anchor="middle" dominant-baseline="central" class="cc-num" transform="rotate(180 87 133)">${mark || "W"}</text>
<rect x="1.5" y="1.5" width="97" height="147" rx="12" fill="none" stroke="url(#cc-emblem)" stroke-width="2.6"/>
</svg>`;
}

/** Card back (same for every card). */
export function backSvg(): string {
  return `<svg class="cc-svg" viewBox="0 0 100 150" aria-hidden="true">
<rect x="1.5" y="1.5" width="97" height="147" rx="12" fill="url(#cc-back)"/>
<rect x="1.5" y="1.5" width="97" height="147" rx="12" fill="url(#cc-back-pat)"/>
<rect x="8" y="8" width="84" height="134" rx="8" fill="none" stroke="url(#cc-emblem)" stroke-opacity=".55" stroke-width="1.6"/>
<path d="M50 40 78 75 50 110 22 75Z" fill="url(#cc-emblem)" opacity=".9"/>
<path d="M50 52 68 75 50 98 32 75Z" fill="#0B0F1D"/>
<path transform="translate(39.5 64.5) scale(.875)" d="${SHAPE_PATHS[0]}" fill="url(#cc-emblem)"/>
<rect x="1.5" y="1.5" width="97" height="147" rx="12" fill="none" stroke="#fff" stroke-opacity=".14" stroke-width="2"/>
</svg>`;
}

export function shapeSvg(s: Suit, cls = ""): string {
  return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${SHAPE_PATHS[s]}" fill="currentColor"/></svg>`;
}
