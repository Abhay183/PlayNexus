import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import {
  apply, card, cardPoints, DECK, handPoints, humanScore, legalPlays, makeProof, newGame, normaliseConfig, roundPoints,
  RuleError, verifyProof, whyIllegal, type Difficulty, type State, type Suit,
} from "../src/sessions/replays/chroma-clash-engine";
import { replayVerifier, sessionSeed } from "../src/sessions/replays";
import { SessionsService } from "../src/sessions/sessions.service";

const DIFFS: Difficulty[] = ["EASY", "NORMAL", "HARD"];

/** Tiny deterministic PRNG for the scripted "human" (separate from the engine's streams). */
function lcg(seed: number) { let x = seed >>> 0; return (n: number) => { x = (Math.imul(x, 1664525) + 1013904223) >>> 0; return x % n; }; }

/** Every card is in exactly one place. */
function assertConserved(s: State) {
  const all = [...s.drawPile, ...s.discard, ...s.seats.flatMap((x) => x.hand)].sort((a, b) => a - b);
  assert.equal(all.length, 108);
  all.forEach((id, i) => assert.equal(id, i));
}

/** Plays a full round with a random-but-legal scripted human; checks invariants after every entry. */
function playRound(seed: string, players: number, difficulty: Difficulty, stacking: boolean, rnd = lcg(7)) {
  const s = newGame(seed, normaliseConfig(players, difficulty, stacking));
  let guard = 0;
  while (s.phase !== "over") {
    assert.ok(++guard < 5000, "round must terminate");
    if (s.turn !== 0) {
      if (s.uncalled !== null && s.uncalled !== 0 && rnd(3) === 0) apply(s, "k");
      else apply(s, "a");
    } else if (s.phase === "drawn") {
      if (rnd(2) === 0) apply(s, "s");
      else apply(s, `p${s.drawn}${card(s.drawn!).suit < 0 ? `.${rnd(4)}` : ""}`);
    } else {
      const legal = legalPlays(s, 0);
      if (legal.length && rnd(10) < 8) {
        const id = legal[rnd(legal.length)];
        apply(s, `p${id}${card(id).suit < 0 ? `.${rnd(4)}` : ""}`);
        if (s.uncalled === 0 && rnd(10) < 7) apply(s, "l");
      } else apply(s, "d");
    }
    assertConserved(s);
    assert.ok(s.color >= 0 && s.color <= 3);
    for (const seat of s.seats) assert.ok(seat.hand.length >= 0);
  }
  return s;
}

describe("chroma clash: engine copy", () => {
  it("keeps the server engine byte-identical to the web copy", () => {
    const web = readFileSync(join(__dirname, "../../web/src/games/chroma-clash/engine.ts"), "utf8");
    const api = readFileSync(join(__dirname, "../src/sessions/replays/chroma-clash-engine.ts"), "utf8");
    assert.equal(api.slice(api.indexOf("*/\n") + 3), web);
  });
});

describe("chroma clash: deck & deal", () => {
  it("has the 108-card composition", () => {
    assert.equal(DECK.length, 108);
    for (let s = 0; s < 4; s++) {
      const suit = DECK.filter((c) => c.suit === s);
      assert.equal(suit.length, 25);
      assert.equal(suit.filter((c) => c.kind === "num" && c.value === 0).length, 1);
      for (let v = 1; v <= 9; v++) assert.equal(suit.filter((c) => c.kind === "num" && c.value === v).length, 2);
      for (const k of ["skip", "rev", "draw2"]) assert.equal(suit.filter((c) => c.kind === k).length, 2);
    }
    assert.equal(DECK.filter((c) => c.kind === "wild").length, 4);
    assert.equal(DECK.filter((c) => c.kind === "wild4").length, 4);
    assert.equal(DECK.reduce((sum, c) => sum + cardPoints(c), 0), 1240);
  });
  it("deals 7 each and turns up a number card, deterministically from the seed", () => {
    for (const players of [2, 3, 4]) {
      const a = newGame("seed-a", normaliseConfig(players, "NORMAL", false));
      const b = newGame("seed-a", normaliseConfig(players, "NORMAL", false));
      const c = newGame("seed-b", normaliseConfig(players, "NORMAL", false));
      assert.equal(a.seats.length, players);
      a.seats.forEach((seat) => assert.equal(seat.hand.length, 7));
      assert.equal(card(a.discard[0]).kind, "num");
      assert.equal(a.color, card(a.discard[0]).suit);
      assert.deepEqual(a.seats.map((x) => x.hand), b.seats.map((x) => x.hand));
      assert.deepEqual(a.drawPile, b.drawPile);
      assert.notDeepEqual(a.seats[0].hand, c.seats[0].hand);
      assertConserved(a);
    }
  });
});

