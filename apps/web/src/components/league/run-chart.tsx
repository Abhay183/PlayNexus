"use client";
/**
 * Over-by-over run chart for the two main innings: Worm (cumulative) or Manhattan (runs per over).
 * Follows the dataviz method: one y-axis, two validated series colours (blue/orange, checked on the
 * #171D2E surface), legend + direct labels, wicket markers, hover/focus tooltips and a table view.
 */
import { useId, useState } from "react";
import type { InningsCard } from "@/league/engine";
import { cn } from "@/lib/format";
import { useLeague } from "./league-data";

const SERIES = ["#338CED", "#E76624"] as const;
const VW = 640, VH = 260, PAD = { l: 40, r: 56, t: 16, b: 34 };

function niceMax(v: number) {
  const steps = [5, 10, 20, 25, 50, 100];
  const raw = Math.max(5, v);
  for (const s of steps) if (raw / s <= 6) return Math.ceil(raw / s) * s;
  return Math.ceil(raw / 50) * 50;
}

export function RunChart({ innings, maxOvers }: { innings: InningsCard[]; maxOvers: number }) {
  const L = useLeague();
  const { teamName, teamShort } = L;
  const main = innings.filter((i) => !i.superOver).slice(0, 2);
  const [mode, setMode] = useState<"worm" | "manhattan">("worm");
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const titleId = useId();
  if (!main.length || main.every((i) => i.overByOver.length === 0)) {
    return <p className="rounded-xl border border-line bg-bg-2/50 px-4 py-6 text-center text-sm text-muted">The chart fills in once the first over is complete.</p>;
  }
  const overs = Math.max(maxOvers, ...main.map((i) => i.overByOver.length));
  const yMax = niceMax(mode === "worm" ? Math.max(...main.map((i) => i.overByOver.at(-1)?.cumulative ?? 0)) : Math.max(...main.flatMap((i) => i.overByOver.map((o) => o.runs))));
  const pw = VW - PAD.l - PAD.r, ph = VH - PAD.t - PAD.b;
  const x = (over: number) => PAD.l + (over / overs) * pw; // over = 0..overs (worm)
  const y = (v: number) => PAD.t + ph - (v / yMax) * ph;
  const band = pw / overs;
  const ticks = Array.from({ length: 5 }, (_, i) => (yMax / 4) * i);
  const xTicks = Array.from({ length: overs + 1 }, (_, i) => i).filter((i) => overs <= 10 || i % (overs <= 20 ? 2 : 5) === 0);

  return (
    <figure className="mx-auto max-w-3xl space-y-3" aria-labelledby={titleId}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <figcaption id={titleId} className="text-sm font-semibold">{mode === "worm" ? "Worm – cumulative runs by over" : "Manhattan – runs in each over"}</figcaption>
        <div className="flex gap-1.5">
          <div role="radiogroup" aria-label="Chart type" className="flex rounded-lg border border-line p-0.5 text-xs">
            {(["worm", "manhattan"] as const).map((m) => (
              <button key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)} className={cn("rounded-md px-2.5 py-1 font-semibold capitalize", mode === m ? "bg-violet/20 text-fg" : "text-muted hover:text-fg")}>{m}</button>
            ))}
          </div>
          <button onClick={() => setTable((t) => !t)} aria-pressed={table} className="rounded-lg border border-line px-2.5 py-1 text-xs font-semibold text-muted hover:text-fg">{table ? "Chart" : "Table"}</button>
        </div>
      </div>
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs" aria-label="Legend">
        {main.map((inn, i) => (
          <li key={i} className="flex items-center gap-1.5 text-fg/90">
            <span className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: SERIES[i] }} aria-hidden />
            {teamName(inn.battingTeam)} ({i === 0 ? "1st" : "2nd"} innings)
          </li>
        ))}
        <li className="flex items-center gap-1.5 text-muted"><span className="inline-block h-2.5 w-2.5 rounded-full border-2 border-fg bg-bg" aria-hidden /> wicket(s) in the over</li>
      </ul>
      {table ? (
        <div className="overflow-x-auto rounded-xl border border-line">
          <table className="w-full text-sm">
            <caption className="sr-only">Runs per over</caption>
            <thead className="bg-white/[0.03] text-xs text-muted">
              <tr><th scope="col" className="px-2 py-2 text-left">Over</th>{main.map((inn, i) => <th key={i} scope="col" className="px-2 py-2 text-right">{teamShort(inn.battingTeam)} runs (total, wkts)</th>)}</tr>
            </thead>
            <tbody>
              {Array.from({ length: overs }, (_, o) => (
                <tr key={o} className="border-t border-white/[0.05]">
                  <th scope="row" className="px-2 py-1.5 text-left font-medium">{o + 1}</th>
                  {main.map((inn, i) => { const r = inn.overByOver[o]; return <td key={i} className="px-2 py-1.5 text-right tabular-nums">{r ? `${r.runs} (${r.cumulative}, ${r.wickets}w)` : "–"}</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="relative">
          <svg viewBox={`0 0 ${VW} ${VH}`} className="h-auto w-full" role="img" aria-label={`${mode === "worm" ? "Worm" : "Manhattan"} chart. ${main.map((inn) => `${teamName(inn.battingTeam)} ${inn.runs}/${inn.wickets} in ${inn.overs} overs`).join("; ")}. Use the Table button for exact values.`} onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={PAD.l} x2={VW - PAD.r} y1={y(t)} y2={y(t)} stroke="#252D44" strokeWidth={1} />
                <text x={PAD.l - 6} y={y(t) + 4} textAnchor="end" fontSize={11} fill="#969EB3">{Math.round(t)}</text>
              </g>
            ))}
            {xTicks.map((o) => (
              <text key={o} x={mode === "worm" ? x(o) : x(o) - band / 2} y={VH - PAD.b + 16} textAnchor="middle" fontSize={11} fill="#969EB3">{mode === "worm" ? o : o === 0 ? "" : o}</text>
            ))}
            <text x={PAD.l + pw / 2} y={VH - 4} textAnchor="middle" fontSize={11} fill="#969EB3">Overs</text>
            <text x={12} y={PAD.t + ph / 2} textAnchor="middle" fontSize={11} fill="#969EB3" transform={`rotate(-90 12 ${PAD.t + ph / 2})`}>Runs</text>
            {hover !== null && <rect x={x(hover)} y={PAD.t} width={band} height={ph} fill="#fff" opacity={0.04} />}
            {mode === "worm"
              ? main.map((inn, i) => {
                  const pts = [[0, 0], ...inn.overByOver.map((o) => [o.over, o.cumulative])];
                  const last = inn.overByOver.at(-1);
                  return (
                    <g key={i}>
                      <polyline points={pts.map(([o, v]) => `${x(o)},${y(v)}`).join(" ")} fill="none" stroke={SERIES[i]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                      {inn.overByOver.filter((o) => o.wickets > 0).map((o) => <circle key={o.over} cx={x(o.over)} cy={y(o.cumulative)} r={4.5} fill="#171D2E" stroke={SERIES[i]} strokeWidth={2} />)}
                      {last && <text x={x(last.over) + 6} y={y(last.cumulative) + 4} fontSize={11} fontWeight={700} fill="#F7F8FC">{teamShort(inn.battingTeam)} {inn.runs}</text>}
                    </g>
                  );
                })
              : main.map((inn, i) => inn.overByOver.map((o) => {
                  const bw = Math.max(2, (band - 6) / main.length - 1);
                  const bx = x(o.over - 1) + 3 + i * (bw + 2);
                  const h = Math.max(1, (o.runs / yMax) * ph);
                  return (
                    <g key={`${i}-${o.over}`}>
                      <path d={`M${bx},${PAD.t + ph} v${-(h - Math.min(4, h / 2))} q0,${-Math.min(4, h / 2)} ${Math.min(4, bw / 2)},${-Math.min(4, h / 2)} h${bw - 2 * Math.min(4, bw / 2)} q${Math.min(4, bw / 2)},0 ${Math.min(4, bw / 2)},${Math.min(4, h / 2)} v${h - Math.min(4, h / 2)} z`} fill={SERIES[i]} />
                      {o.wickets > 0 && <circle cx={bx + bw / 2} cy={PAD.t + ph - h - 8} r={4} fill="#171D2E" stroke={SERIES[i]} strokeWidth={2} />}
                    </g>
                  );
                }))}
            {Array.from({ length: overs }, (_, o) => (
              <rect key={o} x={x(o)} y={PAD.t} width={band} height={ph} fill="transparent" tabIndex={0} aria-label={`Over ${o + 1}`} onMouseEnter={() => setHover(o)} onFocus={() => setHover(o)} onBlur={() => setHover(null)} onClick={() => setHover(o)} />
            ))}
          </svg>
          {hover !== null && (
            <div className="pointer-events-none absolute top-2 rounded-lg border border-line bg-bg/95 px-3 py-2 text-xs shadow-xl" style={{ left: `${Math.min(70, Math.max(2, ((x(hover) + band) / VW) * 100))}%` }} role="status">
              <div className="mb-1 font-semibold">Over {hover + 1}</div>
              {main.map((inn, i) => {
                const r = inn.overByOver[hover];
                return (
                  <div key={i} className="flex items-center gap-1.5 tabular-nums">
                    <span className="inline-block h-2 w-2 rounded-sm" style={{ background: SERIES[i] }} aria-hidden />
                    <span className="text-muted">{teamShort(inn.battingTeam)}</span>
                    <span>{r ? `${r.runs} run${r.runs === 1 ? "" : "s"} · ${r.cumulative}/${inn.overByOver.slice(0, hover + 1).reduce((s, q) => s + q.wickets, 0)}${r.wickets ? ` · ${r.wickets} wkt` : ""}` : "not bowled"}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </figure>
  );
}
