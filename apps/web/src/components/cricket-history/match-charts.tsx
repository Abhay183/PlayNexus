"use client";
import { useId, useState, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "@/lib/format";
import type { OverSummary } from "@/lib/history-api";

/**
 * Worm (cumulative runs) + Manhattan (runs per over) for the two main innings.
 * Palette validated with the dataviz validator against the card surface #171d2e (dark):
 * innings 1 #9b80ff, innings 2 #00acd6 – CVD ΔE 7.8 is in the floor band, so identity is also
 * carried by a dashed line / hatched bars for innings 2, a legend, direct end labels and a table view.
 * One y-axis per chart; tooltips enhance but never gate (the table has every value).
 */
export interface ChartInnings { team: string; overs: OverSummary[] }
const COLORS = ["#9b80ff", "#00acd6"];
const W = 640, H = 260, PAD = { l: 40, r: 16, t: 14, b: 30 };

function niceMax(v: number) {
  if (v <= 0) return 10;
  const step = v > 150 ? 50 : v > 60 ? 20 : v > 20 ? 10 : 5;
  return Math.ceil(v / step) * step;
}
function ticks(max: number) {
  const step = max > 150 ? 50 : max > 60 ? 20 : max > 20 ? 10 : 5;
  return Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step);
}

function Legend({ innings }: { innings: ChartInnings[] }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
      {innings.map((inn, i) => (
        <li key={i} className="flex items-center gap-1.5">
          <svg width="22" height="8" aria-hidden><line x1="1" y1="4" x2="21" y2="4" stroke={COLORS[i]} strokeWidth="2" strokeDasharray={i ? "5 3" : undefined} strokeLinecap="round" /></svg>
          <span className="text-fg">{inn.team}</span> <span>({i === 0 ? "1st" : "2nd"} innings)</span>
        </li>
      ))}
    </ul>
  );
}

function Tooltip({ x, children }: { x: number; children: React.ReactNode }) {
  const left = `${Math.min(80, Math.max(2, (x / W) * 100))}%`;
  return (
    <div role="status" className="pointer-events-none absolute top-1 z-10 min-w-[150px] -translate-x-1/2 rounded-lg border border-line bg-bg/95 px-2.5 py-1.5 text-xs shadow-xl" style={{ left }}>
      {children}
    </div>
  );
}

export function MatchCharts({ innings }: { innings: ChartInnings[] }) {
  const main = innings.slice(0, 2);
  const [view, setView] = useState<"chart" | "table">("chart");
  const maxOver = Math.max(1, ...main.flatMap((i) => i.overs.map((o) => o.over + 1)));
  if (!main.length || main.every((i) => !i.overs.length)) return <p className="text-sm text-muted">No ball-by-ball overs in the data for this match.</p>;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Legend innings={main} />
        <div role="group" aria-label="Chart or table" className="flex rounded-lg border border-line p-0.5 text-xs">
          {(["chart", "table"] as const).map((v) => (
            <button key={v} type="button" onClick={() => setView(v)} aria-pressed={view === v} className={cn("rounded-md px-2.5 py-1", view === v ? "bg-violet/20 text-fg" : "text-muted hover:text-fg")}>{v === "chart" ? "Charts" : "Table view"}</button>
          ))}
        </div>
      </div>
      {view === "chart" ? (
        <div className="grid gap-5 lg:grid-cols-2">
          <Worm innings={main} maxOver={maxOver} />
          <Manhattan innings={main} maxOver={maxOver} />
        </div>
      ) : <OversTable innings={main} maxOver={maxOver} />}
    </div>
  );
}

function useScrub(maxOver: number, x: (over: number) => number) {
  const [over, setOver] = useState<number | null>(null);
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    let best = 1, d = Infinity;
    for (let o = 1; o <= maxOver; o++) { const dd = Math.abs(x(o) - px); if (dd < d) { d = dd; best = o; } }
    setOver(best);
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowRight") { e.preventDefault(); setOver((o) => Math.min(maxOver, (o ?? 0) + 1)); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); setOver((o) => Math.max(1, (o ?? 2) - 1)); }
    else if (e.key === "Escape") setOver(null);
  };
  return { over, setOver, onMove, onKey };
}