/** A hand-built position: you hold `hand`, the pile shows `topId` in `color`. */
function position(hand: number[], topId: number, color: Suit, players = 3, stacking = false): State {
  const s = newGame("pos", normaliseConfig(players, "NORMAL", stacking));
  const used = new Set([...hand, topId]);
  const rest = DECK.map((c) => c.id).filter((id) => !used.has(id));
  s.seats[0].hand = hand.slice();
  for (let i = 1; i < players; i++) s.seats[i].hand = rest.splice(0, 7);
  s.discard = [topId];
  s.drawPile = rest;
  s.color = color;
  return s;
}
const find = (pred: (c: (typeof DECK)[number]) => boolean, skip = 0) => DECK.filter(pred)[skip].id;
const V5 = find((c) => c.suit === 0 && c.value === 5);
const C5 = find((c) => c.suit === 1 && c.value === 5);
const C7 = find((c) => c.suit === 1 && c.value === 7);
const A2 = find((c) => c.suit === 2 && c.value === 2);
const VSKIP = find((c) => c.suit === 0 && c.kind === "skip");
const CSKIP = find((c) => c.suit === 1 && c.kind === "skip");
const VREV = find((c) => c.suit === 0 && c.kind === "rev");
const VD2 = find((c) => c.suit === 0 && c.kind === "draw2");
const CD2 = find((c) => c.suit === 1 && c.kind === "draw2");
const WILD = find((c) => c.kind === "wild");
const W4 = find((c) => c.kind === "wild4");

describe("chroma clash: rules", () => {
  it("matches colour, number or symbol", () => {
    const s = position([C5, C7, A2, CSKIP, WILD], V5, 0);
    assert.equal(whyIllegal(s, 0, C5), null, "same number");
    assert.match(whyIllegal(s, 0, C7)!, /Needs Violet or a 5/);
    assert.equal(whyIllegal(s, 0, WILD), null);
    const t = position([CSKIP, A2], VSKIP, 0);
    assert.equal(whyIllegal(t, 0, CSKIP), null, "same symbol");
    assert.notEqual(whyIllegal(t, 0, A2), null);
    assert.equal(whyIllegal(t, 1, CSKIP), "Wait for your turn");
  });
  it("allows Wild +4 only without a card of the current colour", () => {
    assert.match(whyIllegal(position([W4, V5], C7, 0), 0, W4)!, /no Violet card/);
    assert.equal(whyIllegal(position([W4, C5], A2, 2), 0, W4), null);
  });
  it("needs a colour for wilds and rejects one for other cards", () => {
    const s = position([WILD, C5, C7], V5, 0);
    assert.throws(() => apply(s, `p${WILD}`), RuleError);
    assert.throws(() => apply(s, `p${C5}.1`), RuleError);
    apply(s, `p${WILD}.2`);
    assert.equal(s.color, 2);
    assert.equal(s.turn, 1);
  });
  it("+2 makes the next player draw 2 and lose their turn", () => {
    const s = position([VD2, C5, C7], V5, 0, 3);
    const before = s.seats[1].hand.length;
    apply(s, `p${VD2}`);
    assert.equal(s.seats[1].hand.length, before + 2);
    assert.equal(s.turn, 2);
  });
  it("Wild +4 makes the next player draw 4 and lose their turn", () => {
    const s = position([W4, C5, C7], A2, 2, 4);
    apply(s, `p${W4}.1`);
    assert.equal(s.seats[1].hand.length, 11);
    assert.equal(s.turn, 2);
    assert.equal(s.color, 1);
  });
  it("Skip skips; Reverse flips direction, and acts as Skip with 2 players", () => {
    const s = position([VSKIP, C5, C7], V5, 0, 4);
    apply(s, `p${VSKIP}`);
    assert.equal(s.turn, 2);
    const r = position([VREV, C5, C7], V5, 0, 4);
    apply(r, `p${VREV}`);
    assert.equal(r.dir, -1);
    assert.equal(r.turn, 3);
    const two = position([VREV, C5, C7], V5, 0, 2);
    apply(two, `p${VREV}`);
    assert.equal(two.turn, 0, "2 players: reverse = skip, you go again");
  });
  it("drawing: may play the drawn card if legal, otherwise the turn passes", () => {
    const s = position([C7], V5, 0, 2);
    s.drawPile.push(VSKIP); // next draw is a playable card
    apply(s, "d");
    assert.equal(s.phase, "drawn");
    assert.equal(s.drawn, VSKIP);
    assert.match(whyIllegal(s, 0, C7)!, /just drew/);
    apply(s, "s");
    assert.equal(s.turn, 1);
    const t = position([C7], V5, 0, 2);
    t.drawPile.push(A2); // not playable
    apply(t, "d");
    assert.equal(t.turn, 1);
    assert.equal(t.seats[0].hand.length, 2);
  });
  it("stacking (house rule): +2 on +2 accumulates, and the victim can take the lot", () => {
    const s = position([VD2, C5, C7], V5, 0, 2, true);
    s.seats[1].hand = [CD2, ...s.seats[1].hand.filter((id) => id !== CD2)];
    apply(s, `p${VD2}`);
    assert.equal(s.pending, 2);
    assert.equal(s.turn, 1);
    assert.equal(whyIllegal(s, 1, CD2), null);
    // Without stacking that same +2 lands immediately.
    const off = position([VD2, C5, C7], V5, 0, 2, false);
    apply(off, `p${VD2}`);
    assert.equal(off.pending, 0);
    assert.equal(off.turn, 0);
    // You can't play a normal card onto a pending +2: draw the penalty instead.
    const back = position([C5, C7, A2], VD2, 0, 2, true);
    back.pending = 4;
    assert.match(whyIllegal(back, 0, C5)!, /\+4 is coming/);
    apply(back, "d");
    assert.equal(back.seats[0].hand.length, 7);
    assert.equal(back.pending, 0);
    assert.equal(back.turn, 1);
  });
  it("Last card!: forgetting is catchable (draw 2), calling is safe", () => {
    const s = position([C5, C7], V5, 0, 3);
    apply(s, `p${C5}`);
    assert.equal(s.uncalled, 0);
    apply(s, "l");
    assert.equal(s.uncalled, null);
    assert.throws(() => apply(s, "l"), RuleError);
    // A CPU that forgot can be caught by you.
    const t = position([C5, C7, A2], V5, 0, 3);
    t.uncalled = 1;
    const before = t.seats[1].hand.length;
    apply(t, "k");
    assert.equal(t.seats[1].hand.length, before + 2);
    assert.throws(() => apply(t, "k"), RuleError);
  });
});

