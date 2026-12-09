/**
 * Builds the "Indian Premier League 2026" league dataset as a DRAFT from licensed / open data only.
 *
 *   pnpm --filter api dataset:ipl              # uses cached downloads when present
 *   pnpm --filter api dataset:ipl --refresh    # re-download the register and re-query Wikidata
 *   pnpm --filter api dataset:ipl --no-save    # build + validate + write files, but don't touch the DB draft
 *
 * Sources (see scripts/build-ipl-dataset.md for licences, field mapping and the rating formulas):
 *   1. Cricsheet IPL ball-by-ball (already imported into the Hist* tables)   – ODC-By 1.0
 *   2. Cricsheet people register (people.csv: Cricsheet id -> ESPNcricinfo id) – ODC-By 1.0
 *   3. Wikidata (CC0), matched EXACTLY on ESPNcricinfo player id (P2697)     – DOB, nationality, hand, position
 *
 * It NEVER publishes. It saves (or updates) one DRAFT named DRAFT_NAME through LeagueDatasetService,
 * which writes the audit-log entries as the seeded admin user. The published dataset is never touched.
 */
import "../src/load-env";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, rename, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import {
  DEFAULT_ROSTER, DATASET_LIMITS, simulateMatch, buildScorecard, slugify, validateDataset,
  type BowlType, type Hand, type LeagueDataset, type Player, type Ratings, type Role, type Team,
} from "../src/league/engine";

/* ------------------------------ constants ------------------------------ */

export const DRAFT_NAME = "Indian Premier League 2026 (draft – needs legal clearance)";
/** Datasets this script must never modify (built-in + the ones the user made by hand). */
const PROTECTED_IDS = new Set(["nploriginaldataset0001", "cmxepnxj10022kxkvqv3r72er", "cmxepov4o0026kxkvooz232zr", "cmxeputmr002gkxkvbnyr5b4s"]);
const NOTES_MARKER = "Draft – publish only after legal clearance";
const SEASON = 2026;
/** Rating window and recency weights (most recent season counts most). */
const WEIGHTS: Record<number, number> = { 2026: 1, 2025: 0.6, 2024: 0.35, 2023: 0.2 };
const RATING_SEASONS = Object.keys(WEIGHTS).map(Number);
/** Role window (unweighted). */
const ROLE_SEASONS = [2024, 2025, 2026];
/** Age reference date. */
const AS_OF = new Date("2026-12-08T00:00:00Z");
const USER_AGENT = "PlayNexus-dataset-builder/1.0 (dev)";
const REGISTER_URL = "https://cricsheet.org/register/people.csv";
const WIKIDATA_SPARQL = "https://query.wikidata.org/sparql";
/** Cricsheet international match info (CSV "info" files only are read): nationality cross-check / fallback. */
const INTL_URLS = ["https://cricsheet.org/downloads/t20s_csv2.zip", "https://cricsheet.org/downloads/odis_csv2.zip"];

const API_ROOT = resolve(__dirname, "..");
const REGISTER_DIR = join(API_ROOT, "data", "cricsheet", "register");
const OUT_DIR = join(API_ROOT, "data", "ipl-dataset");
const WD_DIR = join(OUT_DIR, "wikidata");
const INTL_DIR = join(API_ROOT, "data", "cricsheet", "intl");

const ARGS = new Set(process.argv.slice(2));
const REFRESH = ARGS.has("--refresh");
const NO_SAVE = ARGS.has("--no-save");
const CALIBRATE = Number(process.env.CALIBRATE_MATCHES ?? 200);
/**
 * Engine calibration (documented in build-ipl-dataset.md): ratings are mapped onto the built-in dataset's
 * rating distributions, then batting ratings are shifted up / bowling ratings down by these many points so
 * AI-vs-AI 20-over scores land in a realistic range. Ordering always comes from the real stats.
 */
const BAT_SHIFT = Number(process.env.IPL_BAT_SHIFT ?? 4);
const BOWL_SHIFT = Number(process.env.IPL_BOWL_SHIFT ?? 4);

/**
 * Team colours: approximations of the franchises' widely known kit colours, typed in by PlayNexus as
 * plain hex values. NOT official brand assets – every value is listed as "unverified" in provenance.
 */
const TEAM_COLOURS: Record<string, { primary: string; secondary: string; accent: string }> = {
  "Chennai Super Kings": { primary: "#FDB913", secondary: "#1C3F94", accent: "#FFFFFF" },
  "Delhi Capitals": { primary: "#17449B", secondary: "#EF1B23", accent: "#FFFFFF" },
  "Gujarat Titans": { primary: "#1B2133", secondary: "#C8A951", accent: "#FFFFFF" },
  "Kolkata Knight Riders": { primary: "#3A225D", secondary: "#D4AF37", accent: "#FFFFFF" },
  "Lucknow Super Giants": { primary: "#0057B8", secondary: "#F28B00", accent: "#FFFFFF" },
  "Mumbai Indians": { primary: "#004BA0", secondary: "#D1AB3E", accent: "#FFFFFF" },
  "Punjab Kings": { primary: "#D71920", secondary: "#A7A9AC", accent: "#FFFFFF" },
  "Rajasthan Royals": { primary: "#EA1A85", secondary: "#254AA5", accent: "#FFFFFF" },
  "Royal Challengers Bengaluru": { primary: "#D11D26", secondary: "#1C1C1C", accent: "#C9A227" },
  "Sunrisers Hyderabad": { primary: "#F26522", secondary: "#1C1C1C", accent: "#FDB913" },
};
/** Commonly used abbreviations (typed in by PlayNexus; flagged in provenance). */
const TEAM_SHORT: Record<string, string> = {
  "Chennai Super Kings": "CSK", "Delhi Capitals": "DC", "Gujarat Titans": "GT", "Kolkata Knight Riders": "KKR", "Lucknow Super Giants": "LSG",
  "Mumbai Indians": "MI", "Punjab Kings": "PBKS", "Rajasthan Royals": "RR", "Royal Challengers Bengaluru": "RCB", "Sunrisers Hyderabad": "SRH",
};

/** Wikidata country (English label) -> cricket nation code used by the engine. */
const NATION_CODES: Record<string, string> = {
  India: "IND", Australia: "AUS", England: "ENG", "United Kingdom": "ENG", "South Africa": "RSA", "New Zealand": "NZ", "Sri Lanka": "SL",
  Afghanistan: "AFG", Bangladesh: "BAN", Pakistan: "PAK", Zimbabwe: "ZIM", Ireland: "IRE", "Republic of Ireland": "IRE", Netherlands: "NED", Scotland: "SCO",
  "United States": "USA", "United States of America": "USA", Nepal: "NEP", "United Arab Emirates": "UAE", Namibia: "NAM", Wales: "ENG",
  "West Indies": "WI", Jamaica: "WI", "Trinidad and Tobago": "WI", Barbados: "WI", Guyana: "WI", "Antigua and Barbuda": "WI", "Saint Kitts and Nevis": "WI",
  "Saint Lucia": "WI", "Saint Vincent and the Grenadines": "WI", Grenada: "WI", Dominica: "WI",
};
/** Wikidata "position played on team / speciality" (P413) English labels -> engine fields. */
const POSITION_BOWL: Record<string, BowlType> = {
  "fast bowler": "fast", "fast-medium bowler": "fast", "pace bowler": "fast", "seam bowler": "medium", "medium-pace bowler": "medium", "medium pace bowler": "medium",
  "off spinner": "off", "off spin bowler": "off", "leg spinner": "leg", "leg spin bowler": "leg", "slow left-arm orthodox": "orthodox",
  "left-arm orthodox spin bowler": "orthodox", "left-arm unorthodox spin bowler": "wrist", "left-arm wrist spin bowler": "wrist",
};
const HANDS_WD: Record<string, Hand> = { "right-handedness": "R", "left-handedness": "L" };

/* ------------------------------ provenance ------------------------------ */

type Source = "cricsheet-ipl" | "cricsheet-register" | "cricsheet-intl" | "wikidata" | "computed:cricsheet-ipl" | "inferred:cricsheet-ipl" | "playnexus-entry" | "fallback";
interface Prov { entity: "league" | "team" | "player"; id: string; name: string; field: string; value: string; source: Source; note: string; unverified: boolean }
const prov: Prov[] = [];
const note = (entity: Prov["entity"], id: string, name: string, field: string, value: unknown, source: Source, n = "", unverified = false) =>
  prov.push({ entity, id, name, field, value: String(value), source, note: n, unverified });

/* ------------------------------ helpers ------------------------------ */

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const round1 = (x: number) => Math.round(x * 10) / 10;

