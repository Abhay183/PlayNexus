import "reflect-metadata";
import { strict as assert } from "node:assert";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, it } from "node:test";
import { crc32, deflateRawSync } from "node:zlib";
import type { PrismaClient } from "@prisma/client";
import { can } from "../src/common/permissions";
import { PERM_KEY } from "../src/common/decorators";
import { validateCricsheet, type CsMatch } from "../src/cricket-history/cricsheet";
import { HistoryAdminController } from "../src/cricket-history/history-admin.controller";
import { runImport } from "../src/cricket-history/importer";
import { BOWLER_WICKET_KINDS, oversToBalls, parseMatch, resultText } from "../src/cricket-history/parse";
import { computeTable, nrrLines, type StandingMatch } from "../src/cricket-history/standings";
import { readZip } from "../src/cricket-history/zip";

const FIX = join(__dirname, "fixtures", "cricsheet");
const raw = (name: string) => readFileSync(join(FIX, name));
const load = (name: string): CsMatch => {
  const v = validateCricsheet(JSON.parse(raw(name).toString("utf8")));
  assert.ok(v.ok, v.ok ? "" : v.errors.join("; "));
  return v.data;
};
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/* -------------------------------------------------------------- parser */

describe("cricsheet parser", () => {
  const p = parseMatch(1001, load("1001.json"));
  const [i1, i2] = p.innings;

  it("reconciles and derives match facts only from the file", () => {
    assert.deepEqual(p.issues, []);
    assert.equal(p.season, 2026); // year of first date, not the "2025/26" label
    assert.equal(p.seasonLabel, "2025/26");
    assert.equal(p.winner, "Beta XI");
    assert.equal(p.marginWickets, 10);
    assert.deepEqual(p.playerOfMatch, ["B1"]);
    assert.equal(resultText(p), "Beta XI won by 10 wickets");
    assert.ok(!p.people.some((x) => x.name === "Umpire One"), "officials are not stored as players");
  });

  it("computes innings totals, extras and legal balls", () => {
    assert.equal(i1.runs, 17); assert.equal(i1.wickets, 3); assert.equal(i1.legalBalls, 11); // over 0 has a wide → 5 legal balls
    assert.deepEqual(i1.extras, { wides: 1, noballs: 1, byes: 0, legbyes: 1, penalty: 0, total: 3 });
    assert.deepEqual(i1.overs.map((o) => [o.runs, o.wickets, o.total]), [[12, 1, 12], [5, 2, 17]]);
    assert.equal(i2.runs, 18); assert.equal(i2.legalBalls, 5); assert.equal(i2.targetRuns, 18); assert.equal(i2.targetBalls, 12);
  });

  it("builds the batting card (balls faced exclude wides; dismissal text)", () => {
    const card = Object.fromEntries(p.batting.filter((b) => b.inningsNo === 1).map((b) => [b.name, b]));
    assert.deepEqual([card.A1.runs, card.A1.balls, card.A1.fours, card.A1.out, card.A1.dismissalText], [5, 3, 1, true, "run out (B3)"]);
    assert.deepEqual([card.A2.runs, card.A2.balls, card.A2.dismissalText], [0, 2, "c B2 b B1"]);
    assert.deepEqual([card.A3.runs, card.A3.balls, card.A3.sixes, card.A3.out, card.A3.dismissalText], [7, 3, 1, false, "not out"]);
    assert.deepEqual([card.A4.runs, card.A4.balls, card.A4.dismissalText], [2, 4, "b B2"]);
    assert.deepEqual(card.A1.position, 1); assert.deepEqual(card.A2.position, 2);
    assert.deepEqual(i1.didNotBat, ["A5"]);
  });

  it("credits bowlers only for bowler wicket kinds and charges wides/no-balls, not leg-byes", () => {
    const b = Object.fromEntries(p.bowling.filter((x) => x.inningsNo === 1).map((x) => [x.name, x]));
    assert.deepEqual([b.B1.balls, b.B1.runs, b.B1.wickets, b.B1.dots, b.B1.wides, b.B1.maidens], [5, 12, 1, 2, 1, 0]);
    assert.deepEqual([b.B2.balls, b.B2.runs, b.B2.wickets, b.B2.dots, b.B2.noballs], [6, 4, 1, 5, 1]); // run out not credited
    for (const k of ["run out", "retired hurt", "retired out", "obstructing the field"]) assert.ok(!BOWLER_WICKET_KINDS.has(k), k);
    for (const k of ["bowled", "caught", "caught and bowled", "lbw", "stumped", "hit wicket"]) assert.ok(BOWLER_WICKET_KINDS.has(k), k);
  });

  it("treats retired hurt as a fall but not a team wicket", () => {
    assert.equal(i2.wickets, 0);
    const b2 = p.batting.find((b) => b.inningsNo === 2 && b.name === "B2")!;
    assert.equal(b2.out, false); assert.equal(b2.dismissalText, "retired hurt");
    assert.deepEqual(i2.fow.map((f) => [f.n, f.runs, f.player]), [[null, 17, "B2"]]);
  });

  it("records fall of wickets and partnerships", () => {
    assert.deepEqual(i1.fow.map((f) => [f.n, f.runs, f.over, f.player, f.kind]), [[1, 6, "0.4", "A2", "caught"], [2, 15, "1.2", "A1", "run out"], [3, 17, "1.6", "A4", "bowled"]]);
    assert.deepEqual(i1.partnerships.map((x) => [x.runs, x.balls, x.unbroken]), [[6, 4, false], [9, 3, false], [2, 4, false]]);
    assert.deepEqual(i1.partnerships[1].batters.map((b) => [b.name, b.runs]).sort(), [["A1", 0], ["A3", 7]]);
    assert.equal(i1.partnerships.reduce((s, x) => s + x.runs, 0), i1.runs);
    const last = i2.partnerships[i2.partnerships.length - 1];
    assert.equal(last.unbroken, true);
  });

  it("credits fielding (catch, run out) to named non-substitute fielders", () => {
    const f = Object.fromEntries(p.fielding.map((x) => [x.name, x]));
    assert.equal(f.B2.catches, 1); assert.equal(f.B3.runOuts, 1);
    const sub = clone(load("1001.json"));
    sub.innings[0].overs[0].deliveries[4].wickets![0].fielders = [{ name: "B4", substitute: true }];
    const ps = parseMatch(1001, sub);
    assert.ok(!ps.fielding.some((x) => x.name === "B4"));
    assert.equal(ps.batting.find((b) => b.name === "A2")!.dismissalText, "c sub (B4) b B1");
  });

  it("keeps super overs on the card but flags them", () => {
    const t = parseMatch(1002, load("1002.json"));
    assert.deepEqual(t.issues, []);
    assert.equal(t.resultType, "tie"); assert.equal(t.eliminator, "Alpha XI");
    assert.deepEqual(t.innings.map((i) => i.superOver), [false, false, true, true]);
    assert.ok(t.batting.filter((b) => b.inningsNo >= 3).every((b) => b.superOver));
    assert.equal(resultText(t), "Match tied – Alpha XI won the super over");
  });
});

