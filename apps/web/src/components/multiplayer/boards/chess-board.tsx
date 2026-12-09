"use client";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { drawPiece } from "@/games/chess/pieces";
import { cn } from "@/lib/format";
import type { BoardProps } from "../types";

export interface ChessView {
  board: number[];
  side: number;
  check: boolean;
  lastMove: { from: number; to: number } | null;
  san: string[];
  result: string | null;
  captured: [number[], number[]];
  legal: [number, number, number][];
  kingInCheck: number | null;
  material: number;
}

const FILES = "abcdefgh";
const PROMO_CHOICES = [5, 4, 3, 2]; // queen, rook, bishop, knight
const PIECE_NAME = ["", "pawn", "knight", "bishop", "rook", "queen", "king"];

/** One piece, drawn with the same original vector set as single-player Nexus Chess. */
export const ChessPiece = memo(function ChessPiece({ code, className }: { code: number; className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const px = 96 * Math.min(2, window.devicePixelRatio || 1);
    c.width = c.height = px;
    const g = c.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, px, px);
    drawPiece(g, code & 7, code >> 3, px / 2, px / 2, px * 0.92);
  }, [code]);
  return <canvas ref={ref} aria-hidden className={cn("pointer-events-none h-full w-full", className)} />;
});

/** Online chess board. White (seat 0) sees rank 1 at the bottom, Black sees it flipped. */
export function ChessBoard({ view, mySeat, canMove, onMove }: BoardProps<ChessView>) {
  const flipped = mySeat === 1;
  // Selection and promotion prompt belong to one position: tagging them with
  // the ply they were made on drops them as soon as a move lands.
  const ply = view.san.length;
  const [sel, setSel] = useState<{ sq: number; ply: number } | null>(null);
  const [promoAt, setPromoAt] = useState<{ from: number; to: number; ply: number } | null>(null);
  const selected = sel?.ply === ply ? sel.sq : null;
  const promo = promoAt?.ply === ply ? promoAt : null;
  const setSelected = (sq: number | null) => setSel(sq === null ? null : { sq, ply });
  const setPromo = (p: { from: number; to: number } | null) => setPromoAt(p && { ...p, ply });

  const targets = useMemo(() => {
    const m = new Map<number, boolean>();
    if (selected !== null) for (const [f, t, p] of view.legal) if (f === selected) m.set(t, !!p);
    return m;
  }, [selected, view.legal]);
  const movable = useMemo(() => new Set(view.legal.map(([f]) => f)), [view.legal]);

  const click = (sq: number) => {
    if (!canMove) return;
    if (selected !== null && targets.has(sq)) {
      if (targets.get(sq)) setPromo({ from: selected, to: sq });
      else onMove({ from: selected, to: sq });
      setSelected(null);
      return;
    }
    setSelected(movable.has(sq) && sq !== selected ? sq : null);
  };

  const squares = [];
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const rank = flipped ? row : 7 - row, file = flipped ? 7 - col : col;
      const sq = rank * 8 + file;
      const piece = view.board[sq];
      const light = (rank + file) % 2 === 1;
      const isLast = view.lastMove && (view.lastMove.from === sq || view.lastMove.to === sq);
      const target = targets.has(sq);
      squares.push(
        <button
          key={sq} type="button" onClick={() => click(sq)}
          aria-label={`${FILES[file]}${rank + 1}${piece ? `, ${piece >> 3 ? "black" : "white"} ${PIECE_NAME[piece & 7]}` : ""}`}
          className={cn(
            "relative aspect-square outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan",
            light ? "bg-[#c9cdea]" : "bg-[#5b6198]",
            canMove && (movable.has(sq) || target) ? "cursor-pointer" : "cursor-default",
          )}
        >
          {isLast && <span className="absolute inset-0 bg-[#ffd166]/45" />}
          {selected === sq && <span className="absolute inset-0 bg-cyan/45" />}
          {view.kingInCheck === sq && <span className="absolute inset-0 bg-[radial-gradient(circle,#ff4d6d_0%,#ff4d6d99_40%,transparent_75%)]" />}
          {piece !== 0 && <ChessPiece code={piece} className="relative" />}
          {target && (piece
            ? <span className="absolute inset-[4%] rounded-full border-[5px] border-black/35" />
            : <span className="absolute left-1/2 top-1/2 h-[28%] w-[28%] -translate-x-1/2 -translate-y-1/2 rounded-full bg-black/30" />)}
          {col === 0 && <span className={cn("absolute left-[4%] top-[2%] text-[10px] font-bold sm:text-xs", light ? "text-[#5b6198]" : "text-[#c9cdea]")}>{rank + 1}</span>}
          {row === 7 && <span className={cn("absolute bottom-[1%] right-[5%] text-[10px] font-bold sm:text-xs", light ? "text-[#5b6198]" : "text-[#c9cdea]")}>{FILES[file]}</span>}
        </button>,
      );
    }
  }

  return (
    <div className="relative mx-auto w-full max-w-[560px]">
      <div className="grid grid-cols-8 overflow-hidden rounded-xl shadow-[0_24px_60px_-24px_rgb(0_0_0/.9)] ring-1 ring-white/10" role="grid" aria-label="Chess board">
        {squares}
      </div>
      {promo && mySeat !== null && (
        <div className="absolute inset-0 z-10 grid place-items-center rounded-xl bg-bg/70 backdrop-blur-sm" role="dialog" aria-label="Choose a promotion piece">
          <div className="rounded-2xl border border-line bg-card p-4 text-center shadow-2xl">
            <p className="mb-3 text-sm font-semibold">Promote to</p>
            <div className="flex gap-2">
              {PROMO_CHOICES.map((t) => (
                <button key={t} type="button" onClick={() => { onMove({ from: promo.from, to: promo.to, promo: t }); setPromo(null); }}
                  className="h-16 w-16 rounded-xl border border-line bg-bg-2 p-1 transition hover:border-violet hover:bg-violet/15" aria-label={PIECE_NAME[t]}>
                  <ChessPiece code={mySeat * 8 + t} />
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setPromo(null)} className="mt-3 text-xs text-muted hover:text-fg">Cancel</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Captured pieces + material lead, shown under each player's name. */
export function ChessCaptures({ view, seat }: { view: ChessView; seat: number }) {
  const caps = [...(view.captured?.[seat] ?? [])].sort((a, b) => (b & 7) - (a & 7));
  const lead = seat === 0 ? view.material : -view.material;
  if (!caps.length && lead <= 0) return null;
  return (
    <div className="flex items-center">
      <div className="flex -space-x-1.5">{caps.map((c, i) => <span key={i} className="h-5 w-5"><ChessPiece code={c} /></span>)}</div>
      {lead > 0 && <span className="ml-1.5 text-xs font-semibold text-muted">+{lead}</span>}
    </div>
  );
}

/** Move list in numbered pairs. */
export function ChessMoveList({ san }: { san: string[] }) {
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [san.length]);
  if (!san.length) return <p className="text-sm text-muted">No moves yet. White moves first.</p>;
  const pairs = [];
  for (let i = 0; i < san.length; i += 2) pairs.push([san[i], san[i + 1]] as const);
  return (
    <div className="max-h-64 overflow-y-auto pr-1 font-mono text-sm scrollbar-thin">
      <table className="w-full">
        <tbody>
          {pairs.map(([w, b], i) => (
            <tr key={i} className={i % 2 ? "bg-white/[0.02]" : undefined}>
              <td className="w-8 py-1 pl-2 text-muted">{i + 1}.</td>
              <td className={cn("py-1", i * 2 === san.length - 1 && "font-bold text-cyan")}>{w}</td>
              <td className={cn("py-1", i * 2 + 1 === san.length - 1 && "font-bold text-cyan")}>{b ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div ref={end} />
    </div>
  );
}
