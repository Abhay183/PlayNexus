/**
 * Cipher Crack – pure rules (no DOM): difficulty configs, code generation,
 * feedback scoring (exact / partial, repeat-safe), consistency filtering and vault scoring.
 * Unit-tested by a node script (feedback with repeated symbols, generator invariants, solvability).
 */
import type { Difficulty } from "../types";

export interface ModeConfig {
  slots: number;
  symbols: number;
  repeats: boolean;
  attempts: number;
  /** Score multiplier for the attempts part of the vault score. */
  factor: number;
}

export const MODES: Record<Difficulty, ModeConfig> = {
  EASY: { slots: 4, symbols: 6, repeats: false, attempts: 10, factor: 1 },
  NORMAL: { slots: 4, symbols: 6, repeats: true, attempts: 10, factor: 1.5 },
  HARD: { slots: 5, symbols: 8, repeats: true, attempts: 10, factor: 2 },
};

export const VAULTS_PER_RUN = 3;
export const TIME_BONUS_MAX = 200;
export const TIME_BONUS_WINDOW_SEC = 180;

export type Code = readonly number[];
export interface Feedback { exact: number; partial: number }

/**
 * Exact = right symbol in the right slot. Partial = right symbol in a wrong slot.
 * Repeats are handled by counting symbol multiplicities: the total number of matched
 * symbols is sum over symbols of min(count in guess, count in secret); partial is that minus exact.
 */
export function feedback(guess: Code, secret: Code): Feedback {
  if (guess.length !== secret.length) throw new Error("guess/secret length mismatch");
  let exact = 0;
  const cg = new Map<number, number>(), cs = new Map<number, number>();
  for (let i = 0; i < guess.length; i++) {
    if (guess[i] === secret[i]) exact++;
    cg.set(guess[i], (cg.get(guess[i]) ?? 0) + 1);
    cs.set(secret[i], (cs.get(secret[i]) ?? 0) + 1);
  }
  let common = 0;
  for (const [sym, n] of cg) common += Math.min(n, cs.get(sym) ?? 0);
  return { exact, partial: common - exact };
}

export function randomCode(mode: ModeConfig, rnd: () => number = Math.random): number[] {
  if (mode.repeats) return Array.from({ length: mode.slots }, () => Math.floor(rnd() * mode.symbols));
  const pool = Array.from({ length: mode.symbols }, (_, i) => i);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, mode.slots);
}

/** Every code valid for the mode (360 on Easy, 1296 on Normal, 32768 on Hard). */
export function allCodes(mode: ModeConfig): number[][] {
  const out: number[][] = [];
  const cur: number[] = [];
  const rec = () => {
    if (cur.length === mode.slots) { out.push([...cur]); return; }
    for (let s = 0; s < mode.symbols; s++) {
      if (!mode.repeats && cur.includes(s)) continue;
      cur.push(s); rec(); cur.pop();
    }
  };
  rec();
  return out;
}

export function isConsistent(code: Code, history: readonly { guess: Code; fb: Feedback }[]): boolean {
  for (const h of history) {
    const f = feedback(h.guess, code);
    if (f.exact !== h.fb.exact || f.partial !== h.fb.partial) return false;
  }
  return true;
}

/** Codes still possible after the given guesses (used for the Easy learning aid). */
export function filterCandidates(cands: readonly Code[], guess: Code, fb: Feedback): Code[] {
  return cands.filter((c) => {
    const f = feedback(guess, c);
    return f.exact === fb.exact && f.partial === fb.partial;
  });
}

export function timeBonus(elapsedSec: number): number {
  return Math.round(TIME_BONUS_MAX * Math.max(0, 1 - elapsedSec / TIME_BONUS_WINDOW_SEC));
}

/** Points for a vault cracked on guess number `guessesUsed` (1-based). Failed vault = 0. */
export function vaultScore(mode: ModeConfig, guessesUsed: number, elapsedSec: number): { base: number; bonus: number; total: number } {
  const remaining = Math.max(0, mode.attempts - guessesUsed);
  const base = Math.round((remaining + 1) * 100 * mode.factor);
  const bonus = timeBonus(elapsedSec);
  return { base, bonus, total: base + bonus };
}
