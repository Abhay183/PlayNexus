"use client";
import { useEffect, useRef, useState } from "react";

export interface Bar { key: string; label: string; value: number; detail?: string }

/**
 * Single-series bar chart: one hue, 4px rounded data-ends on the baseline, recessive
 * grid/axis, per-bar hover/focus tooltip and a screen-reader table. Measures its container
 * so text stays at true size.
 */
export function BarChart({ bars, title, unit = "", height = 200, labelEvery = 1 }: { bars: Bar[]; title: string; unit?: string; height?: number; labelEvery?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const [W, setW] = useState(560);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const H = height, PAD_L = 40, PAD_B = 26, PAD_T = 12;
  const max = Math.max(5, ...bars.map((b) => b.value));
  const mag = 10 ** Math.floor(Math.log10(max));
  const top = Math.ceil(max / mag) * mag;
  const plotW = W - PAD_L - 8, plotH = H - PAD_B - PAD_T;
  const slot = plotW / Math.max(1, bars.length);
  const barW = Math.max(3, Math.min(36, slot * 0.6));

  return (
    <figure>
      <div className="relative" ref={wrap}>
        <svg viewBox={`0 0 ${W} ${H}`} width={W} height={H} className="block max-w-full" role="img" aria-label={title}>
          {[0, 0.5, 1].map((t) => {
            const y = PAD_T + plotH * (1 - t);
            return (
              <g key={t}>
                <line x1={PAD_L} x2={W - 8} y1={y} y2={y} stroke="#2c2c2c" strokeWidth={1} />
                <text x={PAD_L - 6} y={y + 4} textAnchor="end" fontSize="11" fill="#9b968d">{Math.round(top * t)}</text>
              </g>
            );
          })}
          {bars.map((b, i) => {
            const h = (b.value / top) * plotH;
            const x = PAD_L + slot * i + (slot - barW) / 2;
            const r = Math.min(4, barW / 2, h);
            return (
              <g key={b.key} tabIndex={0} className="outline-none focus-visible:[&>rect:first-child]:fill-white/10" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
                <rect x={PAD_L + slot * i} y={PAD_T} width={slot} height={plotH} fill={hover === i ? "rgba(255,255,255,0.04)" : "transparent"} />
                {b.value > 0 && (
                  <path d={`M${x},${PAD_T + plotH} v${-(h - r)} q0,${-r} ${r},${-r} h${barW - 2 * r} q${r},0 ${r},${r} v${h - r} z`} fill="#ffb000" opacity={hover === null || hover === i ? 1 : 0.55} />
                )}
                {i % labelEvery === 0 && <text x={PAD_L + slot * i + slot / 2} y={H - 8} textAnchor="middle" fontSize="11" fill="#9b968d">{b.label}</text>}
              </g>
            );
          })}
        </svg>
        {hover !== null && bars[hover] && (
          <div className="pointer-events-none absolute top-0 z-10 rounded border border-line-strong bg-bg-2 px-3 py-2 text-xs shadow-[var(--shadow-float)]"
            style={{ left: Math.min(Math.max(PAD_L + slot * hover + slot / 2, 60), W - 60), transform: "translateX(-50%)" }}>
            <p className="font-semibold">{bars[hover].label}</p>
            <p className="text-muted">{bars[hover].value}{unit}{bars[hover].detail ? ` · ${bars[hover].detail}` : ""}</p>
          </div>
        )}
      </div>
      <table className="sr-only">
        <caption>{title}</caption>
        <tbody>{bars.map((b) => <tr key={b.key}><th>{b.label}</th><td>{b.value}{unit}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
