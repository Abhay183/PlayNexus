import { createHash } from "crypto";
import { verifyProof } from "./chroma-clash-engine";

/**
 * Server-side replay verifiers for games whose rounds are fully deterministic from a
 * server-issued seed. For these games the client's claimed score is never trusted: the
 * submitted action log is re-played with the same engine the browser runs, and the score
 * it produces is the only score accepted.
 */
export type Difficulty = "EASY" | "NORMAL" | "HARD";
export type ReplayVerdict = { ok: true; score: number; won: boolean } | { ok: false; reason: string; detail?: string };
type Verifier = (seed: string, difficulty: Difficulty, proof: unknown) => ReplayVerdict;

const VERIFIERS: Record<string, Verifier> = {
  "chroma-clash": (seed, difficulty, proof) => {
    const v = verifyProof(seed, difficulty, proof);
    return v.ok ? { ok: true, score: v.score, won: v.won } : { ok: false, reason: v.reason, detail: v.detail };
  },
};

/** Own-property lookup so keys like "constructor" never resolve to Object.prototype members. */
export function replayVerifier(moduleKey: string): Verifier | undefined {
  return Object.hasOwn(VERIFIERS, moduleKey) ? VERIFIERS[moduleKey] : undefined;
}

/**
 * Seed for a session, derived from its server-generated id. The client learns it only after the
 * session exists, so it cannot pick a favourable deal; the server re-derives it when verifying.
 */
export function sessionSeed(sessionId: string): string {
  return createHash("sha256").update(`pn-session-seed:${sessionId}`).digest("hex").slice(0, 32);
}
