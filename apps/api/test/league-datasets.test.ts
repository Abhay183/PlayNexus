import "reflect-metadata";
import { strict as assert } from "node:assert";
import { describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { PERM_KEY } from "../src/common/decorators";
import { can } from "../src/common/permissions";
import {
  aggregateStats, buildScorecard, computeAwards, computeTable, csvCell, datasetFromCsv, datasetRoster, datasetToCsv, DEFAULT_AWARDS, DEFAULT_ROSTER,
  defaultDataset, finalFixture, generateFixtures, leagueGamesPerTeam, parseCsv, playoffStart, qualifier2, replayMatch, simulateMatch, subRoster,
  suggestXI, toCsv, unguardCell, validateDataset, validateXI, type LeagueDataset, type MatchResult, type Player, type Scorecard, type Team,
} from "../src/league/engine";
import { LeagueAdminController } from "../src/league/league-admin.controller";
import { LeagueDatasetService } from "../src/league/league-dataset.service";

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** A smaller valid dataset with `n` teams made from the built-in squads (renamed ids for n > 10). */
function datasetWith(n: number): LeagueDataset {
  const base = defaultDataset();
  const teams: Team[] = [];
  const players: Player[] = [];
  for (let i = 0; i < n; i++) {
    const src = base.teams[i % 10];
    const suffix = i >= 10 ? `x${i}` : "";
    const id = `${src.id}${suffix}`;
    teams.push({ ...src, id, name: `${src.name}${suffix ? ` ${suffix.toUpperCase()}` : ""}`, short: suffix ? `X${i}` : src.short });
    for (const p of base.players.filter((q) => q.teamId === src.id)) players.push({ ...p, id: `${p.id}${suffix}`, teamId: id });
  }
  return { ...base, teams, players };
}

/* ------------------------------ validator ------------------------------ */

describe("dataset validator", () => {
  it("accepts the built-in dataset unchanged (version 1)", () => {
    const v = validateDataset(defaultDataset());
    assert.ok(v.ok, JSON.stringify(v.errors.slice(0, 3)));
    assert.ok(isDeepStrictEqual(v.data, defaultDataset()));
    assert.deepEqual(defaultDataset().awards, DEFAULT_AWARDS);
    assert.equal(DEFAULT_AWARDS.runLeader.name, "Run Leader Cap");
    assert.equal(DEFAULT_AWARDS.wicketLeader.name, "Wicket Leader Cap");
    // No real-world award names in shipped defaults.
    assert.ok(!/orange cap|purple cap|gold bat|gold ball/i.test(JSON.stringify(defaultDataset().awards)));
  });

  it("normalises: trims, upper-cases short codes and colours, fills surname / arm", () => {
    const d = clone(defaultDataset()) as unknown as { teams: Record<string, unknown>[]; players: Record<string, unknown>[] };
    d.teams[0].short = " snc ";
    (d.teams[0].colors as Record<string, string>).primary = "#0ea5a4";
    delete d.players[0].short;
    delete d.players[0].arm;
    const v = validateDataset(d);
    assert.ok(v.ok, JSON.stringify(v.errors));
    assert.equal(v.data!.teams[0].short, "SNC");
    assert.equal(v.data!.teams[0].colors.primary, "#0EA5A4");
    assert.equal(v.data!.players[0].short, "Joglekar");
    assert.equal(v.data!.players[0].arm, "R");
  });

  const bad: [string, (d: LeagueDataset) => void, RegExp][] = [
    ["too few teams", (d) => { d.teams = d.teams.slice(0, 3); d.players = d.players.filter((p) => d.teams.some((t) => t.id === p.teamId)); }, /4–12 teams/],
    ["duplicate team id", (d) => { d.teams[1].id = d.teams[0].id; }, /already used/],
    ["duplicate short code", (d) => { d.teams[1].short = d.teams[0].short; }, /short code "SNC" is already used/],
    ["bad short code", (d) => { d.teams[0].short = "TOOLONG"; }, /2–4 letters/],
    ["bad colour", (d) => { d.teams[0].colors.accent = "red"; }, /hex colour/],
    ["bad team slug", (d) => { d.teams[0].id = "Bad Id"; d.players.forEach((p) => { if (p.teamId === "comets") p.teamId = "Bad Id"; }); }, /lowercase/],
    ["rating out of range", (d) => { d.players[0].r.tech = 140; }, /tech rating must be a whole number from 1 to 100/],
    ["non-integer age", (d) => { d.players[0].age = 22.5; }, /age must be a whole number/],
    ["unknown role", (d) => { (d.players[0] as { role: string }).role = "CAPTAIN"; }, /role must be one of/],
    ["bowler without a bowling type", (d) => { const p = d.players.find((x) => x.role === "BOWL")!; p.bowl = "none"; }, /needs a bowling type/],
    ["duplicate player id", (d) => { d.players[1].id = d.players[0].id; }, /already used by player 1/],
    ["unknown team for player", (d) => { d.players[0].teamId = "nowhere"; }, /doesn't exist/],
    ["squad too small", (d) => { d.players = d.players.filter((p, i) => p.teamId !== "comets" || i < 14); }, /squad must have 15–25 players/],
    ["squad too big", (d) => { for (let i = 0; i < 8; i++) d.players.push({ ...d.players[0], id: `comets-extra-${i}`, short: `Extra${i}` }); }, /squad must have 15–25 players \(has 26\)/],
    ["no keeper", (d) => { d.players.forEach((p) => { if (p.teamId === "comets" && p.role === "WK") p.role = "BAT"; }); }, /no wicket-keeper/],
    ["too many overseas", (d) => { d.players.forEach((p) => { if (p.teamId === "comets") p.overseas = true; }); }, /can't field a legal XI/],
    ["control characters", (d) => { d.teams[0].name = "Bad\nName"; }, /line breaks/],
    ["long league name", (d) => { d.league.name = "x".repeat(61); }, /League name must be/],
    ["duplicate award names", (d) => { d.awards.mvp.name = d.awards.emerging.name; }, /different name/],
    ["same short name twice in a squad", (d) => { d.players[1].short = d.players[0].short; }, /two players use the short name/],
  ];
  for (const [name, mutate, msg] of bad) {
    it(`rejects: ${name}`, () => {
      const d = defaultDataset();
      mutate(d);
      const v = validateDataset(d);
      assert.equal(v.ok, false, name);
      assert.ok(v.errors.some((e) => msg.test(e.message)), `${name}: ${JSON.stringify(v.errors.slice(0, 4))}`);
      for (const e of v.errors) assert.ok(e.path !== undefined && e.message.length > 5);
    });
  }

  it("rejects non-objects and hostile sizes quickly", () => {
    assert.equal(validateDataset(null).ok, false);
    assert.equal(validateDataset("x").ok, false);
    const huge = { ...defaultDataset(), players: Array.from({ length: 5000 }, () => ({})) };
    const v = validateDataset(huge);
    assert.equal(v.ok, false);
    assert.ok(v.errors.some((e) => /Too many players/.test(e.message)));
  });

  it("4 and 12 teams are valid; 13 are not", () => {
    assert.ok(validateDataset(datasetWith(4)).ok);
    assert.ok(validateDataset(datasetWith(12)).ok, JSON.stringify(validateDataset(datasetWith(12)).errors.slice(0, 3)));
    assert.equal(validateDataset(datasetWith(13)).ok, false);
  });

  it("suggestXI always finds a legal XI for any valid squad (fallback for odd squads)", () => {
    const d = defaultDataset();
    // Make comets' best players overseas so the greedy pick would overflow the overseas cap.
    const squad = d.players.filter((p) => p.teamId === "comets");
    squad.forEach((p, i) => { p.overseas = i % 2 === 0 && p.role !== "WK"; });
    const v = validateDataset(d);
    if (!v.ok) return; // only meaningful when the squad is still legal
    const r = datasetRoster(v.data);
    const xi = suggestXI(r, "comets");
    assert.equal(validateXI(r, "comets", xi.players, xi.keeper), null);
  });
});

/* ------------------------------ CSV ------------------------------ */

describe("dataset CSV", () => {
  it("round-trips export → import to an identical dataset", () => {
    const ds = defaultDataset();
    const csv = datasetToCsv(ds);
    assert.ok(csv.teams.startsWith("id,name,short,city,primary,secondary,accent,motto,ground,style\r\n"));
    assert.ok(csv.players.startsWith("id,teamId,name,short,role,bat,bowl,arm,overseas,nation,age,tech,power,skill,control,field\r\n"));
    const r = datasetFromCsv(csv, { league: { name: "other", shortName: "O", tagline: "" }, awards: DEFAULT_AWARDS });
    assert.deepEqual(r.errors, []);
    const v = validateDataset(r.raw);
    assert.ok(v.ok);
    assert.ok(isDeepStrictEqual(v.data, ds));
  });

  it("round-trips tricky text: commas, quotes, leading formula characters", () => {
    const ds = defaultDataset();
    ds.teams[0].motto = '=HYPERLINK("x"), "quoted"';
    ds.teams[1].style = "+1 attitude, @home";
    ds.teams[2].motto = "-minus start";
    ds.league.tagline = "@league, \"fun\"";
    const csv = datasetToCsv(ds);
    const v = validateDataset(datasetFromCsv(csv, ds).raw);
    assert.ok(v.ok, JSON.stringify(v.errors.slice(0, 3)));
    assert.ok(isDeepStrictEqual(v.data, ds));
  });

  it("escapes formula injection on export", () => {
    assert.equal(csvCell("=1+2"), "'=1+2");
    assert.equal(csvCell("+cmd"), "'+cmd");
    assert.equal(csvCell("-2"), "'-2");
    assert.equal(csvCell("@SUM(A1)"), "'@SUM(A1)");
    assert.equal(csvCell("\tx"), "'\tx");
    assert.equal(csvCell('=HYPERLINK("a","b")'), `"'=HYPERLINK(""a"",""b"")"`);
    assert.equal(csvCell("plain"), "plain");
    assert.equal(csvCell(42), "42");
    assert.equal(unguardCell("'=1+2"), "=1+2");
    assert.equal(unguardCell("'plain"), "'plain");
    const exported = datasetToCsv({ ...defaultDataset(), teams: defaultDataset().teams.map((t, i) => (i === 0 ? { ...t, motto: "=cmd|' /C calc'!A0" } : t)) }).teams;
    for (const row of parseCsv(exported)) for (const cell of row) assert.ok(!/^[=+\-@]/.test(cell), `unescaped cell ${cell}`);
  });

  it("parses strictly and reports problems per file / row", () => {
    assert.deepEqual(parseCsv('a,b\r\n"x, y","z ""q"""\n'), [["a", "b"], ["x, y", 'z "q"']]);
    assert.deepEqual(parseCsv("﻿a,b\n1,2"), [["a", "b"], ["1", "2"]]);
    assert.throws(() => parseCsv('a,b\n"open,2'), /never closed/);
    assert.throws(() => parseCsv('a,b\nx"y,2'), /quote can only start/);
    const ds = defaultDataset();
    const csv = datasetToCsv(ds);
    const missing = datasetFromCsv({ teams: "id,name\nx,y", players: csv.players }, ds);
    assert.equal(missing.raw, null);
    assert.ok(missing.errors.some((e) => /missing columns/.test(e.message)));
    const unknown = datasetFromCsv({ teams: csv.teams.replace("style", "colour2"), players: csv.players }, ds);
    assert.ok(unknown.errors.some((e) => /unknown column "colour2"/.test(e.message)));
    const badNum = datasetFromCsv({ teams: csv.teams, players: csv.players.replace(/,27,68,78,0,0,78/, ",old,68,78,0,0,78") }, ds);
    assert.ok(badNum.errors.some((e) => /column age.*not a whole number/.test(e.message)));
    const badLeague = datasetFromCsv({ teams: csv.teams, players: csv.players, league: "key,value\nleague.colour,#fff\n" }, ds);
    assert.ok(badLeague.errors.some((e) => /unknown key/.test(e.message)));
    assert.equal(toCsv([["a", "b"]]), "a,b\r\n");
  });
});

/* ------------------------------ seasons with 4–12 teams ------------------------------ */

/** Runs a whole AI season (league + playoffs) on a roster with pure engine functions; returns the champion. */
function runSeason(ds: LeagueDataset, length: "QUICK" | "FULL", seed: string) {
  const roster = datasetRoster(ds);
  const ids = ds.teams.map((t) => t.id);
  const fixtures = generateFixtures(ids, length, seed);
  const cards: Scorecard[] = [];
  const play = (home: string, away: string, mid: string): MatchResult => {
    const st = simulateMatch({ matchId: mid, seed, overs: 2, difficulty: "NORMAL", home, away, roster });
    cards.push(buildScorecard(st));
    return st.result!;
  };
  const results = fixtures.map((f, i) => ({ home: f.home, away: f.away, result: play(f.home, f.away, `l${i}`) }));
  const table = computeTable(ids, results);
  const [q1f, elf] = playoffStart(table);
  const q1 = play(q1f.home, q1f.away, "q1"), el = play(elf.home, elf.away, "el");
  const q2f = qualifier2(q1, el);
  const q2 = play(q2f.home, q2f.away, "q2");
  const ff = finalFixture(q1, q2);
  const fin = play(ff.home, ff.away, "final");
  const stats = aggregateStats(cards, roster);
  return { fixtures, table, champion: fin.winner, awards: computeAwards(stats, roster), stats };
}

describe("seasons for 4–12 teams", () => {
  for (const n of [4, 5, 7, 10, 12]) {
    it(`${n} teams: balanced fixtures, table, playoffs and a champion`, () => {
      const ds = datasetWith(n);
      for (const length of ["QUICK", "FULL"] as const) {
        const s = runSeason(ds, length, `n${n}${length}`);
        const games = leagueGamesPerTeam(n, length);
        for (const t of ds.teams) {
          const mine = s.fixtures.filter((f) => f.home === t.id || f.away === t.id);
          assert.equal(mine.length, games, `${t.id} games`);
          const opps = new Set(mine.map((f) => (f.home === t.id ? f.away : f.home)));
          assert.equal(opps.size, n - 1);
          // Every team plays at most once per matchday (odd n → one team rests each matchday).
          const days = mine.map((f) => f.matchday);
          assert.equal(new Set(days).size, days.length);
        }
        assert.equal(s.table.length, n);
        assert.ok(s.table.every((r) => r.played === games));
        assert.ok(ds.teams.some((t) => t.id === s.champion));
        assert.ok(s.awards.goldBat && s.awards.goldBall && s.awards.mvp);
        assert.ok(s.stats.every((p) => ds.players.some((q) => q.id === p.playerId && q.name === p.name)));
      }
    });
  }
  it("4 teams: every team reaches the playoffs (Q1 1v2, Eliminator 3v4)", () => {
    const s = runSeason(datasetWith(4), "QUICK", "four");
    const [q1, el] = playoffStart(s.table);
    assert.deepEqual(new Set([q1.home, q1.away, el.home, el.away]).size, 4);
  });
});

/* ------------------------------ snapshot immutability ------------------------------ */

type Row = { id: string; name: string; version: number; data: unknown; status: "DRAFT" | "PUBLISHED" | "ARCHIVED"; notes: string | null; createdById: string | null; createdAt: Date; updatedAt: Date; publishedAt: Date | null };

/** Minimal in-memory stand-in for the Prisma calls LeagueDatasetService makes. */
function fakePrisma() {
  const rows: Row[] = [];
  const seasons: { datasetId: string }[] = [];
  let n = 0;
  const match = (r: Row, where: Record<string, unknown> = {}) => Object.entries(where).every(([k, v]) => (r as unknown as Record<string, unknown>)[k] === v);
  const leagueDataset = {
    count: async (a?: { where?: Record<string, unknown> }) => rows.filter((r) => match(r, a?.where)).length,
    create: async ({ data }: { data: Partial<Row> }) => {
      if (rows.some((r) => r.version === data.version)) throw new Error("unique version");
      const row: Row = { id: data.id ?? `ds${String(++n).padStart(10, "0")}`, name: data.name!, version: data.version!, data: clone(data.data), status: data.status ?? "DRAFT", notes: data.notes ?? null, createdById: data.createdById ?? null, createdAt: new Date(), updatedAt: new Date(), publishedAt: data.publishedAt ?? null };
      rows.push(row);
      return clone(row);
    },
    findFirst: async (a: { where?: Record<string, unknown> }) => clone(rows.find((r) => match(r, a.where)) ?? null),
    findUnique: async (a: { where: { id: string } }) => clone(rows.find((r) => r.id === a.where.id) ?? null),
    findMany: async (a: { where?: Record<string, unknown> } = {}) => rows.filter((r) => match(r, a.where)).map((r) => ({ ...clone(r), createdBy: null })),
    aggregate: async () => ({ _max: { version: rows.length ? Math.max(...rows.map((r) => r.version)) : null } }),
    updateMany: async ({ where, data }: { where: Record<string, unknown>; data: Partial<Row> }) => {
      const hit = rows.filter((r) => match(r, where));
      for (const r of hit) Object.assign(r, clone(data));
      return { count: hit.length };
    },
    update: async ({ where, data }: { where: { id: string }; data: Partial<Row> }) => Object.assign(rows.find((r) => r.id === where.id)!, clone(data)),
    delete: async ({ where }: { where: { id: string } }) => { rows.splice(rows.findIndex((r) => r.id === where.id), 1); },
  };
  const prisma = {
    leagueDataset,
    leagueSeason: {
      count: async (a: { where: { datasetId: string } }) => seasons.filter((s) => s.datasetId === a.where.datasetId).length,
      groupBy: async () => [...new Set(seasons.map((s) => s.datasetId))].map((d) => ({ datasetId: d, _count: { _all: seasons.filter((s) => s.datasetId === d).length } })),
    },
    $executeRaw: async () => 0,
    $transaction: async <T>(fn: (tx: unknown) => Promise<T>) => fn(prisma),
  };
  return { prisma, rows, seasons };
}

describe("dataset versions (service)", () => {
  const actor = { id: "admin1", role: "SUPER_ADMIN" } as never;
  const audit: { action: string }[] = [];
  const setup = async () => {
    const f = fakePrisma();
    const svc = new LeagueDatasetService(f.prisma as never, { record: async (_a: string, action: string) => { audit.push({ action }); } } as never);
    await svc.ensureDefault();
    return { ...f, svc };
  };

  it("creates v1 from the built-in data and publishes exactly one version at a time", async () => {
    const { svc, rows } = await setup();
    assert.equal(rows.length, 1);
    const v1 = await svc.published();
    assert.equal(v1.version, 1);
    assert.ok(isDeepStrictEqual(v1.data, defaultDataset()));
    const d2 = await svc.createDraft(actor, undefined, "v2");
    const d3 = await svc.createDraft(actor, undefined, "v3");
    assert.deepEqual([d2.version, d3.version], [2, 3]);
    await svc.publish(actor, d2.id);
    await svc.publish(actor, d3.id);
    assert.equal(rows.filter((r) => r.status === "PUBLISHED").length, 1);
    assert.equal((await svc.published()).id, d3.id);
    assert.deepEqual(rows.map((r) => r.status), ["ARCHIVED", "ARCHIVED", "PUBLISHED"]);
    await assert.rejects(svc.publish(actor, d3.id), /already published/);
    // Re-publishing an archived version (e.g. restoring the original) works.
    await svc.publish(actor, rows[0].id);
    assert.equal((await svc.published()).version, 1);
    assert.equal(rows.filter((r) => r.status === "PUBLISHED").length, 1);
    assert.ok(audit.filter((a) => a.action === "league_dataset.publish").length >= 3);
  });

  it("refuses to publish an invalid draft and to edit / delete published or in-use versions", async () => {
    const { svc, rows, seasons } = await setup();
    const d = await svc.createDraft(actor, undefined, "broken");
    const data = clone(d.data);
    data.teams[0].short = "";
    const saved = await svc.updateDraft(actor, d.id, { data });
    assert.equal(saved.validation.ok, false);
    await assert.rejects(svc.publish(actor, d.id), /validation error/);
    await assert.rejects(svc.updateDraft(actor, rows[0].id, { name: "nope" }), /Only drafts can be edited/);
    await assert.rejects(svc.remove(actor, rows[0].id), /published version can't be deleted/);
    const fixed = await svc.updateDraft(actor, d.id, { data: defaultDataset() });
    assert.ok(fixed.validation.ok);
    await svc.publish(actor, d.id);
    seasons.push({ datasetId: rows[0].id });
    await assert.rejects(svc.remove(actor, rows[0].id), /uses this version/);
    const spare = await svc.createDraft(actor, undefined, "spare");
    assert.deepEqual(await svc.remove(actor, spare.id), { ok: true });
    assert.ok(audit.some((a) => a.action === "league_dataset.delete"));
  });

  it("publishing renamed teams never changes an existing season's snapshot or replay; new seasons get the new data", async () => {
    const { svc } = await setup();
    const v1 = await svc.published();
    // An "existing season" stores v1's id; play one user match and one AI match against it.
    const seasonDataset = v1.id;
    const r1 = await svc.roster(seasonDataset);
    const cfg = { matchId: "snap1", seed: "snap", overs: 2 as const, difficulty: "NORMAL" as const, home: "comets", away: "pearls", userTeam: null, roster: subRoster(r1, ["comets", "pearls"]) };
    const before = simulateMatch(cfg);
    // v2: rename a team, a player and the run-leader award, then publish.
    const draft = await svc.createDraft(actor, undefined, "renamed");
    const data = clone(draft.data);
    data.teams[0].name = "Renamed Comets";
    data.players[0].name = "Renamed Player";
    data.awards.runLeader.name = "Top Scorer Cap";
    await svc.updateDraft(actor, draft.id, { data });
    await svc.publish(actor, draft.id);
    // The old season still resolves to v1 (immutable, even though it is now ARCHIVED).
    const again = await svc.roster(seasonDataset);
    assert.equal(again.teams[0].name, "Suryanagar Comets");
    assert.ok(isDeepStrictEqual(again, datasetRoster(defaultDataset())));
    const after = simulateMatch({ ...cfg, roster: subRoster(again, ["comets", "pearls"]) });
    assert.ok(isDeepStrictEqual(clone(after), clone(before)));
    assert.match(after.result!.text, /Suryanagar Comets|Hirapur Pearls/);
    // New seasons read the published dataset → v2 names.
    const pub = await svc.published();
    assert.equal(pub.data.teams[0].name, "Renamed Comets");
    assert.equal(pub.data.awards.runLeader.name, "Top Scorer Cap");
    const v2match = simulateMatch({ ...cfg, roster: subRoster(datasetRoster(pub.data), ["comets", "pearls"]) });
    assert.equal(v2match.result!.winner, before.result!.winner); // same ratings + seed → same cricket, new names
    assert.ok(!/Suryanagar/.test(v2match.result!.text) || v2match.result!.winner !== "comets");
    // Drafts are never public.
    const d = await svc.createDraft(actor, undefined, "secret");
    await assert.rejects(svc.byId(d.id), /not found/);
  });

  it("replays a user match identically from its action log with the stored roster", () => {
    const roster = subRoster(DEFAULT_ROSTER, ["kites", "lunars"]);
    const cfg = { matchId: "ur1", seed: "ur", overs: 2 as const, difficulty: "HARD" as const, home: "kites", away: "lunars", userTeam: "kites", roster };
    const st = replayMatch(cfg, [{ type: "TOSS", call: "heads" }, { type: "SIM_MATCH" }].slice(0, 1) as never);
    const r = replayMatch(cfg, st.actions);
    assert.ok(isDeepStrictEqual(r, st));
  });
});

/* ------------------------------ permissions ------------------------------ */

describe("league.manage permission", () => {
  it("only admins and super admins hold it", () => {
    assert.equal(can("USER", "league.manage"), false);
    assert.equal(can("SUPPORT", "league.manage"), false);
    assert.equal(can("MODERATOR", "league.manage"), false);
    assert.equal(can("ADMIN", "league.manage"), true);
    assert.equal(can("SUPER_ADMIN", "league.manage"), true);
  });
  it("every admin league route requires it", () => {
    const proto = LeagueAdminController.prototype as unknown as Record<string, unknown>;
    const routes = Object.getOwnPropertyNames(proto).filter((k) => k !== "constructor");
    assert.ok(routes.length >= 8);
    for (const k of routes) assert.equal(Reflect.getMetadata(PERM_KEY, proto[k] as object), "league.manage", k);
  });
});