/* ------------------------------------------------------ reconciliation */

describe("reconciliation & validation", () => {
  it("flags a delivery whose runs.total disagrees with its components", () => {
    const m = clone(load("1001.json"));
    m.innings[0].overs[0].deliveries[0].runs.total = 5;
    const p = parseMatch(1001, m);
    assert.ok(p.issues.some((i) => i.includes("runs.total 5")), p.issues.join("; "));
  });

  it("flags an extras breakdown that does not add up", () => {
    const m = clone(load("1001.json"));
    m.innings[0].overs[0].deliveries[1].extras = { wides: 2 };
    assert.ok(parseMatch(1001, m).issues.some((i) => i.includes("extras breakdown")));
  });

  it("flags a result margin that contradicts the scores", () => {
    const m = clone(load("1001.json"));
    m.info.outcome = { winner: "Beta XI", by: { wickets: 7 } };
    assert.ok(parseMatch(1001, m).issues.some((i) => i.includes("wickets margin")));
  });

  it("flags a target that is not first-innings total + 1", () => {
    const m = clone(load("1001.json"));
    m.innings[1].target = { overs: 2, runs: 30 };
    assert.ok(parseMatch(1001, m).issues.some((i) => i.startsWith("target 30")));
  });

  it("rejects malformed files at the schema", () => {
    const bad = clone(JSON.parse(raw("1001.json").toString())) as Record<string, any>;
    bad.info.teams = ["Only one"];
    bad.innings[0].overs[0].deliveries[0].runs.batter = -1;
    bad.innings[0].overs[0].deliveries[1].extras = { bonus: 1 };
    const v = validateCricsheet(bad);
    assert.equal(v.ok, false);
    if (!v.ok) assert.ok(v.errors.length >= 3, v.errors.join("; "));
    assert.equal(validateCricsheet("not an object").ok, false);
  });
});