function Worm({ innings, maxOver }: { innings: ChartInnings[]; maxOver: number }) {
  const titleId = useId();
  const maxRuns = niceMax(Math.max(...innings.flatMap((i) => i.overs.map((o) => o.total))));
  const x = (over: number) => PAD.l + (over / maxOver) * (W - PAD.l - PAD.r);
  const y = (runs: number) => H - PAD.b - (runs / maxRuns) * (H - PAD.t - PAD.b);
  const s = useScrub(maxOver, x);
  const at = (inn: ChartInnings, o: number) => inn.overs.find((v) => v.over + 1 === o);
  return (
    <figure className="relative min-w-0">
      <figcaption id={titleId} className="mb-1 text-sm font-semibold">Worm – cumulative runs by over</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-pan-y" role="img" aria-labelledby={titleId} tabIndex={0} onKeyDown={s.onKey} onBlur={() => s.setOver(null)}>
        {ticks(maxRuns).map((t) => (
          <g key={t}><line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="#252d44" strokeWidth="1" /><text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#969eb3">{t}</text></g>
        ))}
        {Array.from({ length: maxOver }, (_, i) => i + 1).filter((o) => o % (maxOver > 10 ? 5 : 1) === 0).map((o) => (
          <text key={o} x={x(o)} y={H - 10} textAnchor="middle" fontSize="11" fill="#969eb3">{o}</text>
        ))}
        <text x={W - PAD.r} y={H - 0} textAnchor="end" fontSize="10" fill="#969eb3">overs</text>
        {innings.map((inn, i) => {
          const pts = [[0, 0], ...inn.overs.map((o) => [o.over + 1, o.total])];
          const last = inn.overs[inn.overs.length - 1];
          return (
            <g key={i}>
              <polyline fill="none" stroke={COLORS[i]} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" strokeDasharray={i ? "6 4" : undefined} points={pts.map(([a, b]) => `${x(a)},${y(b)}`).join(" ")} />
              {inn.overs.filter((o) => o.wickets > 0).map((o) => (
                <circle key={o.over} cx={x(o.over + 1)} cy={y(o.total)} r="4.5" fill={COLORS[i]} stroke="#171d2e" strokeWidth="2"><title>{`${inn.team}: ${o.wickets} wicket${o.wickets > 1 ? "s" : ""} in over ${o.over + 1}`}</title></circle>
              ))}
              {last && <text x={Math.min(x(last.over + 1) + 4, W - PAD.r)} y={y(last.total) - 6} textAnchor={x(last.over + 1) > W - 60 ? "end" : "start"} fontSize="11" fill="#f7f8fc">{last.total}</text>}
            </g>
          );
        })}
        {s.over !== null && <line x1={x(s.over)} x2={x(s.over)} y1={PAD.t} y2={H - PAD.b} stroke="#969eb3" strokeWidth="1" strokeDasharray="2 3" />}
        <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} fill="transparent" onPointerMove={s.onMove} onPointerLeave={() => s.setOver(null)} />
      </svg>
      <p className="text-[11px] text-muted">Dots mark overs in which wickets fell. Hover or use ←/→ keys on the chart for values.</p>
      {s.over !== null && (
        <Tooltip x={x(s.over)}>
          <p className="mb-1 text-muted">After over {s.over}</p>
          {innings.map((inn, i) => { const v = at(inn, s.over!); return (
            <p key={i} className="flex items-center gap-1.5"><svg width="12" height="6" aria-hidden><line x1="0" y1="3" x2="12" y2="3" stroke={COLORS[i]} strokeWidth="2" strokeDasharray={i ? "3 2" : undefined} /></svg>
              <strong className="tabular-nums">{v ? v.total : "–"}</strong><span className="truncate text-muted">{inn.team}</span></p>
          ); })}
        </Tooltip>
      )}
    </figure>
  );
}