describe("chroma clash: scoring", () => {
  it("winner scores everything left in the other hands", () => {
    const s = position([C5], V5, 0, 3);
    s.seats[1].hand = [WILD, VSKIP, A2];
    s.seats[2].hand = [C7, W4];
    assert.equal(handPoints(s.seats[1].hand), 50 + 20 + 2);
    apply(s, `p${C5}`);
    assert.equal(s.phase, "over");
    assert.equal(s.winner, 0);
    assert.equal(roundPoints(s), 72 + 57);
    assert.equal(humanScore(s), 129);
  });
  it("a finishing +2 lands before counting", () => {
    const s = position([VD2], V5, 0, 2);
    s.seats[1].hand = [C7];
    s.drawPile.push(A2, WILD); // drawn in this order: WILD, A2
    apply(s, `p${VD2}`);
    assert.equal(roundPoints(s), 7 + 50 + 2);
  });
  it("losing scores 0", () => {
    const s = position([C5, C7], V5, 0, 2);
    s.winner = 1; s.phase = "over";
    assert.equal(humanScore(s), 0);
  });
});

describe("chroma clash: CPU legality & full rounds (fuzz)", () => {
  for (const difficulty of DIFFS) {
    for (const players of [2, 3, 4]) {
      for (const stacking of [false, true]) {
        it(`${difficulty} · ${players} players · stacking ${stacking ? "on" : "off"}: 25 full rounds stay legal`, () => {
          for (let g = 0; g < 25; g++) {
            const s = playRound(`fuzz-${difficulty}-${players}-${stacking}-${g}`, players, difficulty, stacking, lcg(g + 1));
            assert.equal(s.phase, "over");
            if (s.winner !== null) assert.equal(s.seats[s.winner].hand.length, 0);
          }
        });
      }
    }
  }
  it("harder CPUs beat a random player more often", () => {
    const wins = (d: Difficulty) => {
      let w = 0;
      for (let g = 0; g < 120; g++) if (playRound(`str-${g}`, 2, d, false, lcg(g + 99)).winner === 1) w++;
      return w;
    };
    const easy = wins("EASY"), hard = wins("HARD");
    assert.ok(hard > easy, `hard ${hard} should beat easy ${easy}`);
  });
});

