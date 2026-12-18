import { strict as assert } from "node:assert";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { PrismaClient } from "@prisma/client";
import {
  buildScorecard, coerceDataset, datasetRoster, replayMatch, simulateMatch, subRoster, SUPPORTED_ENGINE_VERSIONS,
  type MatchAction, type MatchConfig, type MatchState, type Overs, type Roster,
} from "../src/league/engine";
// These tests read and edit match rows directly: answer every ball from the database (no in-memory fast path).
process.env.LEAGUE_FAST_BALLS ??= "false";

/**
 * Every stored NPL match (any engine version) must replay exactly with the current engine code:
 *  - user matches: config + stored action log → identical result, scorecard and ball log;
 *  - completed AI matches: seed → identical result and scorecard.
 * Needs the dev database (DATABASE_URL from the environment or apps/api/.env); skipped when unreachable.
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

/**
 * Outcome-relevant ball log: everything except the cosmetic text (commentary and wagon-wheel region names were
 * reworded after some matches were stored; they never affect scores) and key order (Postgres JSONB reorders keys).
 */
const outcomes = (inns: MatchState["innings"]) => JSON.parse(JSON.stringify(inns.map((i) => ({
  ...i, balls: i.balls.map(({ commentary: _c, region: _r, ...b }) => b),
}))));

const url = databaseUrl();
const prisma = url ? new PrismaClient({ datasources: { db: { url } } }) : null;
let reachable = false;

describe("stored league matches replay identically (dev database)", () => {
  before(async () => {
    if (!prisma) return;
    try { await prisma.$queryRaw`SELECT 1`; reachable = true; } catch { reachable = false; }
  });
  after(async () => { await prisma?.$disconnect(); });

  it("replays every stored match of every season", async (t) => {
    if (!prisma || !reachable) { t.skip("database not reachable"); return; }
    const seasons = await prisma.leagueSeason.findMany({ include: { dataset: true } });
    const rosters = new Map<string, Roster>();
    let user = 0, ai = 0;
    const versions: Record<number, number> = {};
    const kinds: Record<string, number> = {};
    for (const s of seasons) {
      if (!SUPPORTED_ENGINE_VERSIONS.includes(s.engineVersion)) continue;
      if (!rosters.has(s.datasetId)) rosters.set(s.datasetId, datasetRoster(coerceDataset(s.dataset.data)));
      const roster = rosters.get(s.datasetId)!;
      const matches = await prisma.leagueMatch.findMany({ where: { seasonId: s.id, status: { not: "SCHEDULED" } } });
      for (const m of matches) {
        const stored = m.state as unknown as MatchState | null;
        const cfg: MatchConfig = {
          ...(stored?.config ?? {}),
          matchId: m.id, seed: s.seed, overs: s.overs as Overs, difficulty: s.difficulty as MatchConfig["difficulty"], home: m.homeTeamId, away: m.awayTeamId,
          userTeam: m.isUserMatch ? s.teamId : null, roster: subRoster(roster, [m.homeTeamId, m.awayTeamId]), engine: s.engineVersion,
        } as MatchConfig;
        // Same as LeagueService.config(): v3 fixed conditions and the tie rule (custom tournaments use these too).
        if (s.engineVersion >= 3) {
          if (s.conditionsMode === "FIXED" && s.conditions) cfg.conditions = s.conditions as unknown as MatchConfig["conditions"];
          cfg.tie = s.tieRule === "SHARED" && m.stage === "LEAGUE" ? "shared" : "super_over";
        }
        if (m.isUserMatch) {
          if (!stored) continue;
          const st = replayMatch({ ...cfg, ...stored.config, seed: s.seed, roster: cfg.roster, engine: s.engineVersion }, stored.actions as MatchAction[]);
          assert.equal(st.phase, stored.phase, `${m.id} phase`);
          assert.deepEqual(outcomes(st.innings), outcomes(stored.innings), `${m.id} ball log`);
          assert.deepEqual(JSON.parse(JSON.stringify(st.result)), stored.result ?? null, `${m.id} result`);
          if (m.scorecard) assert.deepEqual(JSON.parse(JSON.stringify(buildScorecard(st))), m.scorecard, `${m.id} scorecard`);
          user++;
        } else if (m.status === "COMPLETED") {
          const st = simulateMatch(cfg);
          assert.deepEqual(JSON.parse(JSON.stringify(st.result)), m.result, `${m.id} result`);
          assert.deepEqual(JSON.parse(JSON.stringify(buildScorecard(st))), m.scorecard, `${m.id} scorecard`);
          ai++;
        }
        versions[s.engineVersion] = (versions[s.engineVersion] ?? 0) + 1;
        kinds[s.kind] = (kinds[s.kind] ?? 0) + 1;
      }
    }
    console.log(`  [replay] ${user} user + ${ai} AI matches replayed identically; by engine version ${JSON.stringify(versions)}, by kind ${JSON.stringify(kinds)}`);
    assert.ok(user + ai > 0 || seasons.length === 0);
  });
});
