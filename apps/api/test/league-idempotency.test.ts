import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { ConflictException, HttpException } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import type { AuditService } from "../src/common/audit.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { ProgressionService } from "../src/progression/progression.service";
import { LeagueDatasetService } from "../src/league/league-dataset.service";
import { LeagueService, type ActMeta } from "../src/league/league.service";
import {
  applyAction, createMatch, DEFAULT_ROSTER, suggestXI, TEAM_IDS, type BallEvent, type MatchAction, type MatchState, type Roster,
} from "../src/league/engine";
// These tests read and edit match rows directly: answer every ball from the database (no in-memory fast path).
process.env.LEAGUE_FAST_BALLS ??= "false";

/**
 * Ball idempotency + atomicity of LeagueService.act (the API behind /league/matches/:id/*).
 * Uses the dev database with a throw-away user (deleted afterwards, cascading its season); skipped when unreachable.
 */
function databaseUrl(): string | undefined {
  // TEST_DATABASE_URL wins; otherwise DATABASE_URL (env or apps/api/.env) – but only a LOCAL database:
  // these tests write throw-away rows, so they must never run against a hosted (e.g. Neon) database.
  let url = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!url) {
    const f = join(__dirname, "../.env");
    if (!existsSync(f)) return undefined;
    const line = readFileSync(f, "utf8").split(/\r?\n/).find((l) => l.startsWith("DATABASE_URL="));
    url = line ? line.slice("DATABASE_URL=".length).replace(/^"|"$/g, "") : undefined;
  }
  if (!url) return undefined;
  const host = /@([^:/?]+)/.exec(url)?.[1] ?? "";
  return ["localhost", "127.0.0.1", "db"].includes(host) ? url : undefined;
}

const url = databaseUrl();
const prisma = url ? new PrismaClient({ datasources: { db: { url } } }) : null;
let reachable = false;
let svc: LeagueService;
let datasets: LeagueDatasetService;
let userId = "";
let matchId = "";
let teamId = "";
let roster: Roster;

type Resp = Awaited<ReturnType<LeagueService["act"]>>;
const key = () => randomBytes(12).toString("hex");
/** JSON form of a response (what the client receives). */
const wire = (r: unknown) => JSON.parse(JSON.stringify(r));
const row = () => prisma!.leagueMatch.findUniqueOrThrow({ where: { id: matchId } });
/**
 * Lets the next ball through the 1.2 s anti-abuse rule without sleeping (tests that want the rule don't call it), and
 * answers a v5 REVIEW left pending by the previous ball (accept the on-field decision) so a ball is due again.
 */
async function unthrottle() {
  await prisma!.leagueMatch.update({ where: { id: matchId }, data: { lastBallAt: null } });
  await settleReview();
}

/** Engine v5: accepts the on-field decision when a REVIEW is pending (REVIEW is exempt from the per-ball interval). */
async function settleReview() {
  const v = await svc.getMatch(userId, matchId);
  if (v.state?.pending?.kind === "REVIEW") await svc.act(userId, matchId, () => [{ type: "REVIEW", take: false }], { seq: v.seq, key: key() });
}

/** The ball action for whatever the match is waiting for (bowling: a deliberately wayward plan to provoke extras). */
function ballBuild(i: number) {
  return (st: MatchState): MatchAction[] | { error: string } => {
    const p = st.pending;
    if (p?.kind === "BAT") return [{ type: "BAT", input: { shot: (["defend", "ground", "loft"] as const)[i % 3], direction: "straight", timing: (i * 37) % 120 - 60 } }];
    if (p?.kind === "BOWL") {
      if (p.lengths) return [{ type: "BOWL", input: { length: p.lengths[i % p.lengths.length], line: i % 2 ? "wide-off" : "off", pace: "stock", variation: "none", accuracy: (i % 4) / 10 } }];
      return [{ type: "BOWL", input: { delivery: p.options[i % p.options.length], line: i % 2 ? "wide-off" : "off", accuracy: (i % 4) / 10 } }];
    }
    return { error: "Not expecting a ball now" };
  };
}

async function current(): Promise<{ seq: number; st: MatchState }> {
  const v = await svc.getMatch(userId, matchId);
  return { seq: v.seq, st: v.state! };
}