describe("chroma clash: server replay verification", () => {
  const seed = sessionSeed("cmtestsession0001");
  const legit = playRound(seed, 4, "HARD", false, lcg(5));
  const proof = makeProof(legit);

  it("derives a stable 32-hex seed per session", () => {
    assert.match(seed, /^[0-9a-f]{32}$/);
    assert.equal(seed, sessionSeed("cmtestsession0001"));
    assert.notEqual(seed, sessionSeed("cmtestsession0002"));
  });
  it("accepts a legit log and recomputes its score", () => {
    const v = verifyProof(seed, "HARD", JSON.parse(JSON.stringify(proof)));
    assert.ok(v.ok);
    if (v.ok) { assert.equal(v.score, humanScore(legit)); assert.equal(v.won, legit.winner === 0); }
    const viaRegistry = replayVerifier("chroma-clash")!(seed, "HARD", proof);
    assert.deepEqual(viaRegistry, { ok: true, score: humanScore(legit), won: legit.winner === 0 });
    assert.equal(replayVerifier("snake"), undefined);
    assert.equal(replayVerifier("constructor"), undefined);
  });
  it("rejects tampered, truncated, malformed or mismatched logs", () => {
    const tampered = { ...proof, log: proof.log.map((e) => (e.startsWith("p") ? `p${(Number(e.slice(1).split(".")[0]) + 1) % 108}` : e)) };
    assert.equal(verifyProof(seed, "HARD", tampered).ok, false);
    assert.equal((verifyProof(seed, "HARD", { ...proof, log: proof.log.slice(0, -1) }) as { reason: string }).reason, "replay_incomplete");
    assert.equal((verifyProof(seed, "HARD", { ...proof, log: [...proof.log, "d"] }) as { reason: string }).reason, "replay_illegal");
    assert.equal((verifyProof(seed, "HARD", { ...proof, v: 2 }) as { reason: string }).reason, "replay_malformed");
    assert.equal((verifyProof(seed, "HARD", { ...proof, players: 9 }) as { reason: string }).reason, "replay_malformed");
    assert.equal((verifyProof(seed, "HARD", { ...proof, log: ["x"] }) as { reason: string }).reason, "replay_illegal");
    assert.equal((verifyProof(seed, "HARD", null) as { reason: string }).reason, "replay_missing");
    // The same log against another session's deal does not replay.
    assert.equal(verifyProof(sessionSeed("other"), "HARD", proof).ok, false);
    // Skipping a CPU turn ("a") is impossible: the next human entry is out of turn.
    const noAi = { ...proof, log: proof.log.filter((e) => e !== "a") };
    assert.equal(verifyProof(seed, "HARD", noAi).ok, false);
  });

  /** SessionsService.finish with an in-memory Prisma stub (guest session, so no progression side effects). */
  function service(moduleKey = "chroma-clash", difficulty: Difficulty = "HARD") {
    const row = {
      id: "cmtestsession0001", status: "STARTED", userId: null, difficulty, startedAt: new Date(Date.now() - 120_000),
      game: { id: "g1", slug: "chroma-clash", title: "Chroma Clash", moduleKey, minSessionSec: 5, maxScore: 1240, maxScorePerSecond: 150, scoreOrder: "HIGHER_IS_BETTER", categories: [] },
    };
    const updates: Record<string, unknown>[] = [];
    const prisma = {
      gameSession: {
        findUnique: async () => row,
        updateMany: async ({ data }: { data: Record<string, unknown> }) => { updates.push(data); row.status = String(data.status); return { count: 1 }; },
      },
    };
    return { svc: new SessionsService(prisma as never, {} as never), updates };
  }
  const score = humanScore(legit), won = legit.winner === 0;

  it("finish(): accepts the legit replay", async () => {
    const { svc, updates } = service();
    const r = await svc.finish("cmtestsession0001", { score, won, proof: proof as never }, undefined);
    assert.deepEqual(r, { accepted: true, saved: false });
    assert.equal(updates[0].status, "COMPLETED");
  });
  it("finish(): rejects an inflated score, a missing proof and a tampered log", async () => {
    let t = service();
    assert.deepEqual(await t.svc.finish("x", { score: score + 100, won: true, proof: proof as never }, undefined), { accepted: false, reason: "replay_mismatch" });
    assert.equal(t.updates[0].status, "REJECTED");
    t = service();
    assert.deepEqual(await t.svc.finish("x", { score, won }, undefined), { accepted: false, reason: "replay_missing" });
    t = service();
    const bad = await t.svc.finish("x", { score, won, proof: { ...proof, log: proof.log.slice(0, -1) } as never }, undefined);
    assert.equal((bad as { accepted: boolean }).accepted, false);
    // The session's difficulty is authoritative: the same log does not verify as an Easy round.
    t = service("chroma-clash", "EASY");
    assert.equal(((await t.svc.finish("x", { score, won, proof: proof as never }, undefined)) as { accepted: boolean }).accepted, false);
  });
});
