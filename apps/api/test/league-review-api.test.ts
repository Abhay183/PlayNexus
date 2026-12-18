import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { HttpException } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import type { AuditService } from "../src/common/audit.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { ProgressionService } from "../src/progression/progression.service";
import { LeagueDatasetService } from "../src/league/league-dataset.service";
import { LeagueService } from "../src/league/league.service";
import { LeagueTournamentService } from "../src/league/league-tournament.service";
import { ENGINE_VERSION, replayMatch, suggestXI, type MatchAction, type MatchState, type Roster } from "../src/league/engine";
// These tests read and edit match rows directly: answer every ball from the database (no in-memory fast path).
process.env.LEAGUE_FAST_BALLS ??= "false";

/**
 * Engine v5 DRS through the API (LeagueService.act, what POST /league/matches/:id/review calls): the user's REVIEW is
 * held until answered, the hidden truth never reaches the client, REVIEW is exempt from the per-ball interval and
 * idempotent via seq / key, SIM actions accept it, and new seasons are created on engine v5.
 * Local database only (TEST_DATABASE_URL / a localhost DATABASE_URL); skipped when unreachable.
 */
function databaseUrl(): string | undefined {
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
let tournaments: LeagueTournamentService;
let teamIds: string[] = [];
let userId = "";
let teamId = "";
let roster: Roster;
const key = () => randomBytes(12).toString("hex");
const wire = (r: unknown) => JSON.parse(JSON.stringify(r));
const unthrottle = (id: string) => prisma!.leagueMatch.update({ where: { id }, data: { lastBallAt: null } });

async function view(id: string) { return svc.getMatch(userId, id); }

/** A bot input for whatever is pending (bats across with poor timing, bowls full and straight → LBW decisions / appeals). */
function bot(i: number) {
  return (st: MatchState): MatchAction[] | { error: string } => {
    const p = st.pending;
    if (!p) return { error: "nothing pending" };
    switch (p.kind) {
      case "TOSS": return [{ type: "TOSS", call: "heads" }];
      case "DECIDE": return [{ type: "DECIDE", choice: "bat" }];
      case "XI": return [{ type: "XI", players: suggestXI(roster, teamId).players }];
      case "BOWLER": return [{ type: "BOWLER", playerId: p.eligible[i % p.eligible.length] }];
      case "BAT": return [{ type: "BAT", input: { shot: i % 2 ? "drive" : "defend", direction: "straight", timing: ((i * 97) % 600) - 300, foot: "across", run: "normal" } }];
      case "BOWL": return [{ type: "BOWL", input: { length: i % 2 ? "full" : "good", line: "middle", pace: "stock", variation: "none", accuracy: 1 } }];
      default: return { error: `bot can't answer ${p.kind}` };
    }
  };
}

/** Plays the match until a REVIEW is pending (answering earlier ones with `answer` when given). */
async function untilReview(id: string, maxSteps = 900): Promise<void> {
  for (let i = 0; i < maxSteps; i++) {
    const v = await view(id);
    if (v.state?.pending?.kind === "REVIEW") return;
    if (v.status === "COMPLETED" || v.state?.phase === "DONE") throw new Error("match ended without a review");
    await unthrottle(id);
    await svc.act(userId, id, bot(i), { seq: v.seq, key: key() });
  }
  throw new Error("no review within the step budget");
}

async function expectStatus(p: Promise<unknown>, status: number) {
  try { await p; } catch (e) {
    assert.ok(e instanceof HttpException, String(e));
    assert.equal(e.getStatus(), status, `${e.message}`);
    return e;
  }
  assert.fail(`expected HTTP ${status}`);
}

let matchId = "";
let seasonId = "";

describe("league REVIEW through the API (local database)", () => {
  before(async () => {
    if (!prisma) return;
    try { await prisma.$queryRaw`SELECT 1`; reachable = true; } catch { reachable = false; }
    if (!reachable) return;
    const datasets = new LeagueDatasetService(prisma as unknown as PrismaService, { record: async () => undefined } as unknown as AuditService);
    svc = new LeagueService(prisma as unknown as PrismaService, { awardXp: async () => undefined } as unknown as ProgressionService, datasets);
    tournaments = new LeagueTournamentService(prisma as unknown as PrismaService, svc, datasets);
    const tag = `zz_drs_${randomBytes(4).toString("hex")}`;
    const u = await prisma.user.create({ data: { email: `${tag}@test.invalid`, username: tag, passwordHash: "!test-user-no-login" } });
    userId = u.id;
    const ds = await datasets.published();
    teamId = ds.data.teams[0].id;
    teamIds = ds.data.teams.slice(0, 4).map((x) => x.id);
    const season = await svc.createSeason(userId, { teamId, overs: 20, length: "QUICK", difficulty: "HARD" });
    seasonId = season.season.id;
    matchId = season.nextMatch!.id;
    roster = await datasets.roster(season.season.datasetId);
  });
  after(async () => {
    if (prisma && reachable && userId) await prisma.user.delete({ where: { id: userId } });
    await prisma?.$disconnect();
  });

  it("new seasons are created on engine v5 and their matches run v5", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    const s = await prisma!.leagueSeason.findUniqueOrThrow({ where: { id: seasonId } });
    assert.equal(ENGINE_VERSION, 5);
    assert.equal(s.engineVersion, 5);
    const v = await view(matchId);
    assert.equal(v.engineVersion, 5);
    const r = await svc.act(userId, matchId, bot(0), { seq: v.seq, key: key() });
    assert.equal(r.match.state!.v, 5);
    const tour = await tournaments.create(userId, { name: "DRS cup", format: "KNOCKOUT", teamIds, teamId, seeding: "STRENGTH", overs: 2, difficulty: "NORMAL" });
    assert.equal(tour.tournament.engineVersion, 5);
    const ts = await prisma!.leagueSeason.findUniqueOrThrow({ where: { id: tour.tournament.id } });
    assert.equal(ts.kind, "TOURNAMENT");
    assert.equal(ts.engineVersion, 5);
  });

  it("holds the user's review: pending REVIEW, nothing auto-answered, truth hidden from the client", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    await untilReview(matchId);
    const v = await view(matchId);
    const p = v.state!.pending!;
    assert.equal(p.kind, "REVIEW");
    const json = JSON.stringify(wire(v));
    assert.ok(!("drs" in v.state!), "the hidden truth is redacted");
    for (const k of ["verdict", "outWicket", "\"drs\":"]) assert.ok(!json.includes(k), `${k} leaked to the client`);
    assert.equal(v.state!.config.seed, "");
    // The stored row keeps the truth (server side) …
    const row = await prisma!.leagueMatch.findUniqueOrThrow({ where: { id: matchId } });
    assert.ok((row.state as unknown as MatchState).drs, "server keeps the truth");
    // … and a re-read after a while is still waiting for the user (the AI never answers it).
    const again = await view(matchId);
    assert.equal(again.seq, v.seq);
    assert.equal(again.state!.pending!.kind, "REVIEW");
  });

  it("balls are refused while a review is pending", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    const v = await view(matchId);
    assert.equal(v.state!.pending?.kind, "REVIEW");
    await unthrottle(matchId);
    const st = v.state!;
    assert.deepEqual(LeagueService.overActions(st, [{ shot: "defend", direction: "straight", timing: 0 }]), { error: "Answer the review first (take it or accept the decision)" });
    await expectStatus(svc.act(userId, matchId, () => [{ type: "BAT", input: { shot: "defend", direction: "straight", timing: 0 } }], { seq: v.seq, key: key() }), 400);
    assert.equal((await view(matchId)).seq, v.seq, "nothing applied");
  });

  it("REVIEW is exempt from the per-ball interval and idempotent (same key twice → applied once, same answer)", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    const v = await view(matchId);
    assert.equal(v.state!.pending?.kind, "REVIEW");
    // A ball was just bowled: make the interval apply (lastBallAt = now).
    await prisma!.leagueMatch.update({ where: { id: matchId }, data: { lastBallAt: new Date() } });
    const pend = v.state!.pending as Extract<MatchState["pending"], { kind: "REVIEW" }>;
    const meta = { seq: v.seq, key: key() };
    const r1 = await svc.act(userId, matchId, () => [{ type: "REVIEW", take: true }], meta);
    const r2 = await svc.act(userId, matchId, () => [{ type: "REVIEW", take: true }], meta);
    assert.deepEqual(wire(r2), wire(r1));
    assert.equal(r1.ballsPlayed, 0, "a review is not a ball");
    assert.equal(r1.match.seq, v.seq + 1);
    assert.equal((await view(matchId)).seq, v.seq + 1, "applied exactly once");
    const e = r1.events[0];
    assert.equal(e.n, pend.event.n);
    assert.equal(e.review?.kind, "drs");
    if (e.review?.kind === "drs") {
      assert.equal(e.review.byUser, true);
      assert.equal(e.review.by, pend.side);
      assert.equal(e.review.reviewsLeft, pend.reviewsLeft - (e.review.result === "upheld" ? 1 : 0));
    }
    // A stale REVIEW (old seq, new key) is a 409 and changes nothing.
    await expectStatus(svc.act(userId, matchId, () => [{ type: "REVIEW", take: false }], { seq: v.seq, key: key() }), 409);
  });

  it("SIM_INNINGS answers a pending review with 'accept'", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    await untilReview(matchId);
    const v = await view(matchId);
    const pend = v.state!.pending as Extract<MatchState["pending"], { kind: "REVIEW" }>;
    const r = await svc.act(userId, matchId, () => [{ type: "SIM_INNINGS" }], { seq: v.seq, key: key() });
    const inn = r.match.state!.innings[pend.innings];
    const e = inn.balls[pend.event.n];
    assert.equal(e.review, null, "accepted: no review taken");
    if (pend.onField === "out") assert.equal(e.wicket?.kind, pend.decision);
    else { assert.equal(e.wicket, null); assert.equal(e.appeal, pend.decision); }
    assert.ok(!("drs" in r.match.state!));
  });

  it("the stored match replays exactly from its action log (REVIEW actions included)", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    const row = await prisma!.leagueMatch.findUniqueOrThrow({ where: { id: matchId }, include: { season: true } });
    const stored = row.state as unknown as MatchState;
    assert.ok(stored.actions.some((a) => a.type === "REVIEW"));
    const replayed = replayMatch({ ...stored.config, engine: row.season.engineVersion, roster }, stored.actions);
    assert.deepEqual(wire(replayed.innings), wire(stored.innings));
  });
});