/* -------------------------------------------------- points table & NRR */

const inn = (team: string, runs: number, legalBalls: number, allOut = false, extra: Partial<StandingMatch["innings"][number]> = {}) =>
  ({ team, runs, legalBalls, allOut, targetRuns: null, targetBalls: null, superOver: false, ...extra });
const match = (id: number, a: string, b: string, resultType: string, winner: string | null, innings: StandingMatch["innings"], extra: Partial<StandingMatch> = {}): StandingMatch =>
  ({ id, team1: a, team2: b, resultType, winner, eliminator: null, method: null, oversLimit: 20, ballsPerOver: 6, innings, ...extra });

describe("net run rate", () => {
  it("charges a bowled-out side its full quota of overs", () => {
    const m = match(1, "P", "Q", "win", "P", [inn("P", 180, 120), inn("Q", 100, 90, true)]);
    const [p, q] = nrrLines(m)!;
    assert.deepEqual(p, { team: "P", runs: 180, balls: 120 });
    assert.deepEqual(q, { team: "Q", runs: 100, balls: 120 }); // 15 overs bowled out → counted as 20
    const t = computeTable([m]);
    assert.equal(t[0].team, "P"); assert.equal(t[0].nrr, 4); // 180/20 − 100/20
    assert.equal(t[1].nrr, -4);
  });

  it("uses actual balls when the chase is completed early", () => {
    const m = match(1, "P", "Q", "win", "Q", [inn("P", 120, 120), inn("Q", 121, 90, false, { targetRuns: 121, targetBalls: 120 })]);
    const t = computeTable([m]);
    const q = t.find((r) => r.team === "Q")!;
    assert.equal(q.nrr, Math.round((121 / 15 - 120 / 20) * 1000) / 1000);
  });

  it("applies the rain rule: side batting first credited with target−1 off the revised overs", () => {
    const m = match(1, "P", "Q", "win", "Q", [inn("P", 150, 120), inn("Q", 70, 48, false, { targetRuns: 68, targetBalls: 60 })], { method: "D/L" });
    const [p, q] = nrrLines(m)!;
    assert.deepEqual(p, { team: "P", runs: 67, balls: 60 });
    assert.deepEqual(q, { team: "Q", runs: 70, balls: 48 });
  });

  it("excludes no-results and super overs", () => {
    assert.equal(nrrLines(match(1, "P", "Q", "no result", null, [inn("P", 50, 30)])), null);
    const tie = match(2, "P", "Q", "tie", null, [inn("P", 150, 120), inn("Q", 150, 120), inn("Q", 10, 6, false, { superOver: true }), inn("P", 11, 4, false, { superOver: true })], { eliminator: "P" });
    const [p, q] = nrrLines(tie)!;
    assert.equal(p.runs, 150); assert.equal(q.runs, 150);
  });

  it("parses overs notation", () => { assert.equal(oversToBalls(6), 36); assert.equal(oversToBalls(15.4), 94); });
});

