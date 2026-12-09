"use client";
import { useEffect, useState } from "react";
import { cn } from "@/lib/format";
import type { BoardProps } from "../types";

export interface ConnectFourView { board: (0 | 1 | null)[]; turn: 0 | 1; lastMove: number | null; winLine: number[] | null; cols: number; rows: number }

export const DISC = ["bg-[radial-gradient(circle_at_35%_30%,#ffd98a,#ffb547_45%,#c77a12)]", "bg-[radial-gradient(circle_at_35%_30%,#ff9aae,#ff4d6d_45%,#b0203d)]"];
export const DISC_TEXT = ["text-warning", "text-danger"];

/** Four in a Row. Seat 0 = amber, seat 1 = red. Click a column or press 1–7. */
export function ConnectFourBoard({ view, mySeat, canMove, onMove }: BoardProps<ConnectFourView>) {
  const { cols, rows, board } = view;
  const [hover, setHover] = useState<number | null>(null);
  const full = (c: number) => board[c] !== null;

  useEffect(() => {
    if (!canMove) return;
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (Number.isInteger(n) && n >= 1 && n <= cols && !full(n - 1)) onMove(n - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="mx-auto w-full max-w-[560px] select-none">
      {/* Drop preview row */}
      <div className="mb-2 grid gap-1.5 px-2 sm:gap-2 sm:px-3" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }} aria-hidden>
        {Array.from({ length: cols }, (_, c) => (
          <div key={c} className="aspect-square p-[8%]">
            {canMove && hover === c && !full(c) && mySeat !== null && <div className={cn("h-full w-full animate-[fade_.15s_ease-out] rounded-full opacity-70", DISC[mySeat])} />}
          </div>
        ))}
      </div>
      <div
        className="relative rounded-[22px] border border-[#6f86ff]/40 bg-gradient-to-b from-[#3554d1] to-[#1d2f86] p-2 sm:p-3 shadow-[0_24px_60px_-20px_rgb(53_84_209/.7),inset_0_2px_0_rgb(255_255_255/.15)]"
        role="grid" aria-label="Four in a Row board"
      >
        <div className="grid gap-1.5 sm:gap-2" style={{ gridTemplateColumns: `repeat(${cols}, 1fr)` }} onMouseLeave={() => setHover(null)}>
          {Array.from({ length: cols }, (_, c) => (
            <button
              key={c} type="button" disabled={!canMove || full(c)} onClick={() => onMove(c)} onMouseEnter={() => setHover(c)} onFocus={() => setHover(c)}
              aria-label={`Drop in column ${c + 1}${full(c) ? " (full)" : ""}`}
              className={cn("grid gap-1.5 sm:gap-2 rounded-xl transition-colors", canMove && !full(c) && "cursor-pointer hover:bg-white/10")}
              style={{ gridTemplateRows: `repeat(${rows}, 1fr)` }}
            >
              {Array.from({ length: rows }, (_, r) => {
                const i = r * cols + c, v = board[i];
                const win = view.winLine?.includes(i);
                return (
                  <span key={r} className="relative block aspect-square rounded-full bg-[#090b14] shadow-[inset_0_4px_8px_rgb(0_0_0/.7)]">
                    {v !== null && (
                      <span
                        className={cn(
                          "absolute inset-[6%] rounded-full shadow-[inset_0_-4px_6px_rgb(0_0_0/.25)]", DISC[v],
                          view.lastMove === i && "animate-[c4drop_.45s_cubic-bezier(.3,1.4,.6,1)]",
                          win && "ring-4 ring-white/90 animate-[glow_1.4s_ease-in-out_infinite]",
                        )}
                        style={{ ["--drop" as string]: `-${(r + 1) * 115}%` }}
                      />
                    )}
                  </span>
                );
              })}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-3 text-center text-xs text-muted">Click a column or press <kbd className="rounded border border-line bg-bg-2 px-1">1</kbd>–<kbd className="rounded border border-line bg-bg-2 px-1">{cols}</kbd> to drop a disc.</p>
    </div>
  );
}
