import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { validateScore } from "../src/sessions/score-validation";
import { levelForXp, levelProgress, xpForLevel, xpForRun } from "../src/progression/levels";
import { ticTacToe } from "../src/multiplayer/engines/tic-tac-toe";
import { sniffImage } from "../src/media/media.service";
import { can, ROLE_RANK } from "../src/common/permissions";
import { periodStart } from "../src/common/dates";

describe("score validation", () => {
  const rules = { minSessionSec: 5, maxScore: 1000, maxScorePerSecond: 10 };
  it("accepts plausible scores", () => assert.deepEqual(validateScore(100, 20, rules), { ok: true }));
  it("rejects runs shorter than the minimum", () => assert.equal((validateScore(10, 4, rules) as { reason: string }).reason, "too_fast"));
  it("rejects scores above the hard cap", () => assert.equal((validateScore(1001, 9999, rules) as { reason: string }).reason, "above_max_score"));
  it("rejects implausible score rates (with grace)", () => {
    assert.deepEqual(validateScore(10 * 30 + 50, 30, rules), { ok: true });
    assert.equal((validateScore(10 * 30 + 51, 30, rules) as { reason: string }).reason, "score_rate_implausible");
  });
  it("rejects negative / fractional scores", () => {
    assert.equal(validateScore(-1, 30, rules).ok, false);
    assert.equal(validateScore(1.5, 30, rules).ok, false);
  });
  it("rejects expired sessions", () => assert.equal((validateScore(1, 7 * 3600, rules) as { reason: string }).reason, "session_expired"));
  it("allows unbounded rules", () => assert.equal(validateScore(10 ** 8, 10, { minSessionSec: 3, maxScore: null, maxScorePerSecond: null }).ok, true));
});

describe("levels", () => {
  it("curve thresholds", () => {
    assert.equal(xpForLevel(1), 0);
    assert.equal(xpForLevel(2), 100);
    assert.equal(xpForLevel(5), 1000);
  });
  it("level for xp is consistent with thresholds", () => {
    for (let l = 1; l < 60; l++) {
      assert.equal(levelForXp(xpForLevel(l)), l, `exact threshold L${l}`);
      if (l > 1) assert.equal(levelForXp(xpForLevel(l) - 1), l - 1, `just below L${l}`);
    }
  });
  it("progress is within [0,1)", () => {
    const p = levelProgress(250);
    assert.equal(p.level, 2);
    assert.ok(p.progress >= 0 && p.progress < 1);
  });
  it("run XP is bounded", () => {
    assert.equal(xpForRun(0, false), 10);
    assert.equal(xpForRun(100_000, true), 10 + 40 + 15);
  });
});

describe("tic-tac-toe engine (server-authoritative)", () => {
  const play = (moves: [number, number][]) => {
    let s = ticTacToe.init();
    for (const [seat, cell] of moves) {
      const r = ticTacToe.apply(s, seat, cell);
      if ("error" in r) return { error: r.error, s };
      s = r.state;
    }
    return { s };
  };
  it("enforces turn order", () => assert.equal(play([[1, 0]]).error, "Not your turn"));
  it("rejects occupied cells", () => assert.equal(play([[0, 4], [1, 4]]).error, "Cell is taken"));
  it("detects a win", () => {
    const { s } = play([[0, 0], [1, 3], [0, 1], [1, 4], [0, 2]]);
    assert.deepEqual(ticTacToe.outcome(s), { winnerSeat: 0, reason: "win" });
    assert.equal(play([[0, 0], [1, 3], [0, 1], [1, 4], [0, 2], [1, 5]]).error, "Game is over");
  });
  it("detects a draw", () => {
    const { s } = play([[0, 0], [1, 1], [0, 2], [1, 4], [0, 3], [1, 5], [0, 7], [1, 6], [0, 8]]);
    assert.deepEqual(ticTacToe.outcome(s), { winnerSeat: null, reason: "draw" });
  });
  it("parses only valid cell indexes", () => {
    for (const bad of [-1, 9, 1.5, "4", null, {}]) assert.equal(ticTacToe.parseMove(bad), null);
    assert.equal(ticTacToe.parseMove(8), 8);
  });
});

describe("upload sniffing", () => {
  it("recognises real image signatures only", () => {
    assert.equal(sniffImage(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0])), "image/png");
    assert.equal(sniffImage(Buffer.from([0xff, 0xd8, 0xff, 0xe0])), "image/jpeg");
    assert.equal(sniffImage(Buffer.from("RIFF0000WEBPVP8 ")), "image/webp");
    assert.equal(sniffImage(Buffer.from("<svg onload=alert(1)>")), null);
    assert.equal(sniffImage(Buffer.from("GIF89a")), null);
  });
});

describe("permissions", () => {
  it("regular users have no admin permissions", () => assert.equal(can("USER", "admin.dashboard"), false));
  it("only super admins manage roles", () => {
    assert.equal(can("ADMIN", "users.roles"), false);
    assert.equal(can("SUPER_ADMIN", "users.roles"), true);
  });
  it("support cannot moderate", () => assert.equal(can("SUPPORT", "users.moderate"), false));
  it("role ranks are strictly ordered", () => assert.ok(ROLE_RANK.USER < ROLE_RANK.SUPPORT && ROLE_RANK.SUPPORT < ROLE_RANK.MODERATOR && ROLE_RANK.MODERATOR < ROLE_RANK.ADMIN && ROLE_RANK.ADMIN < ROLE_RANK.SUPER_ADMIN));
});

describe("leaderboard periods (UTC)", () => {
  const now = new Date("2026-12-09T15:30:00Z"); // Wednesday
  it("daily starts at UTC midnight", () => assert.equal(periodStart("daily", now)!.toISOString(), "2026-12-09T00:00:00.000Z"));
  it("weekly starts Monday", () => assert.equal(periodStart("weekly", now)!.toISOString(), "2026-12-07T00:00:00.000Z"));
  it("monthly starts on the 1st", () => assert.equal(periodStart("monthly", now)!.toISOString(), "2026-12-01T00:00:00.000Z"));
  it("all-time has no start", () => assert.equal(periodStart("all", now), null));
});