/** Plays toss / decide / XI / bowler choices until a ball is due. */
async function toBall() {
  for (let guard = 0; guard < 20; guard++) {
    const { seq, st } = await current();
    const p = st?.pending ?? { kind: "TOSS" as const };
    if (p.kind === "BAT" || p.kind === "BOWL") return;
    const m: ActMeta = { seq, key: key() };
    if (p.kind === "TOSS") await svc.act(userId, matchId, () => [{ type: "TOSS", call: "heads" }], m);
    else if (p.kind === "DECIDE") await svc.act(userId, matchId, () => [{ type: "DECIDE", choice: "bat" }], m);
    else if (p.kind === "XI") await svc.act(userId, matchId, () => [{ type: "XI", players: suggestXI(roster, teamId).players }], m);
    else if (p.kind === "BOWLER") await svc.act(userId, matchId, () => [{ type: "BOWLER", playerId: p.eligible[0] }], m);
    else if (p.kind === "REVIEW") await svc.act(userId, matchId, () => [{ type: "REVIEW", take: false }], m);
    else throw new Error(`unexpected pending ${p.kind}`);
  }
  throw new Error("no ball pending");
}

const totalOf = (st: MatchState) => st.innings.reduce((a, i) => a + i.runs, 0);
const ballsOf = (st: MatchState) => st.innings.reduce((a, i) => a + i.balls.length, 0);

async function expectStatus(p: Promise<unknown>, status: number) {
  try { await p; } catch (e) {
    assert.ok(e instanceof HttpException, String(e));
    assert.equal(e.getStatus(), status, `${e.message}`);
    return e;
  }
  assert.fail(`expected HTTP ${status}`);
}

