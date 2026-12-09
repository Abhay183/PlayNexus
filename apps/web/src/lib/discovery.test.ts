/**
 * Unit tests for the pure discovery scorer.
 * The web app has no test runner, so these use Node's built-in runner via the API's tsx loader:
 *   cd apps/api && node --import tsx --test ../web/src/lib/discovery.test.ts
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildShelves, detectDevice, parseAnswers, rankGames, sessionLength, whyLine,
  type ScoreContext, type ScoredInput,
} from "./discovery";

const NOW = Date.parse("2026-12-08T12:00:00Z");

function game(slug: string, over: Partial<ScoredInput> = {}): ScoredInput {
  return {
    id: slug, slug, title: slug, shortDescription: "", thumbnailUrl: null, accentColor: "#805CFF",
    multiplayer: false, singlePlayer: true, difficulty: "NORMAL", moduleKey: slug, featured: false,
    playCount: 0, rating: null, ratingCount: 0, createdAt: "2026-01-01T00:00:00Z",
    category: null, categories: [], supportsTouch: true, supportsKeyboard: true, pointerControls: true,
    minSessionSec: 3, engine: "canvas", sessionSamples: 0, medianSessionSec: null, topScore: null,
    lightweight: false, hasHardMode: false,
    ...over,
  };
}
const cats = (...slugs: string[]) => slugs.map((s) => ({ slug: s, name: s }));
const ctx = (over: Partial<ScoreContext> = {}): ScoreContext => ({ now: NOW, openRooms: {}, ...over });

const CATALOG: ScoredInput[] = [
  game("runner", { categories: cats("endless-runner", "action"), playCount: 50, hasHardMode: true }),
  game("chess", { categories: cats("board", "strategy"), multiplayer: true, playCount: 40, hasHardMode: true }),
  game("duel", { categories: cats("sports"), multiplayer: true, singlePlayer: false, difficulty: "EASY", playCount: 10 }),
  game("quiz", { categories: cats("educational", "brain"), lightweight: true, medianSessionSec: 60, sessionSamples: 7, playCount: 5 }),
  game("sudoku", { categories: cats("puzzle", "logic"), playCount: 2, supportsTouch: false }),
  game("memory", { categories: cats("brain", "casual"), difficulty: "EASY", playCount: 1, createdAt: "2026-12-07T00:00:00Z" }),
];

test("session length uses the real median only when supplied, else a labelled genre estimate", () => {
  assert.deepEqual(sessionLength({ medianSessionSec: 60, sessionSamples: 7, categories: cats("board") }), { bucket: "short", source: "measured", medianSec: 60, samples: 7 });
  assert.equal(sessionLength({ medianSessionSec: 600, sessionSamples: 9, categories: [] }).bucket, "medium");
  assert.equal(sessionLength({ medianSessionSec: 1800, sessionSamples: 9, categories: [] }).bucket, "long");
  assert.deepEqual(sessionLength({ medianSessionSec: null, sessionSamples: 3, categories: cats("board") }), { bucket: "long", source: "genre", medianSec: null, samples: 3 });
  assert.equal(sessionLength({ medianSessionSec: null, sessionSamples: 0, categories: cats("puzzle") }).bucket, "medium");
  assert.equal(sessionLength({ medianSessionSec: null, sessionSamples: 0, categories: cats("arcade") }).bucket, "short");
  // primary category wins over secondary tags
  assert.equal(sessionLength({ medianSessionSec: null, sessionSamples: 0, category: { slug: "cricket", name: "Cricket" }, categories: cats("cricket", "strategy") }).bucket, "short");
  assert.equal(sessionLength({ medianSessionSec: null, sessionSamples: 0, category: { slug: "board", name: "Board" }, categories: cats("board") }).bucket, "long");
});

test("is deterministic", () => {
  const a = { mood: "quick" as const, controls: "touch" as const };
  const r1 = rankGames(CATALOG, a, ctx()).map((s) => [s.game.slug, s.score]);
  const r2 = rankGames([...CATALOG].reverse(), a, ctx()).map((s) => [s.game.slug, s.score]);
  assert.deepEqual(r1, r2);
});

test("hard filters: solo, multiplayer, controls", () => {
  assert.ok(!rankGames(CATALOG, { mode: "solo" }, ctx()).some((s) => s.game.slug === "duel"));
  assert.deepEqual(rankGames(CATALOG, { mode: "multi" }, ctx()).map((s) => s.game.slug).sort(), ["chess", "duel"]);
  assert.ok(!rankGames(CATALOG, { controls: "touch" }, ctx()).some((s) => s.game.slug === "sudoku"));
  assert.ok(rankGames(CATALOG, { mood: "friends" }, ctx()).every((s) => s.game.multiplayer));
});

test("quick + short prefers measured short games and explains with the real median", () => {
  const r = rankGames(CATALOG, { mood: "quick", time: "short" }, ctx());
  const quiz = r.find((s) => s.game.slug === "quiz")!;
  assert.match(whyLine(quiz), /Typical run ~1 min \(7 real plays\)/);
  // a long strategy game is pushed below every short game
  const idx = (slug: string) => r.findIndex((s) => s.game.slug === slug);
  assert.ok(idx("chess") > idx("runner") && idx("chess") > idx("quiz"));
});

test("something new boosts unplayed games for logged-in users only", () => {
  const user = { played: new Set(["runner", "chess"]), favorites: new Set<string>() };
  const r = rankGames(CATALOG, { mood: "new" }, ctx({ user }));
  const top = r[0];
  assert.ok(!user.played.has(top.game.slug));
  assert.match(whyLine(top), /You haven't played it yet/);
  const runner = r.find((s) => s.game.slug === "runner")!;
  assert.ok(!whyLine(runner).includes("haven't played"));
  // guests never see a "you haven't played" claim
  for (const s of rankGames(CATALOG, { mood: "new" }, ctx())) assert.ok(!whyLine(s).includes("haven't played"));
  // recency comes from createdAt
  assert.match(whyLine(r.find((s) => s.game.slug === "memory")!), /Added recently/);
});

test("play with friends ranks games with real open rooms first and states the count", () => {
  const r = rankGames(CATALOG, { mood: "friends" }, ctx({ openRooms: { duel: 2 } }));
  assert.equal(r[0].game.slug, "duel");
  assert.match(whyLine(r[0]), /2 open rooms right now/);
  const none = rankGames(CATALOG, { mood: "friends" }, ctx());
  for (const s of none) assert.ok(!/open room/.test(whyLine(s)));
});

test("low-end device favours lightweight DOM games and demotes fast action", () => {
  const r = rankGames(CATALOG, { device: "low" }, ctx());
  assert.equal(r[0].game.slug, "quiz");
  assert.equal(r.at(-1)!.game.slug, "runner");
  // detected tier is used when no override is given
  assert.equal(rankGames(CATALOG, {}, ctx({ detectedDevice: "low" }))[0].game.slug, "quiz");
  // explicit override beats detection
  assert.notEqual(rankGames(CATALOG, { device: "high" }, ctx({ detectedDevice: "low" }))[0].game.slug, "quiz");
});

test("beginner prefers EASY games", () => {
  const r = rankGames(CATALOG, { skill: "beginner", mode: "solo" }, ctx());
  assert.equal(r[0].game.slug, "memory");
  assert.match(whyLine(r[0]), /Easy to pick up/);
});

test("why line never contains silent tie-break or negative reasons, max 3 items", () => {
  for (const s of rankGames(CATALOG, { mood: "relaxing", time: "long", skill: "experienced", controls: "keyboard", device: "low" }, ctx())) {
    const parts = whyLine(s) ? whyLine(s).split(" · ") : [];
    assert.ok(parts.length <= 3);
    for (const p of parts) assert.ok(p.length > 0);
    assert.ok(!/Fast-moving|Usually takes longer|Long sessions/.test(whyLine(s)));
  }
});

test("ratings only cited with enough real ratings", () => {
  const g = [game("a", { rating: 4.8, ratingCount: 2 }), game("b", { rating: 4.5, ratingCount: 3 })];
  const r = rankGames(g, {}, ctx());
  assert.ok(!whyLine(r.find((s) => s.game.slug === "a")!).includes("Rated"));
  assert.match(whyLine(r.find((s) => s.game.slug === "b")!), /Rated 4\.5 by 3 players/);
});

test("shelves", () => {
  const s = buildShelves(CATALOG, { duel: 1 });
  assert.deepEqual(s.quick.map((g) => g.slug), ["quiz", "runner", "duel"]); // measured first
  assert.deepEqual(s.long.map((g) => g.slug), ["chess"]);
  assert.deepEqual(s.tenMinute.map((g) => g.slug).sort(), ["memory", "sudoku"]);
  assert.deepEqual(s.beginner.map((g) => g.slug), ["duel", "memory"]);
  assert.deepEqual(s.light.map((g) => g.slug), ["quiz"]);
  assert.deepEqual(s.openRooms.map((g) => g.slug), ["duel"]);
  assert.deepEqual(buildShelves(CATALOG, {}).openRooms, []);
  assert.deepEqual(s.challenging.map((g) => g.slug), ["runner", "chess"]);
});

test("device detection is conservative", () => {
  assert.equal(detectDevice({ cores: 2, memoryGb: 4 }).tier, "low");
  assert.equal(detectDevice({ cores: 8, memoryGb: 1 }).tier, "low");
  assert.equal(detectDevice({ cores: 8, memoryGb: 8, saveData: true }).tier, "low");
  assert.equal(detectDevice({ cores: 8, memoryGb: 8 }).tier, "high");
  assert.equal(detectDevice({ cores: 4, memoryGb: 8 }).tier, "standard");
  const unknown = detectDevice({});
  assert.equal(unknown.tier, "standard");
  assert.equal(unknown.confident, false);
  assert.ok(unknown.notes.some((n) => n.includes("doesn't share")));
  assert.equal(detectDevice({ coarsePointer: true }).touchPrimary, true);
});

test("parseAnswers drops junk from storage", () => {
  assert.deepEqual(parseAnswers({ mood: "quick", time: "forever", controls: "touch", extra: 1 }), { mood: "quick", controls: "touch" });
  assert.deepEqual(parseAnswers("nope"), {});
  assert.deepEqual(parseAnswers(null), {});
});

test("online-only games are not led with unless the user wants people", () => {
  const g = [game("duo", { multiplayer: true, singlePlayer: false, playCount: 99 }), game("solo", { playCount: 1 })];
  assert.equal(rankGames(g, { mood: "quick" }, ctx())[0].game.slug, "solo");
  assert.equal(rankGames(g, { mood: "friends" }, ctx())[0].game.slug, "duo");
});
