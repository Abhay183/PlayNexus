import { strict as assert } from "node:assert";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import type { AuditService } from "../src/common/audit.service";
import type { PrismaService } from "../src/prisma/prisma.service";
import type { ProgressionService } from "../src/progression/progression.service";
import { LeagueDatasetService } from "../src/league/league-dataset.service";
import { LeagueService } from "../src/league/league.service";
import { suggestXI, type MatchAction, type MatchState } from "../src/league/engine";
// These tests read and edit match rows directly: answer every ball from the database (no in-memory fast path).
process.env.LEAGUE_FAST_BALLS ??= "false";

/**
 * Database round trips per league action (each Prisma query = one network round trip; against a hosted database
 * ~100–400 ms each). Guards the latency fix: one read of what the action needs, one conditional write, the response
 * built in memory. The auth guard's session lookup (+1 per HTTP request) is not counted here.
 * Uses the local dev/test database with a throw-away user (deleted afterwards); skipped when unreachable.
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
const prisma = url ? new PrismaClient({ datasources: { db: { url } }, log: [{ emit: "event", level: "query" }] }) : null;
let reachable = false;
let svc: LeagueService;
let userId = "";
let seasonId = "";
let log: string[] = [];
let counting = false;
let ops = 0;
let waves = 0;
let inflight = 0;
prisma?.$on("query", (e) => { if (counting) log.push(e.query.slice(0, 90)); });
/**
 * The client handed to the service: counts Prisma operations and "waves" (an operation starting while none is in
 * flight). Operations run in parallel (Promise.all) share one wave = one network round trip.
 */
const tracked = prisma?.$extends({
  query: {
    async $allOperations({ args, query }) {
      if (!counting) return query(args);
      ops++;
      if (inflight++ === 0) waves++;
      try { return await query(args); } finally { inflight--; }
    },
  },
});

/**
 * Sequential DB round trips of `fn`: statements on the wire (query log, incl. BEGIN/COMMIT and the extra query of an
 * `include`), minus the operations that overlapped another one in flight.
 */
async function count<T>(fn: () => Promise<T>): Promise<{ n: number; queries: number; value: T; log: string[] }> {
  log = []; ops = 0; waves = 0; inflight = 0;
  counting = true;
  try {
    const value = await fn();
    // Prisma emits "query" log events asynchronously: let the last ones arrive before counting (else rare undercounts).
    await new Promise((r) => setTimeout(r, 20));
    return { n: log.length - ops + waves, queries: log.length, value, log };
  } finally {
    counting = false;
  }
}

const k = () => randomBytes(12).toString("hex");
const report: Record<string, number> = {};
const queries: Record<string, number> = {};

describe("league database round trips per action (dev database)", () => {
  before(async () => {
    if (!prisma) return;
    try { await prisma.$queryRaw`SELECT 1`; reachable = true; } catch { reachable = false; }
    if (!reachable) return;
    const datasets = new LeagueDatasetService(prisma as unknown as PrismaService, { record: async () => undefined } as unknown as AuditService);
    svc = new LeagueService(tracked as unknown as PrismaService, { awardXp: async () => undefined } as unknown as ProgressionService, datasets);
    const tag = `zz_rt_${randomBytes(4).toString("hex")}`;
    const u = await prisma.user.create({ data: { email: `${tag}@test.invalid`, username: tag, passwordHash: "!test-user-no-login" } });
    userId = u.id;
    const ds = await datasets.published();
    const s = await svc.createSeason(userId, { teamId: ds.data.teams[0].id, overs: 2, length: "QUICK", difficulty: "NORMAL" });
    seasonId = s.season.id;
    await datasets.roster(s.season.datasetId); // warm the (immutable) dataset cache, as a running API has it
  });
  after(async () => {
    if (process.env.LEAGUE_RT_REPORT) console.log("league round trips:", JSON.stringify(report), "statements:", JSON.stringify(queries));
    if (prisma && reachable && userId) await prisma.user.delete({ where: { id: userId } });
    await prisma?.$disconnect();
  });

  it("toss / decide / XI / bowler / ball / simulate stay within their query budgets", async (t) => {
    if (!reachable) { t.skip("database not reachable"); return; }
    const adv = await count(() => svc.advance(userId, seasonId));
    report.advance = adv.n;
    queries.advance = adv.queries;
    const season = adv.value;
    const gs = await count(() => svc.getSeason(userId, seasonId));
    report.getSeason = gs.n;
    queries.getSeason = gs.queries;
    const matchId = season.nextMatch!.id;
    const roster = await svc["datasets"].roster(season.season.datasetId);
    const teamId = season.season.teamId;

    const g = await count(() => svc.getMatch(userId, matchId));
    report.getMatch = g.n;
    queries.getMatch = g.queries;
    let v = g.value;
    const step = async (name: string, build: (st: MatchState) => MatchAction[]) => {
      const r = await count(() => svc.act(userId, matchId, (st) => build(st), { seq: v.seq, key: k() }));
      report[name] = Math.max(report[name] ?? 0, r.n);
      queries[name] = Math.max(queries[name] ?? 0, r.queries);
      if (process.env.LEAGUE_RT_REPORT) console.log(name, r.n, r.log);
      v = r.value.match;
      return r;
    };
    await step("toss", () => [{ type: "TOSS", call: "heads" }]);
    if (v.state!.pending?.kind === "DECIDE") await step("decide", () => [{ type: "DECIDE", choice: "bat" }]);
    await step("xi", () => [{ type: "XI", players: suggestXI(roster, teamId).players }]);
    for (let i = 0; i < 4; i++) {
      const p = v.state!.pending;
      if (p?.kind === "BOWLER") await step("bowler", () => [{ type: "BOWLER", playerId: p.eligible[0] }]);
      else if (p?.kind === "BAT") await step("ball", () => [{ type: "BAT", input: { shot: "ground", direction: "straight", timing: 0 } }]);
      else if (p?.kind === "BOWL") await step("ball", (st) => [{ type: "BOWL", input: st.pending!.kind === "BOWL" && st.pending!.lengths ? { length: st.pending!.lengths[0], line: "off", pace: "stock", variation: "none", accuracy: 0.5 } : { delivery: (st.pending as { options: string[] }).options[0], line: "off", accuracy: 0.5 } } as MatchAction]);
      await prisma!.leagueMatch.update({ where: { id: matchId }, data: { lastBallAt: null } }); // skip the 1.2 s rule
    }
    await step("simulateMatch", () => [{ type: "SIM_MATCH" }]);
    assert.equal(v.status, "COMPLETED");

    // Budgets: sequential round trips issued by the service (the HTTP guard adds one session lookup per request).
    // Read (match + season [+ fixtures] in parallel) + one conditional UPDATE; the response is built in memory.
    assert.equal(report.getMatch, 1, `getMatch: ${report.getMatch}`);
    assert.equal(report.getSeason, 1, `getSeason: ${report.getSeason}`);
    for (const a of ["toss", "decide", "xi", "bowler", "ball"]) if (report[a] !== undefined) assert.ok(report[a] <= 2, `${a}: ${report[a]}`);
    // Match end adds the season-stats refresh (read + write; XP is stubbed here and runs in parallel with it).
    assert.ok(report.simulateMatch <= 4, `simulateMatch: ${report.simulateMatch}`);
  });
});