async function httpGet(url: string, accept: string, maxBytes: number): Promise<Buffer> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 90_000);
  try {
    const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: accept }, signal: ctrl.signal });
    if (!res.ok) throw new Error(`GET ${url.slice(0, 80)}… failed: HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error(`Response larger than ${maxBytes} bytes`);
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

/** Minimal RFC-4180 CSV parser (the register has no embedded newlines, but quotes are handled). */
function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
const csvCell = (v: string) => (/[",\n]/.test(v) || /^[=+\-@]/.test(v) ? `"${(/^[=+\-@]/.test(v) ? "'" : "") + v.replace(/"/g, '""')}"` : v);

/* ------------------------------ 1. register ------------------------------ */

async function loadRegister(): Promise<{ byId: Map<string, { name: string; unique: string; cricinfo: string[] }>; sha: string; path: string }> {
  await mkdir(REGISTER_DIR, { recursive: true });
  let path: string | null = null;
  if (!REFRESH) {
    const dirs = (await readdir(REGISTER_DIR, { withFileTypes: true })).filter((d) => d.isDirectory() && existsSync(join(REGISTER_DIR, d.name, "people.csv")));
    if (dirs.length) path = join(REGISTER_DIR, dirs.sort((a, b) => a.name.localeCompare(b.name))[0].name, "people.csv");
  }
  if (!path) {
    console.log(`Downloading ${REGISTER_URL} (one request)…`);
    const buf = await httpGet(REGISTER_URL, "text/csv", 20 * 1024 * 1024);
    const dir = join(REGISTER_DIR, sha256(buf));
    await mkdir(dir, { recursive: true });
    await writeFile(`${join(dir, "people.csv")}.part`, buf);
    await rename(`${join(dir, "people.csv")}.part`, join(dir, "people.csv"));
    path = join(dir, "people.csv");
  }
  const buf = await readFile(path);
  const sha = sha256(buf);
  const notice = join(path, "..", "LICENCE-NOTICE.txt");
  if (!existsSync(notice)) {
    await writeFile(notice, `Cricsheet people register (${REGISTER_URL}), made available under the Open Data Commons Attribution License 1.0 (ODC-By 1.0, https://opendatacommons.org/licenses/by/1-0/).\nSHA-256: ${sha}\nStored: ${new Date().toISOString()}\n`);
  }
  const rows = parseCsvRows(buf.toString("utf8"));
  const head = rows[0];
  const col = (k: string) => head.indexOf(k);
  const need = ["identifier", "name", "unique_name", "key_cricinfo"];
  for (const k of need) if (col(k) < 0) throw new Error(`Register is missing column ${k}`);
  const ci = ["key_cricinfo", "key_cricinfo_2", "key_cricinfo_3"].map(col).filter((i) => i >= 0);
  const byId = new Map<string, { name: string; unique: string; cricinfo: string[] }>();
  for (const r of rows.slice(1)) {
    if (!r[col("identifier")]) continue;
    byId.set(r[col("identifier")], { name: r[col("name")], unique: r[col("unique_name")], cricinfo: ci.map((i) => (r[i] ?? "").trim()).filter((x) => /^\d+$/.test(x)) });
  }
  return { byId, sha, path };
}

/* ------------------------------ 2. Wikidata ------------------------------ */

interface WdPerson { qid: string; label: string | null; dob: string[]; countrySport: string[]; citizenship: string[]; hand: string[]; positions: string[]; cricinfo: string }

async function queryWikidata(ids: string[]): Promise<{ people: Map<string, WdPerson[]>; files: string[] }> {
  await mkdir(WD_DIR, { recursive: true });
  const people = new Map<string, WdPerson[]>();
  const files: string[] = [];
  const sorted = [...new Set(ids)].sort();
  const BATCH = 120;
  for (let i = 0; i < sorted.length; i += BATCH) {
    const chunk = sorted.slice(i, i + BATCH);
    const query = `SELECT ?id ?item ?label ?prop ?val ?valLabel WHERE {
  VALUES ?id { ${chunk.map((x) => `"${x}"`).join(" ")} }
  ?item wdt:P2697 ?id .
  OPTIONAL { ?item rdfs:label ?label FILTER(LANG(?label) = "en") }
  OPTIONAL {
    VALUES ?prop { wdt:P569 wdt:P1532 wdt:P27 wdt:P741 wdt:P413 }
    ?item ?prop ?val .
    OPTIONAL { ?val rdfs:label ?valLabel FILTER(LANG(?valLabel) = "en") }
  }
}`;
    const file = join(WD_DIR, `batch-${sha256(query).slice(0, 16)}.json`);
    files.push(file);
    let body: string;
    if (!REFRESH && existsSync(file)) body = await readFile(file, "utf8");
    else {
      console.log(`Wikidata SPARQL batch ${i / BATCH + 1} (${chunk.length} ids)…`);
      const buf = await httpGet(`${WIKIDATA_SPARQL}?query=${encodeURIComponent(query)}`, "application/sparql-results+json", 20 * 1024 * 1024);
      body = buf.toString("utf8");
      JSON.parse(body); // must be JSON before caching
      await writeFile(file, body);
      await writeFile(file.replace(/\.json$/, ".rq"), query);
      await sleep(1500);
    }
    const json = JSON.parse(body) as { results: { bindings: Record<string, { value: string }>[] } };
    const byItem = new Map<string, WdPerson>();
    for (const b of json.results.bindings) {
      const qid = b.item.value.split("/").pop()!;
      let p = byItem.get(qid);
      if (!p) byItem.set(qid, (p = { qid, label: b.label?.value ?? null, dob: [], countrySport: [], citizenship: [], hand: [], positions: [], cricinfo: b.id.value }));
      const prop = b.prop?.value.split("/").pop();
      if (!prop) continue;
      const v = prop === "P569" ? b.val.value : b.valLabel?.value ?? b.val.value.split("/").pop()!;
      const list = prop === "P569" ? p.dob : prop === "P1532" ? p.countrySport : prop === "P27" ? p.citizenship : prop === "P741" ? p.hand : p.positions;
      if (!list.includes(v)) list.push(v);
    }
    for (const p of byItem.values()) people.set(p.cricinfo, [...(people.get(p.cricinfo) ?? []), p]);
  }
  return { people, files };
}

/* ------------------------------ 2b. Cricsheet internationals (nationality) ------------------------------ */

const INTL_TEAM_CODES: Record<string, string> = {
  India: "IND", Australia: "AUS", England: "ENG", "South Africa": "RSA", "New Zealand": "NZ", "West Indies": "WI", "Sri Lanka": "SL", Afghanistan: "AFG",
  Bangladesh: "BAN", Pakistan: "PAK", Zimbabwe: "ZIM", Ireland: "IRE", Netherlands: "NED", Scotland: "SCO", "United States of America": "USA", Nepal: "NEP",
  "United Arab Emirates": "UAE", Namibia: "NAM", Oman: "OMAN", Canada: "CAN",
};

/** Cricsheet id -> men's international teams played for (T20I + ODI), with the latest match date per team. */
async function loadInternationals(): Promise<{ byId: Map<string, Map<string, string>>; files: { url: string; sha: string; matches: number }[] }> {
  const { readZip } = await import("../src/cricket-history/zip");
  const byId = new Map<string, Map<string, string>>();
  const files: { url: string; sha: string; matches: number }[] = [];
  for (const url of INTL_URLS) {
    const fname = url.split("/").pop()!;
    await mkdir(INTL_DIR, { recursive: true });
    let path: string | null = null;
    if (!REFRESH) for (const d of await readdir(INTL_DIR)) if (existsSync(join(INTL_DIR, d, fname))) path = join(INTL_DIR, d, fname);
    if (!path) {
      console.log(`Downloading ${url} (one request)…`);
      const buf = await httpGet(url, "application/zip", 80 * 1024 * 1024);
      const dir = join(INTL_DIR, sha256(buf));
      await mkdir(dir, { recursive: true });
      await writeFile(`${join(dir, fname)}.part`, buf);
      await rename(`${join(dir, fname)}.part`, join(dir, fname));
      await writeFile(join(dir, "LICENCE-NOTICE.txt"), `Cricsheet international match data (${url}), Open Data Commons Attribution License 1.0 (ODC-By 1.0). Only *_info.csv files are read.\nSHA-256: ${sha256(buf)}\nStored: ${new Date().toISOString()}\n`);
      path = join(dir, fname);
      await sleep(1000);
    }
    const buf = await readFile(path);
    const zip = readZip(buf, (n) => /^[0-9]+_info\.csv$/.test(n), { maxEntries: 60000, maxEntryBytes: 1024 * 1024, maxTotalBytes: 512 * 1024 * 1024 });
    let matches = 0;
    for (const e of zip.entries) {
      const rows = parseCsvRows(e.data.toString("utf8"));
      const info = (k: string) => rows.filter((r) => r[0] === "info" && r[1] === k);
      if (info("gender")[0]?.[2] !== "male") continue;
      const date = info("date").map((r) => r[2]).sort().pop() ?? "";
      const teamOfName = new Map(info("player").map((r) => [r[3], r[2]]));
      matches++;
      for (const r of rows) {
        if (r[0] !== "info" || r[1] !== "registry" || r[2] !== "people") continue;
        const team = teamOfName.get(r[3]);
        if (!team) continue; // officials
        const m = byId.get(r[4]) ?? (byId.set(r[4], new Map()), byId.get(r[4])!);
        if ((m.get(team) ?? "") < date) m.set(team, date);
      }
    }
    files.push({ url, sha: sha256(buf), matches });
  }
  return { byId, files };
}

/* ------------------------------ 3. Cricsheet stats ------------------------------ */

interface SeasonStats { m: number; batInn: number; runs: number; balls: number; outs: number; fours: number; sixes: number; bBalls: number; bRuns: number; wkts: number; dots: number; catches: number; stumpings: number; runOuts: number }
const emptyStats = (): SeasonStats => ({ m: 0, batInn: 0, runs: 0, balls: 0, outs: 0, fours: 0, sixes: 0, bBalls: 0, bRuns: 0, wkts: 0, dots: 0, catches: 0, stumpings: 0, runOuts: 0 });

async function loadStats(prisma: PrismaClient) {
  const seasons = [...new Set([...RATING_SEASONS, ...ROLE_SEASONS])];
  const stats = new Map<string, Map<number, SeasonStats>>();
  const get = (pid: string, s: number) => {
    let m = stats.get(pid);
    if (!m) stats.set(pid, (m = new Map()));
    let x = m.get(s);
    if (!x) m.set(s, (x = emptyStats()));
    return x;
  };
  const apps = await prisma.histAppearance.groupBy({ by: ["playerId", "season"], where: { season: { in: seasons } }, _count: { _all: true } });
  for (const a of apps) get(a.playerId, a.season).m = a._count._all;
  const bat = await prisma.histBatting.groupBy({ by: ["playerId", "season"], where: { season: { in: seasons }, superOver: false }, _sum: { runs: true, balls: true, fours: true, sixes: true }, _count: { _all: true } });
  for (const b of bat) Object.assign(get(b.playerId, b.season), { batInn: b._count._all, runs: b._sum.runs ?? 0, balls: b._sum.balls ?? 0, fours: b._sum.fours ?? 0, sixes: b._sum.sixes ?? 0 });
  const outs = await prisma.histBatting.groupBy({ by: ["playerId", "season"], where: { season: { in: seasons }, superOver: false, out: true }, _count: { _all: true } });
  for (const o of outs) get(o.playerId, o.season).outs = o._count._all;
  const bowl = await prisma.histBowling.groupBy({ by: ["playerId", "season"], where: { season: { in: seasons }, superOver: false }, _sum: { balls: true, runs: true, wickets: true, dots: true } });
  for (const b of bowl) Object.assign(get(b.playerId, b.season), { bBalls: b._sum.balls ?? 0, bRuns: b._sum.runs ?? 0, wkts: b._sum.wickets ?? 0, dots: b._sum.dots ?? 0 });
  const fld = await prisma.histFielding.groupBy({ by: ["playerId", "season"], where: { season: { in: seasons } }, _sum: { catches: true, stumpings: true, runOuts: true } });
  for (const f of fld) Object.assign(get(f.playerId, f.season), { catches: f._sum.catches ?? 0, stumpings: f._sum.stumpings ?? 0, runOuts: f._sum.runOuts ?? 0 });
  return stats;
}

/** Per bowler (2023–2026, no super overs): legal balls by phase and wickets that were stumpings. */
async function loadPhaseUsage(prisma: PrismaClient) {
  const names = new Map((await prisma.histPlayer.findMany()).map((p) => [p.id, p.name]));
  const usage = new Map<string, { pp: number; mid: number; death: number; stumped: number }>();
  const u = (id: string) => usage.get(id) ?? (usage.set(id, { pp: 0, mid: 0, death: 0, stumped: 0 }), usage.get(id)!);
  const inns = await prisma.histInnings.findMany({ where: { superOver: false, match: { season: { in: RATING_SEASONS }, oversLimit: 20 } }, select: { matchId: true, number: true, balls: true } });
  const bowlers = await prisma.histBowling.findMany({ where: { season: { in: RATING_SEASONS }, superOver: false }, select: { matchId: true, inningsNo: true, playerId: true } });
  const byInn = new Map<string, string[]>();
  for (const b of bowlers) byInn.set(`${b.matchId}/${b.inningsNo}`, [...(byInn.get(`${b.matchId}/${b.inningsNo}`) ?? []), b.playerId]);
  let unmatched = 0;
  for (const inn of inns) {
    const ids = byInn.get(`${inn.matchId}/${inn.number}`) ?? [];
    const nameToId = new Map<string, string>();
    for (const id of ids) nameToId.set(names.get(id) ?? "", id);
    const bj = inn.balls as unknown as { names: string[]; b: (number | string)[][] };
    for (const ball of bj.b) {
      const [over, , , bowlerIdx, , , code] = ball as [number, number, number, number, number, number, string];
      const codes = String(code).split(",");
      if (codes.includes("w") || codes.includes("nb")) continue; // wides / no-balls are not legal balls
      const id = nameToId.get(bj.names[bowlerIdx]);
      if (!id) { unmatched++; continue; }
      const x = u(id);
      if (over < 6) x.pp++; else if (over < 15) x.mid++; else x.death++;
    }
  }
  const st = await prisma.histBatting.findMany({ where: { season: { in: RATING_SEASONS }, superOver: false, dismissal: "stumped" }, select: { matchId: true, inningsNo: true, dismissalText: true } });
  for (const s of st) {
    const m = / b (.+)$/.exec(s.dismissalText);
    if (!m) continue;
    const ids = byInn.get(`${s.matchId}/${s.inningsNo}`) ?? [];
    const id = ids.find((i) => names.get(i) === m[1]);
    if (id) u(id).stumped++;
  }
  return { usage, unmatched, names };
}

/** Team facts for IPL 2026 (league + playoffs, no super overs) used for the factual "style" line. */
async function teamFacts(prisma: PrismaClient) {
  const inns = await prisma.histInnings.findMany({ where: { superOver: false, match: { season: SEASON } }, select: { team: true, bowlingTeam: true, runs: true, wickets: true, legalBalls: true, overs: true } });
  type Acc = { runs: number; balls: number; ppR: number; ppB: number; dR: number; dB: number; cR: number; cB: number; cppR: number; cppB: number; cdR: number; cdB: number; wk: number; inn: number; sixes: number };
  const acc = new Map<string, Acc>();
  const g = (t: string) => acc.get(t) ?? (acc.set(t, { runs: 0, balls: 0, ppR: 0, ppB: 0, dR: 0, dB: 0, cR: 0, cB: 0, cppR: 0, cppB: 0, cdR: 0, cdB: 0, wk: 0, inn: 0, sixes: 0 }), acc.get(t)!);
  for (const i of inns) {
    const bat = g(i.team), bowl = g(i.bowlingTeam);
    bat.runs += i.runs; bat.balls += i.legalBalls; bowl.cR += i.runs; bowl.cB += i.legalBalls; bowl.wk += i.wickets; bowl.inn++;
    for (const o of i.overs as unknown as { over: number; runs: number }[]) {
      // Overs are complete 6-ball overs except possibly the last one of the innings; treat each as 6 balls for phase rates.
      if (o.over < 6) { bat.ppR += o.runs; bat.ppB += 6; bowl.cppR += o.runs; bowl.cppB += 6; }
      if (o.over >= 15) { bat.dR += o.runs; bat.dB += 6; bowl.cdR += o.runs; bowl.cdB += 6; }
    }
  }
  const six = await prisma.histBatting.groupBy({ by: ["team"], where: { season: SEASON, superOver: false }, _sum: { sixes: true } });
  for (const s of six) g(s.team).sixes = s._sum.sixes ?? 0;
  return acc;
}

/* ------------------------------ 4. ratings ------------------------------ */

function weighted(st: Map<number, SeasonStats> | undefined) {
  const w = emptyStats();
  let wm = 0;
  for (const [s, x] of st ?? []) {
    const k = WEIGHTS[s] ?? 0;
    if (!k) continue;
    for (const key of Object.keys(w) as (keyof SeasonStats)[]) w[key] += x[key] * k;
    wm += x.m * k;
  }
  return { ...w, m: wm };
}
function sumSeasons(st: Map<number, SeasonStats> | undefined, seasons: number[]) {
  const w = emptyStats();
  for (const [s, x] of st ?? []) if (seasons.includes(s)) for (const key of Object.keys(w) as (keyof SeasonStats)[]) w[key] += x[key];
  return w;
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) || 1; };
const zs = (xs: number[]) => { const m = mean(xs), s = sd(xs); return xs.map((x) => (x - m) / s); };
/** Percentile ranks (0..1, ties averaged). */
function pct(xs: number[]): number[] {
  const idx = xs.map((x, i) => [x, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(xs.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const p = xs.length === 1 ? 0.5 : ((i + j) / 2) / (xs.length - 1);
    for (let k = i; k <= j; k++) out[idx[k][1]] = p;
    i = j + 1;
  }
  return out;
}
/** Value at quantile p (0..1) of a target distribution (linear interpolation). */
function quantile(sorted: number[], p: number) {
  const x = p * (sorted.length - 1), lo = Math.floor(x), hi = Math.ceil(x);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (x - lo);
}
const clampR = (x: number, min = 1) => Math.max(min, Math.min(100, Math.round(x)));

/* ------------------------------ main ------------------------------ */

async function main() {
  const prisma = new PrismaClient();
  try {
    await mkdir(OUT_DIR, { recursive: true });

    // Teams + squads from Cricsheet (2026 appearances).
    const appearances = await prisma.histAppearance.groupBy({ by: ["playerId", "team"], where: { season: SEASON }, _count: { _all: true } });
    const teamNames = [...new Set(appearances.map((a) => a.team))].sort();
    if (teamNames.length < DATASET_LIMITS.minTeams || teamNames.length > DATASET_LIMITS.maxTeams) throw new Error(`Unexpected team count ${teamNames.length}`);
    const lastMatch = new Map<string, Date>();
    for (const r of await prisma.$queryRaw<{ playerId: string; team: string; last: Date }[]>`
      SELECT a."playerId", a.team, max(m."startDate") AS last FROM "HistAppearance" a JOIN "HistMatch" m ON m.id = a."matchId" WHERE a.season = ${SEASON} GROUP BY a."playerId", a.team`) lastMatch.set(`${r.playerId}|${r.team}`, r.last);
    // A player who appeared for two teams in 2026 goes to the team with more appearances (latest on a tie).
    const teamOf = new Map<string, { team: string; n: number }>();
    for (const a of appearances) {
      const cur = teamOf.get(a.playerId);
      const better = !cur || a._count._all > cur.n || (a._count._all === cur.n && (lastMatch.get(`${a.playerId}|${a.team}`)! > lastMatch.get(`${a.playerId}|${cur.team}`)!));
      if (better) teamOf.set(a.playerId, { team: a.team, n: a._count._all });
    }
    const multiTeam = [...new Set(appearances.map((a) => a.playerId))].filter((id) => appearances.filter((a) => a.playerId === id).length > 1);

    // Carry-over from 2025 only if a squad is short of the validator minimum.
    const squadIds = new Map<string, string[]>(teamNames.map((t) => [t, [...teamOf].filter(([, v]) => v.team === t).map(([id]) => id)]));
    const carry = new Set<string>();
    for (const t of teamNames) {
      if (squadIds.get(t)!.length >= DATASET_LIMITS.minSquad) continue;
      const prev = await prisma.histAppearance.groupBy({ by: ["playerId"], where: { season: SEASON - 1, team: t }, _count: { _all: true }, orderBy: { _count: { playerId: "desc" } } });
      for (const p of prev) {
        if (squadIds.get(t)!.length >= DATASET_LIMITS.minSquad) break;
        if (teamOf.has(p.playerId)) continue;
        squadIds.get(t)!.push(p.playerId); teamOf.set(p.playerId, { team: t, n: 0 }); carry.add(p.playerId);
      }
    }
    const allIds = [...teamOf.keys()];

    // Home ground = most-played 2026 venue (ties: alphabetical, documented).
    const venues = await prisma.$queryRaw<{ team: string; venue: string; city: string | null; n: number }[]>`
      SELECT team, venue, city, count(*)::int AS n FROM (
        SELECT team1 AS team, venue, city FROM "HistMatch" WHERE season = ${SEASON}
        UNION ALL SELECT team2, venue, city FROM "HistMatch" WHERE season = ${SEASON}) x
      GROUP BY team, venue, city ORDER BY team, n DESC, venue`;

    const facts = await teamFacts(prisma);
    const stats = await loadStats(prisma);
    const { usage, unmatched } = await loadPhaseUsage(prisma);
    const hp = new Map((await prisma.histPlayer.findMany({ where: { id: { in: allIds } } })).map((p) => [p.id, p.name]));

    // Register + Wikidata.
    const reg = await loadRegister();
    const cricinfoIds = allIds.flatMap((id) => reg.byId.get(id)?.cricinfo ?? []);
    const wd = await queryWikidata(cricinfoIds);
    const intl = await loadInternationals();
    const intlMismatch: string[] = [];

    /* ---------- teams ---------- */
    const teams: Team[] = [];
    const teamIdOf = new Map<string, string>();
    const metric = (fn: (a: NonNullable<ReturnType<typeof facts.get>>) => number) => teamNames.map((t) => ({ t, v: fn(facts.get(t)!) }));
    const STYLE_METRICS = [
      { label: "batting run rate", unit: "runs per over", best: "high", vals: metric((a) => (a.runs / a.balls) * 6) },
      { label: "powerplay run rate (overs 1–6)", unit: "runs per over", best: "high", vals: metric((a) => (a.ppR / a.ppB) * 6) },
      { label: "death-overs run rate (overs 16–20)", unit: "runs per over", best: "high", vals: metric((a) => (a.dR / Math.max(1, a.dB)) * 6) },
      { label: "sixes hit", unit: "sixes", best: "high", vals: metric((a) => a.sixes) },
      { label: "economy rate conceded", unit: "runs per over", best: "low", vals: metric((a) => (a.cR / a.cB) * 6) },
      { label: "powerplay economy (overs 1–6)", unit: "runs per over", best: "low", vals: metric((a) => (a.cppR / a.cppB) * 6) },
      { label: "death-overs economy (overs 16–20)", unit: "runs per over", best: "low", vals: metric((a) => (a.cdR / Math.max(1, a.cdB)) * 6) },
      { label: "wickets per innings bowled", unit: "wickets", best: "high", vals: metric((a) => a.wk / a.inn) },
    ] as const;
    const ordinal = (n: number) => (n === 1 ? "" : n === 2 ? "2nd-" : n === 3 ? "3rd-" : `${n}th-`);
    for (const t of teamNames) {
      const name = t;
      let id = slugify(name);
      if (id.length > 24) id = id.split("-").reduce((acc, w) => ((acc ? `${acc}-${w}` : w).length <= 24 ? (acc ? `${acc}-${w}` : w) : acc), "");
      teamIdOf.set(t, id);
      const v = venues.filter((x) => x.team === t);
      const top = v[0];
      let ground = top.venue, groundNote = `most-played ${SEASON} venue (${top.n} of ${v.reduce((s, x) => s + x.n, 0)} matches)`;
      if (ground.length > 60) {
        // Validator limit 60: drop the ", City" suffix, then a leading honorific if still too long (both recorded).
        const full = ground;
        ground = ground.replace(/,\s*[^,]+$/, "");
        if (ground.length > 60) ground = ground.replace(/^Bharat Ratna Shri\s+/, "");
        groundNote += `; shortened to fit the 60-character limit from Cricsheet's "${full}"`;
      }
      const city = top.city ?? "";
      // Style: the metric where this team ranks best (ties -> first metric listed).
      let bestRank = 99, style = "";
      for (const m of STYLE_METRICS) {
        const sorted = [...m.vals].sort((a, b) => (m.best === "high" ? b.v - a.v : a.v - b.v));
        const rank = sorted.findIndex((x) => x.t === t) + 1;
        const val = m.vals.find((x) => x.t === t)!.v;
        if (rank < bestRank) {
          bestRank = rank;
          const adj = m.best === "high" ? "highest" : "lowest";
          const valStr = m.unit === "runs per over" ? val.toFixed(2) : m.unit === "wickets" ? val.toFixed(1) : String(val);
          style = `${ordinal(rank)}${adj} ${m.label} in IPL ${SEASON} (${valStr} ${m.unit})`.replace(/^./, (c) => c.toUpperCase());
        }
      }
      const colors = TEAM_COLOURS[t] ?? { primary: "#444444", secondary: "#888888", accent: "#FFFFFF" };
      const short = TEAM_SHORT[t] ?? name.split(/\s+/).map((w) => w[0]).join("").toUpperCase().slice(0, 4);
      teams.push({ id, name, short, city, colors, motto: "", ground, style });
      note("team", id, name, "name", name, "cricsheet-ipl", `team name as recorded by Cricsheet for IPL ${SEASON}`);
      note("team", id, name, "id", id, "computed:cricsheet-ipl", id === slugify(name) ? "slug of name" : "slug of name, cut at a word boundary to the 24-character id limit");
      note("team", id, name, "short", short, TEAM_SHORT[t] ? "playnexus-entry" : "computed:cricsheet-ipl", "common abbreviation typed in by PlayNexus – please review", true);
      note("team", id, name, "city", city, "cricsheet-ipl", `city of the most-played ${SEASON} venue`);
      note("team", id, name, "ground", ground, "cricsheet-ipl", groundNote, ground !== top.venue);
      for (const k of ["primary", "secondary", "accent"] as const) note("team", id, name, `colors.${k}`, colors[k], "playnexus-entry", "approximation of widely known kit colours typed in by PlayNexus; not an official brand asset", true);
      note("team", id, name, "motto", "", "playnexus-entry", "left empty on purpose (no invented slogans)");
      note("team", id, name, "style", style, "computed:cricsheet-ipl", `team's best-ranked of ${STYLE_METRICS.length} computed ${SEASON} team metrics`);
    }

    /* ---------- players: facts ---------- */
    interface Draft { cs: string; teamName: string; name: string; nameSrc: Source; nameNote: string; wd: WdPerson | null; wdNote: string; role: Role; roleNote: string; bat: Hand; bowl: BowlType; arm: Hand; nation: string; age: number; stumpingsWin: number }
    const drafts: Draft[] = [];
    const wdAmbiguous: string[] = [];
    for (const cs of allIds) {
      const r = reg.byId.get(cs);
      const csName = hp.get(cs) ?? r?.name ?? cs;
      let person: WdPerson | null = null, wdNote = "";
      const cands = (r?.cricinfo ?? []).flatMap((c) => wd.people.get(c) ?? []);
      const uniq = [...new Map(cands.map((c) => [c.qid, c])).values()];
      if (uniq.length === 1) { person = uniq[0]; wdNote = `${person.qid} via ESPNcricinfo id ${person.cricinfo}`; } else if (uniq.length > 1) { wdAmbiguous.push(cs); wdNote = `ambiguous: ${uniq.map((u) => u.qid).join(", ")}`; } else wdNote = r?.cricinfo.length ? `no Wikidata item with ESPNcricinfo id ${r.cricinfo.join("/")}` : "no ESPNcricinfo id in the register";
      const label = person?.label && !/[()]/.test(person.label) && person.label.length >= 3 && person.label.length <= 40 ? person.label : null;
      drafts.push({
        cs, teamName: teamOf.get(cs)!.team, name: label ?? csName, nameSrc: label ? "wikidata" : "cricsheet-ipl", nameNote: label ? `Wikidata English label (${person!.qid}); Cricsheet: "${csName}"` : `Cricsheet name (${wdNote})`,
        wd: person, wdNote, role: "BAT", roleNote: "", bat: "R", bowl: "none", arm: "R", nation: "", age: 0, stumpingsWin: 0,
      });
    }

    // Roles from usage 2024–2026 (documented thresholds).
    for (const d of drafts) {
      const s = sumSeasons(stats.get(d.cs), ROLE_SEASONS);
      const all = sumSeasons(stats.get(d.cs), RATING_SEASONS);
      const m = Math.max(1, s.m);
      const bowlPm = s.bBalls / m, batPm = s.balls / m;
      const wkPos = (d.wd?.positions ?? []).some((p) => /wicket-?keeper/i.test(p));
      d.stumpingsWin = all.stumpings;
      if ((all.stumpings > 0 || wkPos) && bowlPm < 3) {
        d.role = "WK";
        d.roleNote = all.stumpings > 0 ? `${all.stumpings} stumping(s) in IPL 2023–2026` : `Wikidata position "wicket-keeper" (${d.wd!.qid})`;
      } else if ((bowlPm >= 9 && batPm >= 6) || (bowlPm >= 5 && batPm >= 10)) { d.role = "AR"; d.roleNote = `${bowlPm.toFixed(1)} balls bowled and ${batPm.toFixed(1)} balls faced per match, IPL 2024–26 (${s.m} matches)`; } else if (bowlPm >= 9) { d.role = "BOWL"; d.roleNote = `${bowlPm.toFixed(1)} balls bowled and ${batPm.toFixed(1)} balls faced per match, IPL 2024–26 (${s.m} matches)`; } else { d.role = "BAT"; d.roleNote = `${bowlPm.toFixed(1)} balls bowled and ${batPm.toFixed(1)} balls faced per match, IPL 2024–26 (${s.m} matches)`; }
    }

    // Hand / bowling type / arm / nation / age.
    const ages: number[] = [];
    for (const d of drafts) {
      const p = d.wd;
      if (p && p.dob.length) {
        const dob = new Date(p.dob.sort()[0]);
        let age = AS_OF.getUTCFullYear() - dob.getUTCFullYear();
        if (AS_OF.getUTCMonth() < dob.getUTCMonth() || (AS_OF.getUTCMonth() === dob.getUTCMonth() && AS_OF.getUTCDate() < dob.getUTCDate())) age--;
        d.age = age; ages.push(age);
      }
    }
    const medianAge = [...ages].sort((a, b) => a - b)[Math.floor(ages.length / 2)] ?? 27;

    const players: (Player & { cs: string })[] = [];
    for (const d of drafts) {
      const p = d.wd;
      const teamId = teamIdOf.get(d.teamName)!;
      const id = `${slugify(d.name).slice(0, 38).replace(/-$/, "")}-${d.cs}`;
      const N = (field: string, value: unknown, source: Source, n = "", unv = false) => note("player", id, d.name, field, value, source, n, unv);
      N("name", d.name, d.nameSrc, d.nameNote);
      N("teamId", teamId, "cricsheet-ipl", carry.has(d.cs) ? `${SEASON - 1} squad carry-over (no ${SEASON} appearance)` : `${teamOf.get(d.cs)!.n} appearance(s) for ${d.teamName} in IPL ${SEASON}${multiTeam.includes(d.cs) ? " (also played for another team in 2026; assigned to the team with more appearances)" : ""}`);
      N("role", d.role, "computed:cricsheet-ipl", d.roleNote);

      // Batting hand.
      const hands = (p?.hand ?? []).map((h) => HANDS_WD[h]).filter(Boolean);
      if (hands.length === 1 || (hands.length > 1 && hands.every((h) => h === hands[0]))) { d.bat = hands[0]; N("bat", d.bat, "wikidata", `P741 playing hand (${p!.qid})`); } else { d.bat = "R"; N("bat", "R", "fallback", hands.length ? `conflicting Wikidata P741 values (${p!.hand.join(", ")})` : "no open source for batting hand – default R", true); }

      // Bowling type / arm.
      const wdBowl = [...new Set((p?.positions ?? []).map((x) => POSITION_BOWL[x.toLowerCase()]).filter(Boolean))];
      const all = sumSeasons(stats.get(d.cs), RATING_SEASONS);
      const use = usage.get(d.cs);
      const bowls = d.role !== "WK" && (d.role === "BOWL" || d.role === "AR" || all.bBalls >= 12);
      if (!bowls) { d.bowl = "none"; N("bowl", "none", "computed:cricsheet-ipl", `${all.bBalls} ball(s) bowled in IPL 2023–26 (part-time threshold 12)`); } else if (wdBowl.length === 1) { d.bowl = wdBowl[0]; N("bowl", d.bowl, "wikidata", `P413 position (${p!.positions.join(", ")}; ${p!.qid})`); } else {
        const tot = use ? use.pp + use.mid + use.death : 0;
        const mid = tot ? use!.mid / tot : 0, death = tot ? use!.death / tot : 0, pp = tot ? use!.pp / tot : 0;
        const desc = tot ? `phase shares PP ${(pp * 100).toFixed(0)}% / middle ${(mid * 100).toFixed(0)}% / death ${(death * 100).toFixed(0)}% over ${tot} legal balls${use!.stumped ? `, ${use!.stumped} stumping wicket(s)` : ""}` : "no ball-level usage";
        if (tot >= 60 && pp <= 0.3 && mid >= 0.6) { d.bowl = "off"; N("bowl", "off", "inferred:cricsheet-ipl", `spin inferred from usage (${desc}); finger/wrist and off/leg not knowable from open data – generic "off" used`, true); } else if (tot >= 60 && mid < 0.6 && (pp >= 0.35 || death >= 0.25)) { d.bowl = "medium"; N("bowl", "medium", "inferred:cricsheet-ipl", `pace inferred from usage (${desc}); fast vs medium not knowable from open data – "medium" used`, true); } else { d.bowl = "medium"; N("bowl", "medium", "fallback", `bowling type unknown (${desc}) – default "medium"`, true); }
      }
      d.arm = d.bowl === "orthodox" || d.bowl === "wrist" ? "L" : "R";
      if (d.bowl === "none") N("arm", d.arm, "fallback", "does not bowl – arm unused by the engine");
      else if (d.bowl === "orthodox" || d.bowl === "wrist") N("arm", "L", "wikidata", `implied by ${d.bowl} (left-arm) bowling type`);
      else N("arm", "R", "fallback", "no open source for bowling arm – default R", true);

      // Nation: Wikidata first; Cricsheet internationals (latest men's T20I/ODI team) as cross-check and fallback.
      const fromList = (xs: string[]) => [...new Set(xs.map((x) => NATION_CODES[x]).filter(Boolean))];
      const cs1 = fromList(p?.countrySport ?? []), cz = fromList(p?.citizenship ?? []);
      const it = [...(intl.byId.get(d.cs) ?? new Map<string, string>())].sort((a, b) => b[1].localeCompare(a[1]));
      const itCode = it.length ? INTL_TEAM_CODES[it[0][0]] ?? null : null;
      const itDesc = it.map(([t, dt]) => `${t} (last ${dt})`).join(", ");
      let wdNation: string | null = null, wdDesc = "";
      if (cs1.length === 1) { wdNation = cs1[0]; wdDesc = `P1532 country for sport: ${p!.countrySport.join(", ")} (${p!.qid})`; } else if (cs1.length === 0 && cz.length === 1) { wdNation = cz[0]; wdDesc = `P27 citizenship: ${p!.citizenship.join(", ")} (${p!.qid}); no P1532`; } else if (cs1.length > 1 || cz.length > 1) { wdDesc = `several Wikidata countries (${[...(p?.countrySport ?? []), ...(p?.citizenship ?? [])].join(", ")})`; }
      const fromP27 = wdNation !== null && cs1.length === 0;
      if (wdNation && fromP27 && itCode && itCode !== wdNation) {
        // P27 is citizenship, not sporting nationality: the team actually played for wins (flagged for review).
        d.nation = itCode;
        intlMismatch.push(`${d.name}: Wikidata P27 ${wdNation}, Cricsheet internationals ${itDesc} – used ${itCode}`);
        N("nation", d.nation, "cricsheet-intl", `latest men's international team ${itDesc}; Wikidata has only citizenship (${wdDesc}) which disagrees – please review`, true);
      } else if (wdNation) {
        d.nation = wdNation;
        const clash = itCode && itCode !== wdNation;
        if (clash) intlMismatch.push(`${d.name}: Wikidata ${wdNation}, Cricsheet internationals ${itDesc}`);
        N("nation", d.nation, "wikidata", `${wdDesc}${itCode ? `; Cricsheet internationals: ${itDesc}${clash ? " – DISAGREES, please review" : " (agrees)"}` : ""}`, !!clash);
      } else if (itCode) {
        d.nation = itCode;
        N("nation", d.nation, "cricsheet-intl", `latest men's international team in Cricsheet T20I/ODI data: ${itDesc}${wdDesc ? `; ${wdDesc}` : `; Wikidata: ${p ? `${p.qid} has no nationality` : d.wdNote}`}`);
      } else if (it.length) {
        d.nation = it[0][0].replace(/[^A-Za-z]/g, "").slice(0, 3).toUpperCase();
        N("nation", d.nation, "cricsheet-intl", `international team ${itDesc} has no engine code – derived code, please review`, true);
      } else if (cs1.length > 1 || cz.length > 1) {
        const pick = cs1.length > 1 ? cs1 : cz;
        d.nation = pick.includes("IND") ? "IND" : pick[0];
        N("nation", d.nation, "wikidata", `${wdDesc} – picked ${d.nation}; please review`, true);
      } else { d.nation = "IND"; N("nation", "IND", "fallback", `no nationality in Wikidata (${p ? `${p.qid} has none` : d.wdNote}) and no men's T20I/ODI appearance in Cricsheet – default IND (uncapped IPL players are overwhelmingly Indian domestic players)`, true); }

      // Age.
      if (d.age) N("age", d.age, "wikidata", `P569 date of birth ${p!.dob.sort()[0].slice(0, 10)}, age on ${AS_OF.toISOString().slice(0, 10)} (${p!.qid})`);
      else { d.age = medianAge; N("age", d.age, "fallback", `no Wikidata date of birth (${d.wdNote}) – league median age used`, true); }
      if (d.age < DATASET_LIMITS.ageMin || d.age > DATASET_LIMITS.ageMax) { N("age", d.age, "fallback", "outside validator range – clamped", true); d.age = Math.max(DATASET_LIMITS.ageMin, Math.min(DATASET_LIMITS.ageMax, d.age)); }

      N("overseas", d.nation !== "IND", "computed:cricsheet-ipl", "nation !== IND");
      players.push({ cs: d.cs, id, teamId, name: d.name, short: "", role: d.role, bat: d.bat, bowl: d.bowl, arm: d.arm, overseas: d.nation !== "IND", nation: d.nation, age: d.age, r: { tech: 0, power: 0, skill: 0, control: 0, field: 0 } });
    }

    // Short names: surname, unique league-wide (collisions get initials, then first names).
    const surname = (n: string) => n.trim().split(/\s+/).pop()!;
    const firstParts = (n: string) => n.trim().split(/\s+/).slice(0, -1);
    const shortOf = new Map(players.map((p) => [p.id, surname(p.name)]));
    for (let level = 1; level <= 3; level++) {
      const groups = new Map<string, string[]>();
      for (const p of players) { const k = shortOf.get(p.id)!.toLowerCase(); groups.set(k, [...(groups.get(k) ?? []), p.id]); }
      for (const ids of groups.values()) {
        if (ids.length < 2) continue;
        for (const pid of ids) {
          const p = players.find((x) => x.id === pid)!;
          const f = firstParts(p.name);
          const pre = level === 1 ? f.map((x) => x[0]).join("") : level === 2 ? f.join(" ") : `${f.join(" ")} (${p.teamId.split("-").map((x) => x[0]).join("").toUpperCase()})`;
          shortOf.set(pid, `${pre ? `${pre} ` : ""}${surname(p.name)}`.slice(0, 24));
        }
      }
    }
    for (const p of players) { p.short = shortOf.get(p.id)!; note("player", p.id, p.name, "short", p.short, "computed:cricsheet-ipl", p.short === surname(p.name) ? "surname" : "surname disambiguated (shared league-wide)"); }

    /* ---------- ratings ---------- */
    const W = players.map((p) => weighted(stats.get(p.cs)));
    const roleOf = players.map((p) => p.role);
    const prior = (f: (w: SeasonStats) => [number, number]) => {
      const out = new Map<Role, number>();
      for (const r of ["BAT", "BOWL", "AR", "WK"] as Role[]) {
        let num = 0, den = 0;
        W.forEach((w, i) => { if (roleOf[i] === r) { const [a, b] = f(w); num += a; den += b; } });
        out.set(r, den ? num / den : 0);
      }
      return out;
    };
    const pAvg = prior((w) => [w.runs, w.outs]), pBpd = prior((w) => [w.balls, w.outs]), pRpb = prior((w) => [w.runs, w.balls]), pBnd = prior((w) => [w.fours + w.sixes, w.balls]);
    const pWpb = prior((w) => [w.wkts, w.bBalls]), pEco = prior((w) => [w.bRuns, w.bBalls]), pDot = prior((w) => [w.dots, w.bBalls]);
    const K_OUT = 4, K_BALL = 120, K_BOWL = 300, K_M = 8;
    const raw = players.map((p, i) => {
      const w = W[i], r = p.role;
      const fieldEvents = w.catches + w.runOuts + (r === "WK" ? w.stumpings : 0);
      return {
        avg: (w.runs + K_OUT * pAvg.get(r)!) / (w.outs + K_OUT),
        bpd: (w.balls + K_OUT * pBpd.get(r)!) / (w.outs + K_OUT),
        sr: (100 * (w.runs + K_BALL * pRpb.get(r)!)) / (w.balls + K_BALL),
        bnd: (w.fours + w.sixes + K_BALL * pBnd.get(r)!) / (w.balls + K_BALL),
        wpb: (w.wkts + K_BOWL * pWpb.get(r)!) / (w.bBalls + K_BOWL),
        eco: (6 * (w.bRuns + K_BOWL * pEco.get(r)!)) / (w.bBalls + K_BOWL),
        dot: (w.dots + K_BOWL * pDot.get(r)!) / (w.bBalls + K_BOWL),
        fpm: fieldEvents / Math.max(0.01, w.m),
        wm: w.m,
        fieldEvents,
      };
    });
    // Field: per-match rate shrunk toward the keeper / non-keeper mean.
    const fMean = (wk: boolean) => { const xs = raw.filter((_, i) => (roleOf[i] === "WK") === wk); return xs.reduce((s, x) => s + x.fieldEvents, 0) / Math.max(0.01, xs.reduce((s, x) => s + x.wm, 0)); };
    const fm = { wk: fMean(true), other: fMean(false) };
    const fieldRate = raw.map((x, i) => (x.fieldEvents + K_M * (roleOf[i] === "WK" ? fm.wk : fm.other)) / (x.wm + K_M));

    const za = zs(raw.map((x) => x.avg)), zb = zs(raw.map((x) => x.bpd));
    const zsr = zs(raw.map((x) => x.sr)), zbn = zs(raw.map((x) => x.bnd));
    const techScore = za.map((z, i) => 0.5 * z + 0.5 * zb[i]);
    const powerScore = zsr.map((z, i) => 0.6 * z + 0.4 * zbn[i]);
    const bowlIdx = players.map((p, i) => (p.bowl !== "none" ? i : -1)).filter((i) => i >= 0);
    const zw = zs(bowlIdx.map((i) => Math.log(raw[i].wpb))), ze = zs(bowlIdx.map((i) => -raw[i].eco)), zd = zs(bowlIdx.map((i) => raw[i].dot));
    const skillScore = zw;
    const controlScore = ze.map((z, k) => 0.6 * z + 0.4 * zd[k]);

    // Target scale = the built-in dataset's distributions (keeps match simulation calibrated).
    const def = DEFAULT_ROSTER.players;
    const sortedVals = (xs: number[]) => [...xs].sort((a, b) => a - b);
    const T = {
      tech: sortedVals(def.map((p) => p.r.tech)), power: sortedVals(def.map((p) => p.r.power)),
      skill: sortedVals(def.filter((p) => p.bowl !== "none").map((p) => p.r.skill)), control: sortedVals(def.filter((p) => p.bowl !== "none").map((p) => p.r.control)),
      fieldWK: sortedVals(def.filter((p) => p.role === "WK").map((p) => p.r.field)), field: sortedVals(def.filter((p) => p.role !== "WK").map((p) => p.r.field)),
    };
    const pTech = pct(techScore), pPow = pct(powerScore), pSk = pct(skillScore), pCo = pct(controlScore);
    const wkI = players.map((p, i) => (p.role === "WK" ? i : -1)).filter((i) => i >= 0), nkI = players.map((p, i) => (p.role !== "WK" ? i : -1)).filter((i) => i >= 0);
    const pFw = pct(wkI.map((i) => fieldRate[i])), pFn = pct(nkI.map((i) => fieldRate[i]));
    players.forEach((p, i) => {
      p.r.tech = clampR(quantile(T.tech, pTech[i]) + BAT_SHIFT);
      p.r.power = clampR(quantile(T.power, pPow[i]) + BAT_SHIFT);
      p.r.skill = 0; p.r.control = 0;
    });
    bowlIdx.forEach((i, k) => { players[i].r.skill = clampR(quantile(T.skill, pSk[k]) - BOWL_SHIFT); players[i].r.control = clampR(quantile(T.control, pCo[k]) - BOWL_SHIFT); });
    wkI.forEach((i, k) => { players[i].r.field = clampR(quantile(T.fieldWK, pFw[k])); });
    nkI.forEach((i, k) => { players[i].r.field = clampR(quantile(T.field, pFn[k])); });
    players.forEach((p, i) => {
      const x = raw[i];
      const basis = `IPL 2023–26 weighted (w.matches ${x.wm.toFixed(1)}): avg ${x.avg.toFixed(1)}, balls/dismissal ${x.bpd.toFixed(1)}, SR ${x.sr.toFixed(1)}, boundary% ${(x.bnd * 100).toFixed(1)}`;
      note("player", p.id, p.name, "r.tech", p.r.tech, "computed:cricsheet-ipl", basis);
      note("player", p.id, p.name, "r.power", p.r.power, "computed:cricsheet-ipl", basis);
      const bb = p.bowl === "none" ? "does not bowl" : `wkts/ball ${x.wpb.toFixed(4)} (SR ${(1 / x.wpb).toFixed(1)}), econ ${x.eco.toFixed(2)}, dot% ${(x.dot * 100).toFixed(1)}`;
      note("player", p.id, p.name, "r.skill", p.r.skill, "computed:cricsheet-ipl", bb);
      note("player", p.id, p.name, "r.control", p.r.control, "computed:cricsheet-ipl", bb);
      note("player", p.id, p.name, "r.field", p.r.field, "computed:cricsheet-ipl", `${p.role === "WK" ? "catches+stumpings+run-outs" : "catches+run-outs"} per match (shrunk) ${fieldRate[i].toFixed(3)}`);
    });

    /* ---------- dataset ---------- */
    const dataset: LeagueDataset = {
      league: { name: "Indian Premier League 2026", shortName: "IPL", tagline: "DRAFT – IPL 2026 squads built from Cricsheet (ODC-By 1.0) and Wikidata (CC0). Not for publication without legal clearance." },
      awards: { runLeader: { name: "Orange Cap", colour: "#FF8A1F" }, wicketLeader: { name: "Purple Cap", colour: "#8B5CF6" }, mvp: { name: "Most Valuable Player" }, emerging: { name: "Emerging Player" } },
      teams,
      players: players.map(({ cs: _cs, ...p }) => p),
    };
    note("league", "league", "league", "name", dataset.league.name, "playnexus-entry", "as specified by the product owner");
    const v = validateDataset(dataset);

    /* ---------- outputs ---------- */
    const unverified = prov.filter((x) => x.unverified);
    const playerFields = prov.filter((x) => x.entity === "player");
    const bySource = (rows: Prov[]) => Object.fromEntries([...new Set(rows.map((r) => r.source))].sort().map((s) => [s, `${((100 * rows.filter((r) => r.source === s).length) / rows.length).toFixed(1)}%`]));
    const coreFields = ["name", "bat", "bowl", "arm", "nation", "age", "role"];
    const perField = Object.fromEntries(coreFields.map((f) => { const rows = playerFields.filter((r) => r.field === f); return [f, bySource(rows)]; }));
    await writeFile(join(OUT_DIR, "ipl-2026-draft.json"), `${JSON.stringify(dataset, null, 2)}\n`);
    const header = "entity,id,name,field,value,source,unverified,note";
    await writeFile(join(OUT_DIR, "provenance.csv"), [header, ...prov.map((r) => [r.entity, r.id, r.name, r.field, r.value, r.source, r.unverified ? "yes" : "", r.note].map((c) => csvCell(String(c))).join(","))].join("\n") + "\n");

    const dist = (k: keyof Ratings, filter: (p: Player) => boolean = () => true) => {
      const xs = sortedVals(dataset.players.filter(filter).map((p) => p.r[k]));
      return xs.length ? { n: xs.length, min: xs[0], p25: xs[Math.floor(xs.length * 0.25)], median: xs[Math.floor(xs.length / 2)], p75: xs[Math.floor(xs.length * 0.75)], max: xs[xs.length - 1] } : null;
    };
    const ratingDist = { tech: dist("tech"), power: dist("power"), skill: dist("skill", (p) => p.bowl !== "none"), control: dist("control", (p) => p.bowl !== "none"), field: dist("field") };
    const teamSummary = teams.map((t) => { const sq = dataset.players.filter((p) => p.teamId === t.id); return { team: t.name, short: t.short, squad: sq.length, overseas: sq.filter((p) => p.overseas).length, wk: sq.filter((p) => p.role === "WK").length, bowlOptions: sq.filter((p) => (p.role === "BOWL" || p.role === "AR") && p.bowl !== "none").length, ground: t.ground, city: t.city, style: t.style }; });
    const bat = (p: Player) => p.r.tech + p.r.power, bowl = (p: Player) => p.r.skill + p.r.control;
    const topBat = [...dataset.players].sort((a, b) => bat(b) - bat(a)).slice(0, 10).map((p) => `${p.name} (${p.teamId}) tech ${p.r.tech} power ${p.r.power}`);
    const topBowl = [...dataset.players].sort((a, b) => bowl(b) - bowl(a)).slice(0, 10).map((p) => `${p.name} (${p.teamId}) skill ${p.r.skill} control ${p.r.control} [${p.bowl}]`);

    // Calibration: AI vs AI 20-over matches with this roster (engine imported read-only).
    let calibration: Record<string, unknown> | null = null;
    if (v.ok && CALIBRATE > 0) {
      const scores: number[] = [], def0: number[] = [];
      const ids = teams.map((t) => t.id), dIds = DEFAULT_ROSTER.teams.map((t) => t.id);
      for (let i = 0; i < CALIBRATE; i++) {
        const home = ids[i % ids.length], away = ids[(i + 1 + (Math.floor(i / ids.length) % (ids.length - 1))) % ids.length];
        if (home === away) continue;
        const st = simulateMatch({ roster: v.data, matchId: `ipl-cal-${i}`, seed: `ipl-cal-${i}`, overs: 20, difficulty: "NORMAL", home, away });
        for (const inn of buildScorecard(st).innings.filter((x) => !x.superOver).slice(0, 2)) scores.push(inn.runs);
        const dh = dIds[i % dIds.length], da = dIds[(i + 1 + (Math.floor(i / dIds.length) % (dIds.length - 1))) % dIds.length];
        if (dh !== da) {
          const sd2 = simulateMatch({ roster: DEFAULT_ROSTER, matchId: `def-cal-${i}`, seed: `def-cal-${i}`, overs: 20, difficulty: "NORMAL", home: dh, away: da });
          def0.push(buildScorecard(sd2).innings[0].runs);
        }
      }
      const s = sortedVals(scores), d0 = sortedVals(def0);
      const firstInn = sortedVals(scores.filter((_, i) => i % 2 === 0));
      calibration = { matches: CALIBRATE, batShift: BAT_SHIFT, bowlShift: BOWL_SHIFT, innings: s.length, median: s[Math.floor(s.length / 2)], firstInningsMedian: firstInn[Math.floor(firstInn.length / 2)], p10: s[Math.floor(s.length * 0.1)], p90: s[Math.floor(s.length * 0.9)], mean: round1(mean(s)), builtInFirstInningsMedian: d0[Math.floor(d0.length / 2)] };
    }

    const report = {
      builtAt: new Date().toISOString(),
      draftName: DRAFT_NAME,
      sources: { register: { path: reg.path.replace(API_ROOT + "/", ""), sha256: reg.sha }, wikidataFiles: wd.files.map((f) => f.replace(API_ROOT + "/", "")) },
      validation: { ok: v.ok, errors: v.errors, warnings: v.warnings },
      teams: teamSummary,
      players: dataset.players.length,
      carryOver: [...carry],
      multiTeam2026: multiTeam,
      internationals: { files: intl.files, wikidataDisagreements: intlMismatch },
      wikidata: { matched: drafts.filter((d) => d.wd).length, ambiguous: wdAmbiguous, unmatched: drafts.filter((d) => !d.wd).map((d) => `${d.name} (${d.cs}): ${d.wdNote}`) },
      phaseUsageUnmatchedBalls: unmatched,
      sourceShare: { allPlayerFields: bySource(playerFields), byField: perField },
      unverifiedCount: unverified.length,
      unverifiedByField: Object.fromEntries([...new Set(unverified.map((u) => u.field))].map((f) => [f, unverified.filter((u) => u.field === f).length])),
      ratingDistribution: ratingDist,
      topBatters: topBat,
      topBowlers: topBowl,
      priors: { avg: Object.fromEntries(pAvg), sr: Object.fromEntries([...pRpb].map(([k, x]) => [k, round1(x * 100)])), wpb: Object.fromEntries(pWpb), eco: Object.fromEntries([...pEco].map(([k, x]) => [k, round1(x * 6)])) },
      calibration,
    };
    await writeFile(join(OUT_DIR, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
    await writeFile(join(OUT_DIR, "unverified.csv"), [header, ...unverified.map((r) => [r.entity, r.id, r.name, r.field, r.value, r.source, "yes", r.note].map((c) => csvCell(String(c))).join(","))].join("\n") + "\n");

    console.log(JSON.stringify({ ...report, wikidata: { ...report.wikidata, unmatched: report.wikidata.unmatched.length } }, null, 2));
    if (!v.ok) {
      console.error(`Dataset is INVALID (${v.errors.length} errors) – not saved.`);
      process.exitCode = 1;
      return;
    }

    /* ---------- save DRAFT (never publish) ---------- */
    if (NO_SAVE) { console.log("--no-save: DB draft not touched."); return; }
    await saveDraft(prisma, v.data, notesText(report.sources.register.sha256));
  } finally {
    await prisma.$disconnect();
  }
}

function notesText(registerSha: string) {
  return [
    "Draft – publish only after legal clearance for team/player names (trademarks, personality rights).",
    "Sources: Cricsheet IPL ball-by-ball (cricsheet.org, ODC-By 1.0) for teams, squads (2026 appearances), grounds and all ratings;",
    `Cricsheet people register (ODC-By 1.0, sha256 ${registerSha.slice(0, 12)}) for ESPNcricinfo ids;`,
    "Wikidata (CC0) matched exactly on ESPNcricinfo id (P2697) for names, dates of birth, nationality, playing hand / position.",
    "Team colours and short codes are PlayNexus approximations, not official brand assets. No logos or photos.",
    "Many batting hands / bowling types / arms are fallbacks – see apps/api/data/ipl-dataset/unverified.csv. Built by apps/api/scripts/build-ipl-dataset.ts.",
  ].join(" ");
}

async function saveDraft(prisma: PrismaClient, data: LeagueDataset, notes: string) {
  // The service writes the audit-log entries; imported read-only.
  const { LeagueDatasetService } = await import("../src/league/league-dataset.service");
  const { AuditService } = await import("../src/common/audit.service");
  type Svc = InstanceType<typeof LeagueDatasetService>;
  const svc: Svc = new LeagueDatasetService(prisma as never, new AuditService(prisma as never));
  const email = (process.env.SEED_ADMIN_EMAIL ?? "").toLowerCase();
  const admin = email ? await prisma.user.findUnique({ where: { email } }) : null;
  if (!admin || (admin.role !== "ADMIN" && admin.role !== "SUPER_ADMIN")) throw new Error("Seeded admin user (SEED_ADMIN_EMAIL) not found or not an admin");
  const actor = { id: admin.id, username: admin.username, role: admin.role, sessionId: "cli:build-ipl-dataset" };
  // Every dataset row that is not our own draft must stay byte-for-byte untouched (checked after saving).
  const snapshot = async () => (await prisma.leagueDataset.findMany({ select: { id: true, name: true, status: true, version: true, updatedAt: true, publishedAt: true }, orderBy: { id: "asc" } }));
  const before = await snapshot();

  const existing = await prisma.leagueDataset.findMany({ where: { name: DRAFT_NAME }, orderBy: { version: "asc" } });
  // Only a DRAFT with exactly our name, created by the admin, that was saved by this script (notes marker) is reused.
  const draft = existing.find((r) => r.status === "DRAFT" && r.createdById === admin.id && !PROTECTED_IDS.has(r.id) && (r.notes ?? "").startsWith(NOTES_MARKER));
  if (existing.some((r) => r !== draft)) console.warn(`Note: other datasets named "${DRAFT_NAME}" exist (${existing.filter((r) => r !== draft).map((r) => `v${r.version} ${r.status}`).join(", ")}); left untouched.`);
  let id: string;
  if (draft) id = draft.id;
  else {
    // New draft via the service's JSON import (creates a DRAFT only; audit "league_dataset.import").
    const created = await svc.import(actor as never, { format: "json", name: DRAFT_NAME, json: JSON.stringify(data) }, "127.0.0.1");
    id = created.id;
  }
  if (PROTECTED_IDS.has(id)) throw new Error("Refusing to touch a protected dataset");
  const saved = await svc.updateDraft(actor as never, id, { name: DRAFT_NAME, notes, data }, "127.0.0.1");
  const after = await snapshot();
  const others = (rows: typeof before) => JSON.stringify(rows.filter((r) => r.id !== id));
  if (others(before) !== others(after)) throw new Error("Another dataset row changed unexpectedly!");
  if (saved.status !== "DRAFT") throw new Error("Saved dataset is not a draft!");
  console.log(JSON.stringify({ draft: { id: saved.id, version: saved.version, status: saved.status, name: saved.name, created: !draft, validation: { ok: saved.validation.ok, errors: saved.validation.errors.length, warnings: saved.validation.warnings.length } }, otherRowsUnchanged: after.filter((r) => r.id !== id).map((r) => `${r.id} v${r.version} ${r.status}`) }, null, 2));
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