describe("league ball idempotency (dev database)", () => {
  before(async () => {
    if (!prisma) return;
    try { await prisma.$queryRaw`SELECT 1`; reachable = true; } catch { reachable = false; }
    if (!reachable) return;
    datasets = new LeagueDatasetService(prisma as unknown as PrismaService, { record: async () => undefined } as unknown as AuditService);
    const progression = { awardXp: async () => undefined } as unknown as ProgressionService;
    svc = new LeagueService(prisma as unknown as PrismaService, progression, datasets);
    const tag = `zz_idem_${randomBytes(4).toString("hex")}`;
    const u = await prisma.user.create({ data: { email: `${tag}@test.invalid`, username: tag, passwordHash: "!test-user-no-login" } });
    userId = u.id;
    const ds = await datasets.published();
    teamId = ds.data.teams[0].id;
    const season = await svc.createSeason(userId, { teamId, overs: 3, length: "QUICK", difficulty: "NORMAL" });
    matchId = season.nextMatch!.id;
    roster = await datasets.roster(season.season.datasetId);
    await toBall();
  });
  after(async () => {
    if (prisma && reachable && userId) await prisma.user.delete({ where: { id: userId } }); // cascades the test season + matches
    await prisma?.$disconnect();
  });

  it("every match view carries seq = the match row version", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    const v = await svc.getMatch(userId, matchId);
    assert.equal(v.seq, (await row()).version);
  });

  it("the same ball request twice is applied once and gets an identical response", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    await unthrottle();
    const before = await current();
    const meta = { seq: before.seq, key: key() };
    const r1 = await svc.act(userId, matchId, ballBuild(1), meta);
    // Immediately (inside the 1.2 s window): must be answered from the stored result, not rejected or re-run.
    const r2 = await svc.act(userId, matchId, ballBuild(1), meta);
    assert.deepEqual(wire(r2), wire(r1));
    assert.equal(r1.match.seq, before.seq + 1);
    const after = await current();
    assert.equal(after.seq, before.seq + 1, "applied exactly once");
    assert.equal(ballsOf(after.st), ballsOf(before.st) + r1.events.length);
    assert.equal(totalOf(after.st), totalOf(before.st) + r1.events.reduce((a, e) => a + e.total, 0), "score changed exactly once");
  });

  it("concurrent duplicate requests: one applied, both get the same result", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    await unthrottle();
    const before = await current();
    const meta = { seq: before.seq, key: key() };
    const [a, b] = await Promise.all([svc.act(userId, matchId, ballBuild(2), meta), svc.act(userId, matchId, ballBuild(2), meta)]);
    assert.deepEqual(wire(a), wire(b));
    const after = await current();
    assert.equal(after.seq, before.seq + 1);
    assert.equal(ballsOf(after.st), ballsOf(before.st) + a.events.length);
  });

  it("two API instances (no shared in-process lock) racing the same request: the DB version guard applies it once", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    const other = new LeagueService(prisma as unknown as PrismaService, { awardXp: async () => undefined } as unknown as ProgressionService, datasets);
    for (let round = 0; round < 3; round++) {
      await unthrottle();
      await toBall();
      const before = await current();
      const meta = { seq: before.seq, key: key() };
      const res = await Promise.allSettled([svc.act(userId, matchId, ballBuild(20 + round), meta), other.act(userId, matchId, ballBuild(20 + round), meta)]);
      const ok = res.filter((r): r is PromiseFulfilledResult<Resp> => r.status === "fulfilled");
      // Either both answer (the loser replays the winner's stored result) or the loser gets 409 + state – never two balls.
      for (const r of res) if (r.status === "rejected") assert.equal((r.reason as HttpException).getStatus(), 409);
      if (ok.length === 2) assert.deepEqual(wire(ok[0].value.events), wire(ok[1].value.events));
      const after = await current();
      assert.equal(after.seq, before.seq + 1);
      assert.equal(ballsOf(after.st), ballsOf(before.st) + ok[0].value.events.length);
    }
  });

  it("concurrent requests for the same seq with different keys: one applied, the other 409 with the current match", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    await unthrottle();
    const before = await current();
    const res = await Promise.allSettled([
      svc.act(userId, matchId, ballBuild(3), { seq: before.seq, key: key() }),
      svc.act(userId, matchId, ballBuild(4), { seq: before.seq, key: key() }),
    ]);
    const ok = res.filter((r) => r.status === "fulfilled");
    const bad = res.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    assert.equal(ok.length, 1);
    assert.equal(bad.length, 1);
    assert.ok(bad[0].reason instanceof ConflictException);
    const body = (bad[0].reason as ConflictException).getResponse() as { code: string; match: { seq: number; state: MatchState } };
    assert.equal(body.code, "STALE_SEQ");
    assert.equal(body.match.seq, before.seq + 1);
    assert.ok(body.match.state, "409 carries the current state for a resync");
    assert.equal((await current()).seq, before.seq + 1);
  });

  it("a stale seq with a new key is rejected with 409 and changes nothing", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    await unthrottle();
    const before = await current();
    const e = await expectStatus(svc.act(userId, matchId, ballBuild(5), { seq: before.seq - 1, key: key() }), 409);
    assert.equal(((e as ConflictException).getResponse() as { code: string }).code, "STALE_SEQ");
    const after = await current();
    assert.equal(after.seq, before.seq);
    assert.equal(ballsOf(after.st), ballsOf(before.st));
  });

  it("refresh + resubmission: a retried key after the match moved on is 409, never applied again", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    await unthrottle();
    const s0 = await current();
    const first = { seq: s0.seq, key: key() };
    await svc.act(userId, matchId, ballBuild(6), first);
    await unthrottle();
    await toBall();
    const s1 = await current();
    await svc.act(userId, matchId, ballBuild(7), { seq: s1.seq, key: key() });
    // The page reloads and its stale pending request (old seq + old key) is sent again.
    const s2 = await current();
    await unthrottle();
    await expectStatus(svc.act(userId, matchId, ballBuild(6), first), 409);
    const s3 = await current();
    assert.equal(s3.seq, s2.seq);
    assert.equal(ballsOf(s3.st), ballsOf(s2.st));
  });

  it("keeps the 1.2 s per-ball rule for new balls (but not for idempotent retries)", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    await unthrottle();
    await toBall();
    const s0 = await current();
    const m1 = { seq: s0.seq, key: key() };
    await svc.act(userId, matchId, ballBuild(8), m1);
    await toBall();
    const s1 = await current();
    await expectStatus(svc.act(userId, matchId, ballBuild(9), { seq: s1.seq, key: key() }), 429);
    assert.equal((await current()).seq, s1.seq);
  });

  it("old clients (no seq / key) still work and stay atomic", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    await unthrottle();
    await toBall();
    const before = await current();
    // Two identical legacy requests at once: serialised, the second hits the per-ball rule – never two balls.
    const res = await Promise.allSettled([svc.act(userId, matchId, ballBuild(10)), svc.act(userId, matchId, ballBuild(10))]);
    assert.equal(res.filter((r) => r.status === "fulfilled").length, 1);
    const after = await current();
    assert.equal(after.seq, before.seq + 1);
    assert.equal((await row()).lastAction, null, "no key → nothing stored to replay");
  });

  it("ball rules through the API: wides/no-balls are extras, legal balls advance the over, the score moves once per delivery", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    let seen = 0;
    for (let i = 0; i < 60; i++) {
      await unthrottle();
      const s = await current();
      if (s.st.phase === "DONE") break;
      if (s.st.pending?.kind !== "BAT" && s.st.pending?.kind !== "BOWL") { await toBall(); continue; }
      const inn = s.st.innings[s.st.innings.length - 1];
      const legalBefore = inn.legal, runsBefore = inn.runs, nBefore = inn.balls.length;
      const meta = { seq: s.seq, key: key() };
      const r = await svc.act(userId, matchId, ballBuild(11 + i), meta);
      // a duplicate of every ball: never applied twice
      await svc.act(userId, matchId, ballBuild(11 + i), meta);
      const userBall: BallEvent = r.events[0];
      const after = (await current()).st;
      const innAfter = after.innings.find((x) => x.index === inn.index)!;
      // Only the user's own ball when no AI balls followed (simulated tail balls would muddy the arithmetic).
      if (r.events.length === 1) {
        assert.equal(innAfter.balls.length, nBefore + 1);
        assert.equal(innAfter.runs, runsBefore + userBall.total, "score changes exactly once");
        if (userBall.extras?.kind === "wd" || userBall.extras?.kind === "nb") {
          assert.equal(userBall.legal, false);
          assert.equal(innAfter.legal, legalBefore, "a wide / no-ball is not a legal ball");
          assert.ok(userBall.total >= 1, "an extra costs at least one run");
        } else {
          assert.equal(userBall.legal, true);
          assert.equal(innAfter.legal, legalBefore + 1, "a legal ball counts towards the over");
        }
        if (userBall.extras?.kind === "nb" && after.pending && (after.pending.kind === "BAT" || after.pending.kind === "BOWL")) {
          assert.equal(after.pending.freeHit, true, "a no-ball is followed by a free hit");
        }
        if (userBall.legal && legalBefore % 6 === 5 && !innAfter.done) {
          assert.equal(Math.floor(innAfter.legal / 6), Math.floor(legalBefore / 6) + 1, "6th legal ball ends the over");
        }
        seen++;
      }
    }
    assert.ok(seen >= 6, `checked ${seen} balls`);
  });
});