describe("points table", () => {
  it("awards 2 for a win, 1 each for no result, super-over winner takes a tie", () => {
    const t = computeTable([
      match(1, "P", "Q", "win", "P", [inn("P", 160, 120), inn("Q", 150, 120)]),
      match(2, "Q", "R", "no result", null, [inn("Q", 40, 30)]),
      match(3, "R", "P", "tie", null, [inn("R", 140, 120), inn("P", 140, 120)], { eliminator: "R" }),
      match(4, "P", "R", "tie", null, [inn("P", 100, 120), inn("R", 100, 120)]),
    ]);
    const row = Object.fromEntries(t.map((r) => [r.team, r]));
    assert.deepEqual([row.P.played, row.P.won, row.P.lost, row.P.tied, row.P.noResult, row.P.points], [3, 1, 0, 2, 0, 3]);
    assert.deepEqual([row.Q.played, row.Q.lost, row.Q.noResult, row.Q.points], [2, 1, 1, 1]);
    assert.deepEqual([row.R.played, row.R.tied, row.R.noResult, row.R.points], [3, 2, 1, 4]);
    assert.deepEqual(t.map((r) => r.team), ["R", "P", "Q"]);
    for (const r of t) assert.equal(r.played, r.won + r.lost + r.tied + r.noResult);
  });
});

/* -------------------------------------------------------------- zip */

