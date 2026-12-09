"use client";
import { useEffect } from "react";
import { cn } from "@/lib/format";
import type { BoardProps } from "../types";

export interface TicTacToeView { board: (0 | 1 | null)[]; turn: 0 | 1; lastMove: number | null; winLine: number[] | null }

export function XMark({ className }: { className?: string }) {
  return <svg viewBox="0 0 40 40" className={cn("drop-shadow-[0_0_10px_#00D4FF]", className)} aria-hidden><path d="M9 9 31 31M31 9 9 31" stroke="#00D4FF" strokeWidth="6" strokeLinecap="round" /></svg>;
}
export function OMark({ className }: { className?: string }) {
  return <svg viewBox="0 0 40 40" className={cn("drop-shadow-[0_0_10px_#805CFF]", className)} aria-hidden><circle cx="20" cy="20" r="12.5" fill="none" stroke="#805CFF" strokeWidth="6" /></svg>;
}

/** Renders the server's tic-tac-toe view. Seat 0 = X, seat 1 = O. Keys 1–9 place a mark. */
export function TicTacToeBoard({ view, mySeat, canMove, onMove }: BoardProps<TicTacToeView>) {
  useEffect(() => {
    if (!canMove) return;
    const onKey = (e: KeyboardEvent) => { const n = Number(e.key); if (n >= 1 && n <= 9 && view.board[n - 1] === null) onMove(n - 1); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return (
    <div className="mx-auto grid aspect-square w-full max-w-[440px] grid-cols-3 gap-2.5 rounded-3xl border border-line bg-gradient-to-br from-card to-bg-2 p-3 shadow-[0_24px_60px_-24px_rgb(128_92_255/.5)]" role="grid" aria-label="Tic-tac-toe board">
      {view.board.map((c, i) => {
        const win = view.winLine?.includes(i);
        const playable = canMove && c === null;
        return (
          <button key={i} type="button" role="gridcell" disabled={!playable} onClick={() => onMove(i)}
            aria-label={`Cell ${i + 1}: ${c === 0 ? "X" : c === 1 ? "O" : "empty"}`}
            className={cn("group grid place-items-center rounded-2xl bg-bg/70 shadow-[inset_0_2px_10px_rgb(0_0_0/.45)] transition-all",
              playable && "cursor-pointer hover:bg-violet/15", win && "bg-warning/15 ring-2 ring-warning", view.lastMove === i && !win && "ring-1 ring-white/15")}>
            {c === 0 && <XMark className={cn("h-3/5 w-3/5", view.lastMove === i && "animate-zoom")} />}
            {c === 1 && <OMark className={cn("h-3/5 w-3/5", view.lastMove === i && "animate-zoom")} />}
            {c === null && playable && mySeat !== null && (mySeat === 0 ? <XMark className="h-3/5 w-3/5 opacity-0 transition-opacity group-hover:opacity-25" /> : <OMark className="h-3/5 w-3/5 opacity-0 transition-opacity group-hover:opacity-25" />)}
          </button>
        );
      })}
    </div>
  );
}