/** Engine-level rules (no DB): wides and no-balls over many seeds, applied once each. */
describe("ball rules (engine, many seeds)", () => {
  it("wides and no-balls are extras (not legal), never change the legal-ball count, and a no-ball gives a free hit", () => {
    let wides = 0, noBalls = 0, legal = 0;
    for (let s = 0; s < 30; s++) {
      let st = createMatch({ matchId: `idem-${s}`, seed: `seed-${s}`, overs: 2, difficulty: "NORMAL", home: TEAM_IDS[0], away: TEAM_IDS[1], userTeam: TEAM_IDS[0], roster: DEFAULT_ROSTER });
      for (let i = 0; i < 200 && st.phase !== "DONE"; i++) {
        const p = st.pending!;
        const a: MatchAction = p.kind === "TOSS" ? { type: "TOSS", call: "heads" } : p.kind === "DECIDE" ? { type: "DECIDE", choice: s % 2 ? "bat" : "bowl" }
          : p.kind === "XI" ? { type: "XI", players: suggestXI(DEFAULT_ROSTER, TEAM_IDS[0]).players } : p.kind === "BOWLER" ? { type: "BOWLER", playerId: p.eligible[0] }
          : p.kind === "REVIEW" ? { type: "REVIEW", take: i % 2 === 0 }
          : (ballBuild(i)(st) as MatchAction[])[0];
        const inn = st.innings[st.innings.length - 1];
        const lb = inn?.legal ?? 0, runs = inn?.runs ?? 0;
        const r = applyAction(st, a);
        assert.ok(r.ok, r.ok ? "" : r.error);
        if ((a.type === "BAT" || a.type === "BOWL") && r.events.length === 1) {
          const e = r.events[0];
          const after = r.state.innings.find((x) => x.index === inn.index)!;
          assert.equal(after.runs, runs + e.total);
          if (e.extras?.kind === "wd" || e.extras?.kind === "nb") {
            assert.equal(e.legal, false);
            assert.equal(after.legal, lb);
            if (e.extras.kind === "wd") wides++; else noBalls++;
            if (e.extras.kind === "nb" && (r.state.pending?.kind === "BAT" || r.state.pending?.kind === "BOWL")) assert.equal(r.state.pending.freeHit, true);
          } else { assert.equal(after.legal, lb + 1); legal++; }
        }
        st = r.state;
      }
    }
    assert.ok(wides > 0, "saw at least one wide");
    assert.ok(legal > 100);
    // no-balls are rarer; report rather than require
    if (!noBalls) console.log("note: no no-ball occurred in these seeds");
  });
});

describe("StaleMatchFilter", () => {
  it("keeps code + match in the 409 body (the global filter would strip them)", async () => {
    const { StaleMatchException, StaleMatchFilter } = await import("../src/league/stale-match");
    let status = 0; let body: unknown = null;
    const res = { status(s: number) { status = s; return this; }, json(b: unknown) { body = b; return this; } };
    const host = { getType: () => "http", switchToHttp: () => ({ getResponse: () => res }) } as never;
    new StaleMatchFilter().catch(new StaleMatchException("moved on", { seq: 7, state: { phase: "PLAY" } }), host);
    assert.equal(status, 409);
    assert.deepEqual(body, { statusCode: 409, error: "Conflict", code: "STALE_SEQ", message: "moved on", match: { seq: 7, state: { phase: "PLAY" } } });
  });
});
