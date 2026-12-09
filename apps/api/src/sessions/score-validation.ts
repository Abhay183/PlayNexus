/**
 * Server-side plausibility checks for single-player scores.
 *
 * Browser games run on the player's machine, so a determined cheater can always
 * forge a request. These checks make forging pointless for leaderboards by
 * bounding what is accepted using server-measured time:
 *  - the session must have been started via the API (server timestamp),
 *  - it must last at least minSessionSec,
 *  - the score must not exceed maxScore or maxScorePerSecond × elapsed seconds,
 *  - each session can be submitted only once and expires after MAX_SESSION_HOURS.
 */
export const MAX_SESSION_HOURS = 6;
const GRACE_POINTS = 50;

export interface ScoreRules {
  minSessionSec: number;
  maxScore: number | null;
  maxScorePerSecond: number | null;
}

export type ValidationResult = { ok: true } | { ok: false; reason: string };

export function validateScore(score: number, durationSec: number, rules: ScoreRules): ValidationResult {
  if (!Number.isInteger(score) || score < 0) return { ok: false, reason: "invalid_score" };
  if (durationSec > MAX_SESSION_HOURS * 3600) return { ok: false, reason: "session_expired" };
  if (durationSec < rules.minSessionSec) return { ok: false, reason: "too_fast" };
  if (rules.maxScore !== null && score > rules.maxScore) return { ok: false, reason: "above_max_score" };
  if (rules.maxScorePerSecond !== null && score > rules.maxScorePerSecond * durationSec + GRACE_POINTS) {
    return { ok: false, reason: "score_rate_implausible" };
  }
  return { ok: true };
}
