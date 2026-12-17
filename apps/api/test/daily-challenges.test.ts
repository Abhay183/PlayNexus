import { test } from "node:test";
import assert from "node:assert/strict";
import { liveStreak, nextStreak, pickDailyGames, rng, seedForDay, targetFor, TIERS } from "../src/progression/daily-challenges";

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const games = [
  { id: "a", category: "arcade" }, { id: "b", category: "arcade" }, { id: "c", category: "puzzle" },
  { id: "d", category: "puzzle" }, { id: "e", category: "sports" }, { id: "f", category: "word" },
  { id: "g", category: null }, { id: "h", category: "racing" },
];

test("rng is deterministic per seed and stays in [0, 1)", () => {
  const a = rng(42), b = rng(42);
  for (let i = 0; i < 100; i++) {
    const x = a();
    assert.equal(x, b());
    assert.ok(x >= 0 && x < 1);
  }
});

test("the same day always picks the same games, whatever order the database returns them in", () => {
  const seed = seedForDay("2026-12-17");
  const one = pickDailyGames(games, seed, 3).map((g) => g.id);
  const two = pickDailyGames([...games].reverse(), seed, 3).map((g) => g.id);
  assert.deepEqual(one, two);
  assert.equal(new Set(one).size, 3);
});

test("different days give different line-ups", () => {
  const lineups = new Set<string>();
  for (let d = 1; d <= 20; d++) lineups.add(pickDailyGames(games, seedForDay(`2026-12-${String(d).padStart(2, "0")}`), 3).map((g) => g.id).join(","));
  assert.ok(lineups.size >= 10, `only ${lineups.size} distinct line-ups in 20 days`);
});

test("picks avoid yesterday's games and repeat genres while the catalogue allows it", () => {
  for (let d = 1; d <= 28; d++) {
    const picked = pickDailyGames(games, seedForDay(`2026-11-${String(d).padStart(2, "0")}`), 3, new Set(["a", "c", "e"]));
    assert.ok(picked.every((g) => !["a", "c", "e"].includes(g.id)));
    const genres = picked.map((g) => g.category).filter(Boolean);
    assert.equal(new Set(genres).size, genres.length);
  }
});

test("a small catalogue still fills every slot", () => {
  const small = [{ id: "x", category: "arcade" }, { id: "y", category: "arcade" }];
  assert.equal(pickDailyGames(small, 1, 3, new Set(["x"])).length, 2);
  assert.equal(pickDailyGames(games, 7, 3, new Set(games.map((g) => g.id))).length, 3);
});

test("targets rise with the tier and follow real scores once there are enough", () => {
  const scores = Array.from({ length: 100 }, (_, i) => (i + 1) * 10); // 10..1000
  const [easy, medium, hard] = TIERS.map((t) => targetFor(t.tier, scores, 20, null));
  assert.ok(easy < medium && medium < hard);
  assert.equal(medium, scores[60]);
});

test("thin data falls back to a share of the score ceiling, and targets respect maxScore", () => {
  const [easy, , hard] = TIERS.map((t) => targetFor(t.tier, [5, 6], 20, null));
  assert.ok(easy >= 10 && easy < hard);
  assert.equal(targetFor("HARD", [], 1000, 500), 450);
  assert.equal(targetFor("EASY", [], 0.01, null), 10);
});

test("challenge streak: same day holds, next day extends, a gap restarts", () => {
  const today = day("2026-12-17");
  assert.deepEqual(nextStreak(day("2026-12-17"), today, 4), { current: 4, extended: false });
  assert.deepEqual(nextStreak(day("2026-12-16"), today, 4), { current: 5, extended: true });
  assert.deepEqual(nextStreak(day("2026-12-14"), today, 4), { current: 1, extended: true });
  assert.deepEqual(nextStreak(null, today, 0), { current: 1, extended: true });
});

test("the visible streak is already zero once a full day was missed", () => {
  const today = day("2026-12-17");
  assert.equal(liveStreak(day("2026-12-17"), today, 3), 3);
  assert.equal(liveStreak(day("2026-12-16"), today, 3), 3);
  assert.equal(liveStreak(day("2026-12-15"), today, 3), 0);
  assert.equal(liveStreak(null, today, 0), 0);
});