function makeZip(files: Record<string, Buffer | string>): Buffer {
  const locals: Buffer[] = [], centrals: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.isBuffer(content) ? content : Buffer.from(content);
    const comp = deflateRawSync(data);
    const nameBuf = Buffer.from(name);
    const crc = crc32(data);
    const loc = Buffer.alloc(30);
    loc.writeUInt32LE(0x04034b50, 0); loc.writeUInt16LE(20, 4); loc.writeUInt16LE(8, 8); loc.writeUInt32LE(crc, 14);
    loc.writeUInt32LE(comp.length, 18); loc.writeUInt32LE(data.length, 22); loc.writeUInt16LE(nameBuf.length, 26);
    const cen = Buffer.alloc(46);
    cen.writeUInt32LE(0x02014b50, 0); cen.writeUInt16LE(20, 4); cen.writeUInt16LE(20, 6); cen.writeUInt16LE(8, 10); cen.writeUInt32LE(crc, 16);
    cen.writeUInt32LE(comp.length, 20); cen.writeUInt32LE(data.length, 24); cen.writeUInt16LE(nameBuf.length, 28); cen.writeUInt32LE(offset, 42);
    locals.push(loc, nameBuf, comp); centrals.push(cen, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

describe("safe zip reader", () => {
  it("reads accepted entries in memory and rejects traversal / unexpected names", () => {
    const z = readZip(makeZip({ "1.json": "{}", "../evil.json": "x", "/abs.json": "x", "dir/../../x.json": "x", "notes.exe": "x" }), (n) => /^\d+\.json$/.test(n));
    assert.deepEqual(z.entries.map((e) => [e.name, e.data.toString()]), [["1.json", "{}"]]);
    assert.deepEqual(z.rejected.map((r) => r.reason).sort(), ["absolute path", "parent traversal", "parent traversal", "unexpected file"]);
  });

  it("enforces size caps (zip-bomb guard)", () => {
    const z = readZip(makeZip({ "1.json": Buffer.alloc(5000, 32) }), () => true, { maxEntries: 10, maxEntryBytes: 1000, maxTotalBytes: 10_000 });
    assert.equal(z.entries.length, 0); assert.match(z.rejected[0].reason, /larger than/);
    assert.throws(() => readZip(Buffer.from("not a zip at all, definitely not"), () => true), /Not a ZIP/);
  });
});

/* ------------------------------------------------- idempotent re-import */

/** In-memory stand-in for the handful of Prisma calls the importer makes. */
function fakePrisma() {
  const db = { imports: [] as any[], matches: new Map<number, any>(), children: new Map<number, number>(), players: new Map<string, string>() };
  let seq = 0;
  const child = { createMany: async ({ data }: { data: any[] }) => { for (const r of data) db.children.set(r.matchId, (db.children.get(r.matchId) ?? 0) + 1); return { count: data.length }; } };
  const client: any = {
    histImport: {
      findFirst: async ({ where }: any) => db.imports.filter((i) => i.status === where.status && (!where.startedAt || i.startedAt > where.startedAt.gt)).sort((a, b) => (b.finishedAt ?? 0) - (a.finishedAt ?? 0))[0] ?? null,
      create: async ({ data }: any) => { const r = { id: `imp${++seq}`, status: "RUNNING", startedAt: new Date(), finishedAt: null, ...data }; db.imports.push(r); return r; },
      update: async ({ where, data }: any) => { const r = db.imports.find((i) => i.id === where.id); Object.assign(r, data); return r; },
    },
    histMatch: {
      findMany: async () => [...db.matches.values()].map((m) => ({ id: m.id, contentHash: m.contentHash })),
      delete: async ({ where }: any) => { db.matches.delete(where.id); db.children.delete(where.id); },
      create: async ({ data }: any) => { db.matches.set(data.id, data); return data; },
    },
    histInnings: child, histBatting: child, histBowling: child, histFielding: child, histAppearance: child,
    histPlayer: {
      findMany: async () => [...db.players].map(([id, name]) => ({ id, name })),
      createMany: async ({ data }: any) => { for (const p of data) db.players.set(p.id, p.name); },
      update: async ({ where, data }: any) => { db.players.set(where.id, data.name); },
    },
    $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn(client),
  };
  return { client: client as PrismaClient, db };
}

describe("import pipeline", () => {
  const dir = mkdtempSync(join(tmpdir(), "pn-hist-"));
  after(() => rmSync(dir, { recursive: true, force: true }));
  const quiet = { trigger: "cli" as const, dataDir: dir };

  it("imports, then no-ops on the same archive, then only rewrites changed matches", async () => {
    const { client, db } = fakePrisma();
    const zip1 = makeZip({ "1001.json": raw("1001.json"), "README.txt": "readme", "LICENSE.txt": "licence" });
    const s1 = await runImport(client, { ...quiet, buffer: zip1 });
    assert.equal(s1.status, "SUCCEEDED"); assert.equal(s1.created, 1); assert.equal(s1.skipped, 0);
    assert.equal(db.matches.size, 1);
    assert.ok(db.players.size >= 9 && !db.players.has("a000000a"), "officials excluded");

    const s2 = await runImport(client, { ...quiet, buffer: zip1 });
    assert.equal(s2.status, "NOOP"); assert.equal(db.imports.at(-1).status, "NOOP");

    const changed = JSON.parse(raw("1001.json").toString()); changed.meta.revision = 2;
    const broken = JSON.parse(raw("1002.json").toString()); broken.innings[0].overs[0].deliveries[0].runs.total = 9;
    const zip2 = makeZip({ "1001.json": JSON.stringify(changed), "1002.json": JSON.stringify(broken), "../x.json": "{}" });
    const s3 = await runImport(client, { ...quiet, buffer: zip2 });
    assert.equal(s3.status, "SUCCEEDED");
    assert.deepEqual([s3.created, s3.updated, s3.unchanged, s3.skipped], [0, 1, 0, 1]);
    assert.equal(db.matches.get(1001).revision, 2);
    assert.ok(!db.matches.has(1002), "a match that fails reconciliation is not stored");
    assert.ok(s3.failures.some((f) => f.matchId === 1002 && f.issues.some((i) => i.includes("runs.total 9 "))));
    assert.ok(s3.failures.some((f) => f.issues[0] === "rejected: parent traversal"));

    const s4 = await runImport(client, { ...quiet, buffer: makeZip({ "1001.json": JSON.stringify(changed), "1002.json": raw("1002.json") }) });
    assert.deepEqual([s4.created, s4.updated, s4.unchanged, s4.skipped], [1, 0, 1, 0]);
  });

  it("refuses to start while another import is running", async () => {
    const { client, db } = fakePrisma();
    db.imports.push({ id: "busy", status: "RUNNING", startedAt: new Date() });
    await assert.rejects(runImport(client, { ...quiet, buffer: makeZip({}) }), /already running/);
  });
});

/* --------------------------------------------------------- permissions */

describe("history.manage permission", () => {
  it("is ADMIN+ only and guards both admin routes", () => {
    assert.ok(can("ADMIN", "history.manage")); assert.ok(can("SUPER_ADMIN", "history.manage"));
    assert.ok(!can("MODERATOR", "history.manage")); assert.ok(!can("SUPPORT", "history.manage")); assert.ok(!can("USER", "history.manage"));
    for (const k of ["imports", "trigger"] as const) assert.equal(Reflect.getMetadata(PERM_KEY, HistoryAdminController.prototype[k]), "history.manage", k);
  });
});