function Manhattan({ innings, maxOver }: { innings: ChartInnings[]; maxOver: number }) {
  const titleId = useId();
  const patId = useId().replace(/:/g, "");
  const maxRuns = niceMax(Math.max(...innings.flatMap((i) => i.overs.map((o) => o.runs))));
  const slot = (W - PAD.l - PAD.r) / maxOver;
  const x = (over: number) => PAD.l + (over - 0.5) * slot;
  const y = (runs: number) => H - PAD.b - (runs / maxRuns) * (H - PAD.t - PAD.b);
  const s = useScrub(maxOver, x);
  const bw = Math.max(2, (slot - 6) / innings.length - 2);
  return (
    <figure className="relative min-w-0">
      <figcaption id={titleId} className="mb-1 text-sm font-semibold">Manhattan – runs per over</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full touch-pan-y" role="img" aria-labelledby={titleId} tabIndex={0} onKeyDown={s.onKey} onBlur={() => s.setOver(null)}>
        <defs>
          <pattern id={patId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill={COLORS[1]} /><line x1="0" y1="0" x2="0" y2="6" stroke="#171d2e" strokeWidth="1.5" strokeOpacity="0.55" />
          </pattern>
        </defs>
        {ticks(maxRuns).map((t) => (
          <g key={t}><line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} stroke="#252d44" strokeWidth="1" /><text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" fontSize="11" fill="#969eb3">{t}</text></g>
        ))}
        {Array.from({ length: maxOver }, (_, i) => i + 1).filter((o) => o % (maxOver > 10 ? 5 : 1) === 0 || o === 1).map((o) => (
          <text key={o} x={x(o)} y={H - 10} textAnchor="middle" fontSize="11" fill="#969eb3">{o}</text>
        ))}
        {innings.map((inn, i) => inn.overs.map((o) => {
          const bx = x(o.over + 1) - (innings.length * (bw + 2)) / 2 + i * (bw + 2) + 1;
          const top = y(o.runs), h = Math.max(0, H - PAD.b - top);
          const r = Math.min(4, bw / 2, h);
          return (
            <g key={`${i}-${o.over}`} opacity={s.over === null || s.over === o.over + 1 ? 1 : 0.45}>
              <path d={`M${bx},${H - PAD.b} V${top + r} Q${bx},${top} ${bx + r},${top} H${bx + bw - r} Q${bx + bw},${top} ${bx + bw},${top + r} V${H - PAD.b} Z`} fill={i ? `url(#${patId})` : COLORS[0]} />
              {o.wickets > 0 && <circle cx={bx + bw / 2} cy={top - 7} r="4" fill={COLORS[i]} stroke="#171d2e" strokeWidth="2" />}
            </g>
          );
        }))}
        <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} fill="transparent" onPointerMove={s.onMove} onPointerLeave={() => s.setOver(null)} />
      </svg>
      <p className="text-[11px] text-muted">2nd-innings bars are hatched. Dots above bars mark overs with wickets.</p>
      {s.over !== null && (
        <Tooltip x={x(s.over)}>
          <p className="mb-1 text-muted">Over {s.over}</p>
          {innings.map((inn, i) => { const v = inn.overs.find((o) => o.over + 1 === s.over); return (
            <p key={i} className="flex items-center gap-1.5"><svg width="12" height="6" aria-hidden><line x1="0" y1="3" x2="12" y2="3" stroke={COLORS[i]} strokeWidth="2" strokeDasharray={i ? "3 2" : undefined} /></svg>
              <strong className="tabular-nums">{v ? `${v.runs} run${v.runs === 1 ? "" : "s"}${v.wickets ? `, ${v.wickets} wkt` : ""}` : "–"}</strong><span className="truncate text-muted">{inn.team}</span></p>
          ); })}
        </Tooltip>
      )}
    </figure>
  );
}

function OversTable({ innings, maxOver }: { innings: ChartInnings[]; maxOver: number }) {
  return (
    <div role="region" aria-label="Runs by over" tabIndex={0} className="relative max-h-[420px] max-w-full overflow-auto rounded-xl border border-line/70">
      <table className="w-full min-w-max text-sm">
        <thead className="sticky top-0 bg-bg-2">
          <tr><th className="px-3 py-2 text-left text-xs text-muted" rowSpan={2}>Over</th>{innings.map((inn, i) => <th key={i} colSpan={3} className="px-3 py-2 text-left text-xs text-muted">{inn.team}</th>)}</tr>
          <tr>{innings.map((_, i) => ["Runs", "Wkts", "Total"].map((h) => <th key={`${i}${h}`} className="px-3 py-1 text-right text-xs font-normal text-muted">{h}</th>))}</tr>
        </thead>
        <tbody>
          {Array.from({ length: maxOver }, (_, k) => k + 1).map((o) => (
            <tr key={o} className="border-t border-line/50">
              <td className="px-3 py-1.5">{o}</td>
              {innings.map((inn, i) => { const v = inn.overs.find((x) => x.over + 1 === o); return [v?.runs, v?.wickets, v?.total].map((n, j) => <td key={`${i}${j}`} className="px-3 py-1.5 text-right tabular-nums">{n ?? "–"}</td>); })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
