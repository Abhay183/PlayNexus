/**
 * Builds the "Indian Premier League 2026" league dataset as a DRAFT from licensed / open data only.
 *
 *   pnpm --filter api dataset:ipl              # uses cached downloads when present
 *   pnpm --filter api dataset:ipl --refresh    # re-download / re-query every source
 *   pnpm --filter api dataset:ipl --no-save    # build + validate + write files, but don't touch the DB
 *
 * Sources (see scripts/build-ipl-dataset.md for licences, field mapping, priorities and the rating formulas):
 *   1. Cricsheet IPL ball-by-ball (already imported into the Hist* tables)                  – ODC-By 1.0
 *   2. Cricsheet people register (Cricsheet id <-> ESPNcricinfo id)                         – ODC-By 1.0
 *   3. Cricsheet men's T20 archives (T20I, Syed Mushtaq Ali, BBL, PSL, SA20, CPL, ILT20, T20 Blast) and ODIs
 *      – nationality cross-check and ratings for squad players without IPL 2023–26 data – ODC-By 1.0
 *   4. Wikidata (CC0) – labels, DOB, nationality, playing hand, position; team short names / home venues
 *   5. English Wikipedia (CC BY-SA 4.0) via the MediaWiki Action API – the "2026 <team> season" squad tables
 *      (full squads), player infoboxes (batting / bowling style, birth date, country, role), team colours
 *      (franchise infobox colour boxes / navbox styles) and team short codes (2026 season points table).
 *      Every Wikipedia-derived value is recorded with article URL + revision id in provenance.csv.
 *
 * It NEVER publishes. It creates (or, on re-runs, updates) one DRAFT named DRAFT_NAME through
 * LeagueDatasetService, which writes the audit-log entries as the seeded admin user. Every other dataset row
 * (including the published one and the earlier IPL draft) is checked to be unchanged.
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
import {
  birthDate, colourBoxes, colourDistance, COUNTRY_NAMES, handFromText, infobox, initialsMatch, nameKey, namedColours, nationFromCell, navboxColours,
  parseBowlingStyle, parseSquadTable, plainText, roleFromText, sportsTableShortCodes, type SquadRow,
} from "./lib/ipl-wiki";

/* ------------------------------ constants ------------------------------ */

export const DRAFT_NAME = "Indian Premier League 2026";
/** Datasets this script must never modify: built-in, hand-made ones, and the earlier v5 IPL draft. */
const PROTECTED_IDS = new Set(["nploriginaldataset0001", "cmxepnxj10022kxkvqv3r72er", "cmxepov4o0026kxkvooz232zr", "cmxeputmr002gkxkvbnyr5b4s", "cmxepwi4n0001kxkq57a8dda1"]);
const NOTES_MARKER = "IPL 2026 dataset built by apps/api/scripts/build-ipl-dataset.ts";
const SEASON = 2026;
/** Rating window and recency weights (most recent season counts most). */
const WEIGHTS: Record<number, number> = { 2026: 1, 2025: 0.6, 2024: 0.35, 2023: 0.2 };
const RATING_SEASONS = Object.keys(WEIGHTS).map(Number);
/** Role window (unweighted). */
const ROLE_SEASONS = [2024, 2025, 2026];
/** Non-IPL T20 counts are multiplied by this before shrinkage (weaker evidence than IPL – documented). */
const OTHER_T20_WEIGHT = 0.5;
/** Age reference date. */
const AS_OF = new Date("2026-12-08T00:00:00Z");
const USER_AGENT = "PlayNexus-dataset-builder/1.0 (dev)";
const REGISTER_URL = "https://cricsheet.org/register/people.csv";
const WIKIDATA_SPARQL = "https://query.wikidata.org/sparql";
const WIKI_API = "https://en.wikipedia.org/w/api.php";
const WIKI_BASE = "https://en.wikipedia.org/w/index.php";
/** Cricsheet men's international match data (info files): nationality cross-check / fallback. */
const INTL_URLS = ["https://cricsheet.org/downloads/t20s_csv2.zip", "https://cricsheet.org/downloads/odis_csv2.zip"];
/** Cricsheet men's T20 archives used for players without IPL 2023–26 data (ball-by-ball csv2). */
const T20_URLS = [
  "https://cricsheet.org/downloads/t20s_csv2.zip", "https://cricsheet.org/downloads/sma_male_csv2.zip", "https://cricsheet.org/downloads/bbl_male_csv2.zip",
  "https://cricsheet.org/downloads/psl_male_csv2.zip", "https://cricsheet.org/downloads/sat_male_csv2.zip", "https://cricsheet.org/downloads/cpl_male_csv2.zip",
  "https://cricsheet.org/downloads/ilt_male_csv2.zip", "https://cricsheet.org/downloads/ntb_male_csv2.zip",
];
const T20_LABEL: Record<string, string> = { t20s: "T20I", sma_male: "Syed Mushtaq Ali Trophy", bbl_male: "Big Bash League", psl_male: "Pakistan Super League", sat_male: "SA20", cpl_male: "Caribbean Premier League", ilt_male: "ILT20", ntb_male: "T20 Blast" };
const BOWLER_KINDS = new Set(["bowled", "caught", "caught and bowled", "lbw", "stumped", "hit wicket"]);

const API_ROOT = resolve(__dirname, "..");
const REGISTER_DIR = join(API_ROOT, "data", "cricsheet", "register");
const OUT_DIR = join(API_ROOT, "data", "ipl-dataset");
const WD_DIR = join(OUT_DIR, "wikidata");
const WP_DIR = join(OUT_DIR, "wikipedia");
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

/** Last-resort neutral accents (used only where Wikidata/Wikipedia give fewer than three distinct colours) – flagged. */
const FALLBACK_ACCENTS = ["#FFFFFF", "#111111"];
/** Colours closer than this (RGB distance) to an already chosen team colour are skipped as near-duplicate shades. */
const MIN_COLOUR_DISTANCE = 80;

/** Wikidata "position played on team / speciality" (P413) English labels -> engine fields. */
const POSITION_BOWL: Record<string, BowlType> = {
  "fast bowler": "fast", "fast-medium bowler": "fast", "pace bowler": "fast", "seam bowler": "medium", "medium-pace bowler": "medium", "medium pace bowler": "medium",
  "off spinner": "off", "off spin bowler": "off", "leg spinner": "leg", "leg spin bowler": "leg", "slow left-arm orthodox": "orthodox",
  "left-arm orthodox spin bowler": "orthodox", "left-arm unorthodox spin bowler": "wrist", "left-arm wrist spin bowler": "wrist",
};
const POSITION_ROLE: Record<string, Role> = { "wicket-keeper": "WK", wicketkeeper: "WK", "all-rounder": "AR", allrounder: "AR", bowler: "BOWL", batsman: "BAT", batter: "BAT" };
const HANDS_WD: Record<string, Hand> = { "right-handedness": "R", "left-handedness": "L" };

/* ------------------------------ provenance ------------------------------ */

type Source =
  | "cricsheet-ipl" | "cricsheet-register" | "cricsheet-intl" | "cricsheet-t20" | "wikidata" | "wikipedia-squad" | "wikipedia-infobox" | "wikipedia-navbox"
  | "wikipedia-season" | "computed:cricsheet-ipl" | "computed:cricsheet-t20" | "inferred:cricsheet-ipl" | "playnexus-entry" | "fallback" | "prior";
interface Prov { entity: "league" | "team" | "player"; id: string; name: string; field: string; value: string; source: Source; note: string; unverified: boolean }
const prov: Prov[] = [];
const note = (entity: Prov["entity"], id: string, name: string, field: string, value: unknown, source: Source, n = "", unverified = false) =>
  prov.push({ entity, id, name, field, value: String(value), source, note: n, unverified });

/* ------------------------------ helpers ------------------------------ */

const sha256 = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const round1 = (x: number) => Math.round(x * 10) / 10;

async function httpGet(url: string, accept: string, maxBytes: number): Promise<Buffer> {
  for (let attempt = 1; ; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 120_000);
    try {
      const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: accept, "Api-User-Agent": USER_AGENT }, signal: ctrl.signal });
      if ((res.status === 429 || res.status >= 500) && attempt < 4) { await sleep(5000 * attempt); continue; }
      if (!res.ok) throw new Error(`GET ${url.slice(0, 80)}… failed: HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > maxBytes) throw new Error(`Response larger than ${maxBytes} bytes`);
      return buf;
    } finally {
      clearTimeout(timer);
    }
  }
}

/** Minimal RFC-4180 CSV parser (handles quotes; no embedded newlines are expected in these files). */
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

interface RegEntry { name: string; unique: string; cricinfo: string[] }
async function loadRegister(): Promise<{ byId: Map<string, RegEntry>; byCricinfo: Map<string, string[]>; sha: string; path: string }> {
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
  for (const k of ["identifier", "name", "unique_name", "key_cricinfo"]) if (col(k) < 0) throw new Error(`Register is missing column ${k}`);
  const ci = ["key_cricinfo", "key_cricinfo_2", "key_cricinfo_3"].map(col).filter((i) => i >= 0);
  const byId = new Map<string, RegEntry>();
  const byCricinfo = new Map<string, string[]>();
  for (const r of rows.slice(1)) {
    const id = r[col("identifier")];
    if (!id) continue;
    const cricinfo = ci.map((i) => (r[i] ?? "").trim()).filter((x) => /^\d+$/.test(x));
    byId.set(id, { name: r[col("name")], unique: r[col("unique_name")], cricinfo });
    for (const c of cricinfo) byCricinfo.set(c, [...(byCricinfo.get(c) ?? []), id]);
  }
  return { byId, byCricinfo, sha, path };
}

/* ------------------------------ 2. Wikidata ------------------------------ */

interface WdPerson { qid: string; label: string | null; dob: string[]; countrySport: string[]; citizenship: string[]; hand: string[]; positions: string[]; cricinfo: string[] }

async function sparql(query: string, tag: string): Promise<{ file: string; bindings: Record<string, { value: string }>[] }> {
  await mkdir(WD_DIR, { recursive: true });
  const file = join(WD_DIR, `${tag}-${sha256(query).slice(0, 16)}.json`);
  let body: string;
  if (!REFRESH && existsSync(file)) body = await readFile(file, "utf8");
  else {
    console.log(`Wikidata SPARQL ${tag}…`);
    const buf = await httpGet(`${WIKIDATA_SPARQL}?query=${encodeURIComponent(query)}`, "application/sparql-results+json", 20 * 1024 * 1024);
    body = buf.toString("utf8");
    JSON.parse(body); // must be JSON before caching
    await writeFile(file, body);
    await writeFile(file.replace(/\.json$/, ".rq"), query);
    await sleep(1500);
  }
  return { file, bindings: (JSON.parse(body) as { results: { bindings: Record<string, { value: string }>[] } }).results.bindings };
}

function collectPeople(bindings: Record<string, { value: string }>[], into: Map<string, WdPerson>) {
  for (const b of bindings) {
    const qid = b.item.value.split("/").pop()!;
    let p = into.get(qid);
    if (!p) into.set(qid, (p = { qid, label: b.label?.value ?? null, dob: [], countrySport: [], citizenship: [], hand: [], positions: [], cricinfo: [] }));
    if (b.id && !p.cricinfo.includes(b.id.value)) p.cricinfo.push(b.id.value);
    const prop = b.prop?.value.split("/").pop();
    if (!prop) continue;
    const v = prop === "P569" || prop === "P2697" ? b.val.value : b.valLabel?.value ?? b.val.value.split("/").pop()!;
    const list = prop === "P569" ? p.dob : prop === "P1532" ? p.countrySport : prop === "P27" ? p.citizenship : prop === "P741" ? p.hand : prop === "P2697" ? p.cricinfo : p.positions;
    if (!list.includes(v)) list.push(v);
  }
}

/** People by ESPNcricinfo id (P2697) – exact matches only. Batches keep the original v5 query text so caches stay valid. */
async function wikidataByCricinfo(ids: string[], people: Map<string, WdPerson>): Promise<string[]> {
  const files: string[] = [];
  const sorted = [...new Set(ids)].sort();
  for (let i = 0; i < sorted.length; i += 120) {
    const chunk = sorted.slice(i, i + 120);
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
    const r = await sparql(query, "batch");
    files.push(r.file);
    collectPeople(r.bindings, people);
  }
  return files;
}

/** People by Wikidata item id (from Wikipedia page props), including their ESPNcricinfo ids. */
async function wikidataByQid(qids: string[], people: Map<string, WdPerson>): Promise<string[]> {
  const files: string[] = [];
  const sorted = [...new Set(qids)].filter((q) => /^Q\d+$/.test(q)).sort();
  for (let i = 0; i < sorted.length; i += 120) {
    const chunk = sorted.slice(i, i + 120);
    const query = `SELECT ?item ?label ?prop ?val ?valLabel WHERE {
  VALUES ?item { ${chunk.map((x) => `wd:${x}`).join(" ")} }
  OPTIONAL { ?item rdfs:label ?label FILTER(LANG(?label) = "en") }
  OPTIONAL {
    VALUES ?prop { wdt:P569 wdt:P1532 wdt:P27 wdt:P741 wdt:P413 wdt:P2697 }
    ?item ?prop ?val .
    OPTIONAL { ?val rdfs:label ?valLabel FILTER(LANG(?valLabel) = "en") }
  }
}`;
    const r = await sparql(query, "qids");
    files.push(r.file);
    collectPeople(r.bindings, people);
  }
  return files;
}

/** Franchise items (by English Wikipedia article): colour P462 (+ P465 hex), short name P1813, home venue P115. */
async function wikidataTeams(titles: string[]) {
  const query = `SELECT ?title ?item ?prop ?val ?valLabel ?hex WHERE {
  VALUES ?title { ${titles.map((t) => `"${t}"@en`).join(" ")} }
  ?art schema:about ?item ; schema:isPartOf <https://en.wikipedia.org/> ; schema:name ?title .
  OPTIONAL {
    VALUES ?prop { wdt:P462 wdt:P465 wdt:P1813 wdt:P115 }
    ?item ?prop ?val .
    OPTIONAL { ?val wdt:P465 ?hex }
    OPTIONAL { ?val rdfs:label ?valLabel FILTER(LANG(?valLabel) = "en") }
  }
}`;
  const r = await sparql(query, "teams");
  const out = new Map<string, { qid: string; colours: string[]; short: string[]; venues: string[] }>();
  for (const b of r.bindings) {
    const t = b.title.value;
    const x = out.get(t) ?? (out.set(t, { qid: b.item.value.split("/").pop()!, colours: [], short: [], venues: [] }), out.get(t)!);
    const prop = b.prop?.value.split("/").pop();
    if (prop === "P465" && /^[0-9A-Fa-f]{6}$/.test(b.val.value)) x.colours.push(`#${b.val.value.toUpperCase()}`);
    if (prop === "P462" && b.hex && /^[0-9A-Fa-f]{6}$/.test(b.hex.value)) x.colours.push(`#${b.hex.value.toUpperCase()}`);
    if (prop === "P1813" && /^[A-Z0-9]{2,4}$/.test(b.val.value)) x.short.push(b.val.value);
    if (prop === "P115" && b.valLabel) x.venues.push(b.valLabel.value);
  }
  for (const x of out.values()) { x.colours = [...new Set(x.colours)]; x.short = [...new Set(x.short)]; x.venues = [...new Set(x.venues)]; }
  return { file: r.file, teams: out };
}

/* ------------------------------ 3. Wikipedia (MediaWiki Action API) ------------------------------ */

interface WikiPage { title: string; requested: string[]; revid: number; timestamp: string; content: string; qid: string | null; missing: boolean }
const wikiUrl = (p: Pick<WikiPage, "title" | "revid">) => `${WIKI_BASE}?title=${encodeURIComponent(p.title.replace(/ /g, "_"))}&oldid=${p.revid}`;

/** Latest revision wikitext + Wikidata item of up to 50 titles per request (redirects followed). Raw responses cached. */
async function wikiPages(titles: string[], tag: string): Promise<{ pages: Map<string, WikiPage>; files: string[] }> {
  await mkdir(WP_DIR, { recursive: true });
  const pages = new Map<string, WikiPage>();
  const files: string[] = [];
  const sorted = [...new Set(titles)].sort();
  for (let i = 0; i < sorted.length; i += 50) {
    const chunk = sorted.slice(i, i + 50);
    const params = new URLSearchParams({
      action: "query", format: "json", formatversion: "2", redirects: "1", prop: "revisions|pageprops", ppprop: "wikibase_item",
      rvprop: "ids|timestamp|content", rvslots: "main", titles: chunk.join("|"), maxlag: "5",
    });
    const file = join(WP_DIR, `${tag}-${sha256(chunk.join("|")).slice(0, 16)}.json`);
    files.push(file);
    let body: string;
    if (!REFRESH && existsSync(file)) body = await readFile(file, "utf8");
    else {
      console.log(`Wikipedia ${tag} batch ${i / 50 + 1} (${chunk.length} titles)…`);
      body = (await httpGet(`${WIKI_API}?${params}`, "application/json", 40 * 1024 * 1024)).toString("utf8");
      const j = JSON.parse(body) as { error?: { code: string } };
      if (j.error) throw new Error(`MediaWiki API error ${j.error.code}`);
      await writeFile(file, body);
      await sleep(1200);
    }
    const j = JSON.parse(body) as {
      query: { normalized?: { from: string; to: string }[]; redirects?: { from: string; to: string }[]; pages: { title: string; missing?: boolean; pageprops?: { wikibase_item?: string }; revisions?: { revid: number; timestamp: string; slots: { main: { content: string } } }[] }[] };
    };
    const norm = new Map((j.query.normalized ?? []).map((n) => [n.from, n.to]));
    const redir = new Map((j.query.redirects ?? []).map((n) => [n.from, n.to]));
    const byTitle = new Map(j.query.pages.map((p) => [p.title, p]));
    for (const req of chunk) {
      let t = norm.get(req) ?? req;
      for (let k = 0; k < 3 && redir.has(t); k++) t = redir.get(t)!;
      const p = byTitle.get(t);
      if (!p || p.missing || !p.revisions?.length) { pages.set(req, { title: t, requested: [req], revid: 0, timestamp: "", content: "", qid: null, missing: true }); continue; }
      const r = p.revisions[0];
      pages.set(req, { title: p.title, requested: [req], revid: r.revid, timestamp: r.timestamp, content: r.slots.main.content, qid: p.pageprops?.wikibase_item ?? null, missing: false });
    }
  }
  return { pages, files };
}

/** ESPNcricinfo player ids written in a Wikipedia article ({{ESPNcricinfo|id=…}}, {{Cricinfo|ID=…}}, infobox source URLs). */
function cricinfoIdsInArticle(wikitext: string): string[] {
  const ids = new Set<string>();
  for (const m of wikitext.matchAll(/\{\{\s*(?:ESPNcricinfo|Cricinfo)\s*\|[^{}]*?\b(?:id|ID)\s*=\s*(\d{3,8})/g)) ids.add(m[1]);
  for (const m of wikitext.matchAll(/\{\{\s*(?:ESPNcricinfo|Cricinfo)\s*\|\s*(\d{3,8})\s*[|}]/g)) ids.add(m[1]);
  for (const m of wikitext.matchAll(/(?:espncricinfo\.com|cricinfo\.com)\/[^\s|\]}]*?(?:player\/|-)(\d{4,8})(?:\.html)?(?=[\s|\]}/?]|$)/g)) ids.add(m[1]);
  return [...ids];
}

/* ------------------------------ 4. Cricsheet archives ------------------------------ */

async function cachedDownload(url: string): Promise<{ path: string; sha: string; buf: Buffer }> {
  const fname = url.split("/").pop()!;
  await mkdir(INTL_DIR, { recursive: true });
  let path: string | null = null;
  if (!REFRESH) for (const d of await readdir(INTL_DIR)) if (existsSync(join(INTL_DIR, d, fname))) path = join(INTL_DIR, d, fname);
  if (!path) {
    console.log(`Downloading ${url} (one request)…`);
    const buf = await httpGet(url, "application/zip", 120 * 1024 * 1024);
    const dir = join(INTL_DIR, sha256(buf));
    await mkdir(dir, { recursive: true });
    await writeFile(`${join(dir, fname)}.part`, buf);
    await rename(`${join(dir, fname)}.part`, join(dir, fname));
    const nfile = join(dir, "LICENCE-NOTICE.txt");
    const prev = existsSync(nfile) ? await readFile(nfile, "utf8") : "";
    await writeFile(nfile, `${prev}Cricsheet match data (${url}), Open Data Commons Attribution License 1.0 (ODC-By 1.0). SHA-256: ${sha256(buf)}. Stored: ${new Date().toISOString()}\n`);
    path = join(dir, fname);
    await sleep(1500);
  }
  const buf = await readFile(path);
  return { path, sha: sha256(buf), buf };
}

/** Cricsheet id -> men's international teams played for (T20I + ODI), with the latest match date per team. */
async function loadInternationals(): Promise<{ byId: Map<string, Map<string, string>>; files: { url: string; sha: string; matches: number }[] }> {
  const { readZip } = await import("../src/cricket-history/zip");
  const byId = new Map<string, Map<string, string>>();
  const files: { url: string; sha: string; matches: number }[] = [];
  for (const url of INTL_URLS) {
    const { buf, sha } = await cachedDownload(url);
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
    files.push({ url, sha, matches });
  }
  return { byId, files };
}

interface SeasonStats { m: number; batInn: number; runs: number; balls: number; outs: number; fours: number; sixes: number; bBalls: number; bRuns: number; wkts: number; dots: number; catches: number; stumpings: number; runOuts: number }
const emptyStats = (): SeasonStats => ({ m: 0, batInn: 0, runs: 0, balls: 0, outs: 0, fours: 0, sixes: 0, bBalls: 0, bRuns: 0, wkts: 0, dots: 0, catches: 0, stumpings: 0, runOuts: 0 });

/**
 * Men's T20 stats (by calendar year of the match, rating window only) from Cricsheet csv2 archives for the
 * given Cricsheet ids. Same definitions as the IPL importer: balls faced exclude wides; bowler balls exclude
 * wides/no-balls; runs conceded = bat runs + wides + no-balls; bowler wickets = bowler-credited kinds only.
 */
async function loadOtherT20(need: Set<string>) {
  const { readZip } = await import("../src/cricket-history/zip");
  const stats = new Map<string, Map<number, SeasonStats>>();
  const comps = new Map<string, Set<string>>();
  const files: { url: string; sha: string; matches: number }[] = [];
  const get = (pid: string, s: number) => {
    let m = stats.get(pid);
    if (!m) stats.set(pid, (m = new Map()));
    return m.get(s) ?? (m.set(s, emptyStats()), m.get(s)!);
  };
  for (const url of T20_URLS) {
    const key = url.split("/").pop()!.replace(/_csv2\.zip$/, "");
    const { buf, sha } = await cachedDownload(url);
    const zip = readZip(buf, (n) => /^[0-9]+(_info)?\.csv$/.test(n), { maxEntries: 60000, maxEntryBytes: 4 * 1024 * 1024, maxTotalBytes: 1536 * 1024 * 1024 });
    const byMatch = new Map<string, { info?: Buffer; balls?: Buffer }>();
    for (const e of zip.entries) {
      const id = e.name.replace(/(_info)?\.csv$/, "");
      const x = byMatch.get(id) ?? (byMatch.set(id, {}), byMatch.get(id)!);
      if (e.name.endsWith("_info.csv")) x.info = e.data; else x.balls = e.data;
    }
    let matches = 0;
    for (const { info, balls } of byMatch.values()) {
      if (!info || !balls) continue;
      const irows = parseCsvRows(info.toString("utf8"));
      const inf = (k: string) => irows.filter((r) => r[0] === "info" && r[1] === k);
      if (inf("gender")[0]?.[2] !== "male") continue;
      const year = Number((inf("date").map((r) => r[2]).sort()[0] ?? "").slice(0, 4));
      if (!WEIGHTS[year]) continue;
      const idOf = new Map(irows.filter((r) => r[0] === "info" && r[1] === "registry" && r[2] === "people").map((r) => [r[3], r[4]]));
      const playing = inf("player").map((r) => idOf.get(r[3])).filter((x): x is string => !!x);
      if (!playing.some((p) => need.has(p))) continue;
      matches++;
      for (const p of playing) if (need.has(p)) { get(p, year).m++; (comps.get(p) ?? (comps.set(p, new Set()), comps.get(p)!)).add(T20_LABEL[key] ?? key); }
      const brows = parseCsvRows(balls.toString("utf8"));
      const h = brows[0];
      const c = (k: string) => h.indexOf(k);
      const I = { inn: c("innings"), striker: c("striker"), bowler: c("bowler"), bat: c("runs_off_bat"), wides: c("wides"), nb: c("noballs"), nonB: c("non_boundary"), wt: c("wicket_type"), out: c("player_dismissed"), wt2: c("other_wicket_type"), out2: c("other_player_dismissed"), f1: c("fielder_1") };
      if (Object.values(I).some((x) => x < 0)) continue;
      const batted = new Set<string>();
      for (const r of brows.slice(1)) {
        if (r.length < h.length || Number(r[I.inn]) > 2) continue; // super overs excluded
        const sid = idOf.get(r[I.striker]), bid = idOf.get(r[I.bowler]);
        const batRuns = Number(r[I.bat]) || 0, wides = Number(r[I.wides]) || 0, nbs = Number(r[I.nb]) || 0;
        if (sid && need.has(sid)) {
          const s = get(sid, year);
          if (!batted.has(`${r[I.inn]}|${sid}`)) { batted.add(`${r[I.inn]}|${sid}`); s.batInn++; }
          if (!wides) s.balls++;
          s.runs += batRuns;
          if (!r[I.nonB]) { if (batRuns === 4) s.fours++; else if (batRuns === 6) s.sixes++; }
        }
        if (bid && need.has(bid)) {
          const s = get(bid, year);
          const conceded = batRuns + wides + nbs;
          s.bRuns += conceded;
          if (!wides && !nbs) { s.bBalls++; if (conceded === 0) s.dots++; }
        }
        for (const [wt, out] of [[r[I.wt], r[I.out]], [r[I.wt2], r[I.out2]]] as const) {
          if (!wt) continue;
          const oid = idOf.get(out);
          if (oid && need.has(oid) && wt !== "retired hurt" && wt !== "retired not out") get(oid, year).outs++;
          if (bid && need.has(bid) && BOWLER_KINDS.has(wt)) get(bid, year).wkts++;
          if (wt === "caught and bowled" && bid && need.has(bid)) get(bid, year).catches++;
          const fid = idOf.get(r[I.f1]);
          if (fid && need.has(fid)) { if (wt === "caught") get(fid, year).catches++; else if (wt === "stumped") get(fid, year).stumpings++; else if (wt === "run out") get(fid, year).runOuts++; }
        }
      }
    }
    files.push({ url, sha, matches });
  }
  return { stats, comps, files };
}

/* ------------------------------ 5. Cricsheet IPL stats (Hist* tables) ------------------------------ */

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

/* ------------------------------ 6. ratings helpers ------------------------------ */

function weighted(st: Map<number, SeasonStats> | undefined, factor = 1) {
  const w = emptyStats();
  let wm = 0;
  for (const [s, x] of st ?? []) {
    const k = (WEIGHTS[s] ?? 0) * factor;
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
const ageOn = (iso: string) => {
  const dob = new Date(`${iso.slice(0, 10)}T00:00:00Z`);
  let age = AS_OF.getUTCFullYear() - dob.getUTCFullYear();
  if (AS_OF.getUTCMonth() < dob.getUTCMonth() || (AS_OF.getUTCMonth() === dob.getUTCMonth() && AS_OF.getUTCDate() < dob.getUTCDate())) age--;
  return age;
};

/* ------------------------------ main ------------------------------ */

/** One candidate value for a field, from one source (first non-null candidate in priority order wins). */
interface Cand<T> { value: T | null; source: Source; note: string }

async function main() {
  const prisma = new PrismaClient();
  try {
    await mkdir(OUT_DIR, { recursive: true });

    /* ---------- Cricsheet: 2026 teams, appearances, venues, stats ---------- */
    const appearances = await prisma.histAppearance.groupBy({ by: ["playerId", "team"], where: { season: SEASON }, _count: { _all: true } });
    const teamNames = [...new Set(appearances.map((a) => a.team))].sort();
    if (teamNames.length < DATASET_LIMITS.minTeams || teamNames.length > DATASET_LIMITS.maxTeams) throw new Error(`Unexpected team count ${teamNames.length}`);
    const apps2026 = new Map<string, number>(); // `${cs}|${team}` -> appearances
    for (const a of appearances) apps2026.set(`${a.playerId}|${a.team}`, a._count._all);
    const appsOf = (cs: string) => appearances.filter((a) => a.playerId === cs).reduce((s, a) => s + a._count._all, 0);
    const venues = await prisma.$queryRaw<{ team: string; venue: string; city: string | null; n: number }[]>`
      SELECT team, venue, city, count(*)::int AS n FROM (
        SELECT team1 AS team, venue, city FROM "HistMatch" WHERE season = ${SEASON}
        UNION ALL SELECT team2, venue, city FROM "HistMatch" WHERE season = ${SEASON}) x
      GROUP BY team, venue, city ORDER BY team, n DESC, venue`;
    const facts = await teamFacts(prisma);
    const stats = await loadStats(prisma);
    const { usage, unmatched } = await loadPhaseUsage(prisma);
    const hpNames = new Map((await prisma.histPlayer.findMany({ select: { id: true, name: true } })).map((p) => [p.id, p.name]));

    /* ---------- register + Wikipedia + Wikidata ---------- */
    const reg = await loadRegister();
    const wdPeople = new Map<string, WdPerson>();
    const cs2026 = [...new Set(appearances.map((a) => a.playerId))];
    const wdFiles = await wikidataByCricinfo(cs2026.flatMap((id) => reg.byId.get(id)?.cricinfo ?? []), wdPeople);

    const seasonTitle = (t: string) => `${SEASON} ${t} season`;
    const leagueTitle = `${SEASON} Indian Premier League`;
    const meta = await wikiPages([leagueTitle, ...teamNames.map(seasonTitle), ...teamNames, ...teamNames.map((t) => `Template:${t}`)], "teams");
    const page = (t: string) => { const p = meta.pages.get(t); if (!p || p.missing) throw new Error(`Wikipedia page "${t}" not found`); return p; };

    // Squad tables.
    const squadRows = new Map<string, SquadRow[]>();
    for (const t of teamNames) squadRows.set(t, parseSquadTable(page(seasonTitle(t)).content).rows);
    const playerTitles = [...new Set([...squadRows.values()].flat().map((r) => r.target).filter(Boolean))];
    const players = await wikiPages(playerTitles, "players");
    const qids = [...players.pages.values()].map((p) => p.qid).filter((q): q is string => !!q);
    wdFiles.push(...(await wikidataByQid(qids, wdPeople)));
    const wdTeams = await wikidataTeams(teamNames);

    // QID -> Cricsheet ids (via ESPNcricinfo ids, exact).
    const csFromCricinfo = (ids: string[]) => [...new Set(ids.flatMap((c) => reg.byCricinfo.get(c) ?? []))];

    /* ---------- match squad rows to Cricsheet ids ---------- */
    interface Member { team: string; row: SquadRow; wp: WikiPage; cs: string | null; matchNote: string; wd: WdPerson | null; initials: boolean }
    const members: Member[] = [];
    const matchIssues: string[] = [];
    for (const t of teamNames) {
      for (const row of squadRows.get(t)!) {
        // Only a cricketer biography counts as the player's article (some rows link to e.g. "List of … cricketers").
        const got = players.pages.get(row.target);
        const isBio = !!got && !got.missing && /\{\{\s*Infobox[ _]cricketer/i.test(got.content);
        if (got && !got.missing && !isBio) matchIssues.push(`${t}: "${row.label}" links to "${got.title}", which is not a cricketer article – treated as no article`);
        const wp: WikiPage = isBio ? got! : { title: "", requested: [], revid: 0, timestamp: "", content: "", qid: null, missing: true };
        const wd = wp.qid ? wdPeople.get(wp.qid) ?? null : null;
        let cs: string | null = null, matchNote = "";
        const viaWd = csFromCricinfo(wd?.cricinfo ?? []);
        const viaWp = wp.missing ? [] : csFromCricinfo(cricinfoIdsInArticle(wp.content));
        if (viaWd.length === 1) { cs = viaWd[0]; matchNote = `Wikipedia article → Wikidata ${wd!.qid} → ESPNcricinfo id ${wd!.cricinfo.join("/")} → Cricsheet register`; } else if (viaWd.length === 0 && viaWp.length === 1) { cs = viaWp[0]; matchNote = `ESPNcricinfo id cited in the Wikipedia article (rev ${wp.revid}) → Cricsheet register`; } else if (viaWd.length > 1 || viaWp.length > 1) matchNote = `ambiguous Cricsheet ids ${[...viaWd, ...viaWp].join(", ")}`;
        if (!cs) {
          // Exact (normalised) name equality with a player who appeared for the SAME team in 2026 – never fuzzy.
          const keys = new Set([nameKey(row.label), nameKey(row.target.replace(/\s*\(.*\)$/, "")), ...(wd?.label ? [nameKey(wd.label)] : [])]);
          const hits = cs2026.filter((id) => apps2026.has(`${id}|${t}`) && [hpNames.get(id) ?? "", reg.byId.get(id)?.name ?? "", reg.byId.get(id)?.unique ?? "", ...[...wdPeople.values()].filter((p) => p.cricinfo.some((c) => reg.byId.get(id)?.cricinfo.includes(c))).map((p) => p.label ?? "")].some((n) => n && keys.has(nameKey(n))));
          if (hits.length === 1) { cs = hits[0]; matchNote = `exact name match with a ${SEASON} ${t} player in Cricsheet (${hpNames.get(cs)})`; } else if (!matchNote) matchNote = wp.missing ? "no Wikipedia article" : wd ? `Wikidata ${wd.qid} has no ESPNcricinfo id in the Cricsheet register` : "no Wikidata item";
        }
        members.push({ team: t, row, wp, cs, matchNote, wd, initials: false });
      }
      // Pass 2: Cricsheet "initials + surname" names vs the team's still-unmatched rows – unique both ways, flagged.
      const openRows = members.filter((m) => m.team === t && !m.cs);
      const taken = new Set(members.filter((m) => m.cs).map((m) => m.cs));
      const openCs = cs2026.filter((id) => apps2026.has(`${id}|${t}`) && !taken.has(id));
      for (const m of openRows) {
        const hits = openCs.filter((id) => initialsMatch(hpNames.get(id) ?? "", m.row.label));
        if (hits.length !== 1) continue;
        const back = openRows.filter((o) => initialsMatch(hpNames.get(hits[0]) ?? "", o.row.label));
        if (back.length !== 1) continue;
        m.cs = hits[0]; m.initials = true;
        m.matchNote = `Cricsheet initials+surname name "${hpNames.get(hits[0])}" (${SEASON} ${t} player) matches "${m.row.label}" uniquely – please review (${m.matchNote})`;
        matchIssues.push(`${t}: "${m.row.label}" ↔ Cricsheet "${hpNames.get(hits[0])}" (${hits[0]}) – initials+surname match`);
      }
    }
    // Pass 3 (rows still without a Cricsheet id, usually players without an article): the full name must equal exactly
    // one Cricsheet register person's name / unique name (normalised) who is not already linked – flagged for review.
    {
      const regByName = new Map<string, Set<string>>();
      for (const [id, e] of reg.byId) for (const k of new Set([nameKey(e.name), nameKey(e.unique)])) regByName.set(k, (regByName.get(k) ?? new Set()).add(id));
      const taken = new Set(members.map((m) => m.cs).filter(Boolean));
      for (const m of members.filter((x) => !x.cs)) {
        const ids = [...(regByName.get(nameKey(m.row.label)) ?? [])];
        if (ids.length !== 1 || taken.has(ids[0])) { if (ids.length > 1) m.matchNote += `; ${ids.length} Cricsheet register people share this name – not linked`; continue; }
        const other = appearances.find((a) => a.playerId === ids[0] && a.team !== m.team);
        if (other) continue; // played for another team in 2026 – cannot be this squad member
        m.cs = ids[0]; m.initials = true; taken.add(ids[0]);
        m.matchNote = `the only Cricsheet register person named "${reg.byId.get(ids[0])!.name}" (${ids[0]}) – name-only link, please review (${m.matchNote})`;
        matchIssues.push(`${m.team}: "${m.row.label}" ↔ Cricsheet register ${ids[0]} ("${reg.byId.get(ids[0])!.name}") – unique full-name match`);
      }
    }
    // The same Cricsheet id on two lists (e.g. traded) -> keep the active row (else the one with more 2026 appearances); report.
    const byCs = new Map<string, Member[]>();
    for (const m of members) if (m.cs) byCs.set(m.cs, [...(byCs.get(m.cs) ?? []), m]);
    for (const [cs, ms] of byCs) {
      if (ms.length < 2) continue;
      const keep = [...ms].sort((a, b) => Number(a.row.withdrawn) - Number(b.row.withdrawn) || (apps2026.get(`${cs}|${b.team}`) ?? 0) - (apps2026.get(`${cs}|${a.team}`) ?? 0))[0];
      for (const m of ms) if (m !== keep) { matchIssues.push(`${m.row.label}: listed by ${m.team} and ${keep.team} – kept in ${keep.team}`); members.splice(members.indexOf(m), 1); }
    }

    /* ---------- choose squads (max squad size is a game-design limit = the IPL's own 25-player cap) ---------- */
    const excluded: string[] = [];
    const chosen: Member[] = [];
    for (const t of teamNames) {
      const ms = members.filter((m) => m.team === t);
      const active = ms.filter((m) => !m.row.withdrawn);
      const withdrawn = ms.filter((m) => m.row.withdrawn).map((m) => ({ m, n: m.cs ? apps2026.get(`${m.cs}|${t}`) ?? 0 : 0 })).sort((a, b) => b.n - a.n || a.m.row.rowIndex - b.m.row.rowIndex);
      const pick = [...active];
      if (pick.length > DATASET_LIMITS.maxSquad) throw new Error(`${t}: ${pick.length} active players listed – more than the ${DATASET_LIMITS.maxSquad}-player limit`);
      for (const w of withdrawn) {
        if (pick.length < DATASET_LIMITS.maxSquad && w.n > 0) pick.push(w.m);
        else excluded.push(`${t}: ${w.m.row.label} – withdrawn during the season (${w.n} IPL ${SEASON} appearance${w.n === 1 ? "" : "s"})${w.n > 0 ? "; squad already at the 25-player limit" : "; never appeared, replaced"}`);
      }
      chosen.push(...pick);
    }
    // Cricsheet 2026 players not on any list (should be none) – reported; added only if their team has room.
    const listed = new Set(members.map((m) => m.cs).filter(Boolean));
    const notListed = cs2026.filter((id) => !listed.has(id));
    const extraMembers: { team: string; cs: string }[] = [];
    for (const id of notListed) {
      const t = appearances.filter((a) => a.playerId === id).sort((a, b) => b._count._all - a._count._all)[0].team;
      const room = chosen.filter((m) => m.team === t).length + extraMembers.filter((x) => x.team === t).length < DATASET_LIMITS.maxSquad;
      if (room) extraMembers.push({ team: t, cs: id });
      excluded.push(`${t}: ${hpNames.get(id)} (Cricsheet ${id}, ${appsOf(id)} IPL ${SEASON} appearance(s)) – not matched to the Wikipedia squad list${room ? " – ADDED from Cricsheet, please review" : " – squad full, left out"}`);
    }

    /* ---------- other T20 stats for players without IPL 2023–26 data ---------- */
    const allCs = [...chosen.map((m) => m.cs), ...extraMembers.map((x) => x.cs)].filter((x): x is string => !!x);
    const noIpl = new Set(allCs.filter((id) => weighted(stats.get(id)).m === 0));
    const t20 = await loadOtherT20(noIpl);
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
    const leaguePage = page(leagueTitle);
    const shortFromTable = sportsTableShortCodes(leaguePage.content);
    for (const t of teamNames) {
      const name = t;
      let id = slugify(name);
      if (id.length > 24) id = id.split("-").reduce((acc, w) => ((acc ? `${acc}-${w}` : w).length <= 24 ? (acc ? `${acc}-${w}` : w) : acc), "");
      teamIdOf.set(t, id);
      const wdt = wdTeams.teams.get(t);
      // Ground: most-played 2026 venue in Cricsheet; names over the 60-char limit drop the ", City" suffix (city is its own
      // field); if still too long, Wikidata's home venue (P115) label is used when all its words occur in Cricsheet's name.
      const v = venues.filter((x) => x.team === t);
      const top = v[0];
      const city = top.city ?? "";
      let ground = top.venue, groundSrc: Source = "cricsheet-ipl", groundNote = `most-played ${SEASON} venue (${top.n} of ${v.reduce((s, x) => s + x.n, 0)} matches)`, groundFlag = false;
      if (ground.length > 60) {
        const noCity = ground.replace(/,\s*[^,]+$/, "");
        if (noCity.length <= 60 && noCity !== ground) { groundNote += `; ", ${ground.slice(noCity.length + 1).trim()}" suffix dropped (60-character limit; the city is stored separately)`; ground = noCity; } else {
          const words = (s: string) => s.toLowerCase().replace(/[.,]/g, " ").split(/\s+/).filter(Boolean);
          const cw = new Set(words(top.venue));
          const wv = (wdt?.venues ?? []).filter((x) => x.length <= 60 && words(x).every((w) => cw.has(w)));
          if (wv.length === 1) { groundNote = `Wikidata home venue P115 "${wv[0]}" (${wdt!.qid}) – the same ground as Cricsheet's most-played ${SEASON} venue "${top.venue}" (${top.n} matches), whose name exceeds the 60-character limit`; ground = wv[0]; groundSrc = "wikidata"; } else { ground = noCity.slice(0, 60); groundFlag = true; groundNote += `; cut to 60 characters from "${top.venue}" – please review`; }
        }
      }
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
      // Short code: Wikidata short name (P1813) -> the 2026 season points table on Wikipedia.
      const shortC: Cand<string>[] = [
        { value: wdt?.short.length === 1 ? wdt.short[0] : null, source: "wikidata", note: `P1813 short name (${wdt?.qid})` },
        { value: shortFromTable.get(t) ?? null, source: "wikipedia-season", note: `points-table code in "${leagueTitle}" (${wikiUrl(leaguePage)})` },
      ];
      const shortPick = shortC.find((c) => c.value);
      const short = shortPick?.value ?? name.split(/\s+/).map((w) => w[0]).join("").toUpperCase().slice(0, 4);
      // Colours: Wikidata (P462/P465) -> franchise infobox colour boxes -> team navbox base style; first three distinct values.
      const fr = page(t), nav = meta.pages.get(`Template:${t}`);
      const ib = infobox(fr.content, /(?:cricket team|sports team|club)/) ?? {};
      const navC = nav && !nav.missing ? navboxColours(nav.content) : { background: null, text: null, group: null };
      const navC2 = (k: string, hex: string | null) => (hex && nav && !nav.missing ? [{ hex, source: "wikipedia-navbox" as Source, note: `navbox ${k} in "Template:${t}" (${wikiUrl(nav)})` }] : []);
      const ibColours = ib.colours ?? ib.colors ?? "";
      // Order: Wikidata -> infobox {{color box}} hex -> navbox background -> colour names listed in the infobox -> navbox text / group colours.
      const colourCands: { hex: string; source: Source; note: string }[] = [
        ...(wdt?.colours ?? []).map((hex) => ({ hex, source: "wikidata" as Source, note: `colour (P462/P465) of ${wdt!.qid}` })),
        ...colourBoxes(ibColours).map((hex) => ({ hex, source: "wikipedia-infobox" as Source, note: `{{color box}} in the "${t}" infobox (${wikiUrl(fr)})` })),
        ...navC2("background", navC.background),
        ...namedColours(ibColours).map((hex) => ({ hex, source: "wikipedia-infobox" as Source, note: `colour name in the "${t}" infobox ("${plainText(ibColours)}"; ${wikiUrl(fr)})` })),
        ...navC2("text colour", navC.text), ...navC2("group background", navC.group),
      ];
      const distinct: typeof colourCands = [];
      for (const c of colourCands) if (!distinct.some((d) => colourDistance(d.hex, c.hex) < MIN_COLOUR_DISTANCE)) distinct.push(c);
      while (distinct.length < 3) {
        const hex = FALLBACK_ACCENTS.find((h) => !distinct.some((d) => d.hex === h)) ?? "#808080";
        distinct.push({ hex, source: "fallback", note: "fewer than three distinct colours in Wikidata/Wikipedia – neutral default" });
      }
      const colours = { primary: distinct[0].hex, secondary: distinct[1].hex, accent: distinct[2].hex };
      teams.push({ id, name, short, city, colors: colours, motto: "", ground, style });
      note("team", id, name, "name", name, "cricsheet-ipl", `team name as recorded by Cricsheet for IPL ${SEASON}`);
      note("team", id, name, "id", id, "computed:cricsheet-ipl", id === slugify(name) ? "slug of name" : "slug of name, cut at a word boundary to the 24-character id limit");
      if (shortPick) note("team", id, name, "short", short, shortPick.source, shortPick.note + (shortC.filter((c) => c.value && c.value !== short).length ? ` – other source says ${shortC.filter((c) => c.value && c.value !== short).map((c) => c.value).join("/")}` : ""), shortC.some((c) => c.value && c.value !== short));
      else note("team", id, name, "short", short, "fallback", "initials – no source gives a short code", true);
      note("team", id, name, "city", city, "cricsheet-ipl", `city of the most-played ${SEASON} venue`);
      note("team", id, name, "ground", ground, groundSrc, groundNote, groundFlag);
      (["primary", "secondary", "accent"] as const).forEach((k, i) => {
        const c = distinct[i];
        note("team", id, name, `colors.${k}`, colours[k], c.source, c.source === "fallback" ? c.note : `${c.note} (CSS colour names converted to their exact CSS hex values)`, c.source === "fallback");
      });
      note("team", id, name, "motto", "", "playnexus-entry", "left empty on purpose (no invented slogans)");
      note("team", id, name, "style", style, "computed:cricsheet-ipl", `team's best-ranked of ${STYLE_METRICS.length} computed ${SEASON} team metrics`);
    }

    /* ---------- players ---------- */
    interface Draft {
      cs: string | null; teamName: string; member: Member | null; name: string; nameSrc: Source; nameNote: string; wd: WdPerson | null; ib: Record<string, string> | null;
      role: Role; roleSrc: Source; roleNote: string; evidence: "ipl" | "t20" | "none"; bat: Hand; bowl: BowlType; arm: Hand; nation: string; age: number; overseas: boolean;
    }
    const drafts: Draft[] = [];
    const allMembers: { team: string; member: Member | null; cs: string | null }[] = [...chosen.map((m) => ({ team: m.team, member: m, cs: m.cs })), ...extraMembers.map((x) => ({ team: x.team, member: null, cs: x.cs }))];
    for (const { team, member, cs } of allMembers) {
      // Wikidata person: from the Wikipedia article's item, else by ESPNcricinfo id of the Cricsheet player.
      let wd = member?.wd ?? null;
      if (!wd && cs) {
        const cands = [...new Map((reg.byId.get(cs)?.cricinfo ?? []).flatMap((c) => [...wdPeople.values()].filter((p) => p.cricinfo.includes(c))).map((p) => [p.qid, p])).values()];
        if (cands.length === 1) wd = cands[0];
      }
      const ib = member && !member.wp.missing ? infobox(member.wp.content, /cricketer/) : null;
      const csName = cs ? hpNames.get(cs) ?? reg.byId.get(cs)?.name ?? cs : null;
      // Name: as written in the 2026 squad table (the commonly used name) -> Wikidata English label -> Cricsheet.
      const label = wd?.label && !/[()]/.test(wd.label) && wd.label.length >= 3 && wd.label.length <= 40 ? wd.label : null;
      const wpRaw = member ? member.row.label.replace(/\s+/g, " ").trim() : null;
      const wpName = wpRaw && wpRaw.length >= 3 && wpRaw.length <= 40 && !/[()]/.test(wpRaw) ? wpRaw : null;
      const name = wpName ?? label ?? csName ?? "Unknown";
      const nameSrc: Source = wpName ? "wikipedia-squad" : label ? "wikidata" : "cricsheet-ipl";
      const also = [label && label !== name ? `Wikidata label "${label}" (${wd!.qid})` : null, csName && csName !== name ? `Cricsheet "${csName}"` : null].filter(Boolean).join("; ");
      const nameNote = `${nameSrc === "wikipedia-squad" ? `name in the ${SEASON} ${team} squad table (${wikiUrl(page(seasonTitle(team)))})` : nameSrc === "wikidata" ? `Wikidata English label (${wd!.qid})` : "Cricsheet name"}${also ? `; also: ${also}` : ""}`;
      drafts.push({ cs, teamName: team, member, name, nameSrc, nameNote, wd, ib, role: "BAT", roleSrc: "fallback", roleNote: "", evidence: "none", bat: "R", bowl: "none", arm: "R", nation: "", age: 0, overseas: false });
    }

    // Evidence + roles. IPL usage 2024–26 when the player has IPL 2023–26 data; else other men's T20 usage (≥ 3 matches);
    // else Wikidata position / Wikipedia infobox role. WK needs a keeping signal and < 3 balls bowled per match.
    for (const d of drafts) {
      const iplW = d.cs ? weighted(stats.get(d.cs)) : null;
      d.evidence = iplW && iplW.m > 0 ? "ipl" : d.cs && t20.stats.has(d.cs) && sumSeasons(t20.stats.get(d.cs), RATING_SEASONS).m >= 1 ? "t20" : "none";
      const src = d.evidence === "ipl" ? stats.get(d.cs!) : d.evidence === "t20" ? t20.stats.get(d.cs!) : undefined;
      const s = sumSeasons(src, d.evidence === "ipl" ? ROLE_SEASONS : RATING_SEASONS);
      const all = sumSeasons(src, RATING_SEASONS);
      const m = Math.max(1, s.m);
      const bowlPm = s.bBalls / m, batPm = s.balls / m;
      const wdRole = [...new Set((d.wd?.positions ?? []).map((p) => POSITION_ROLE[p.toLowerCase()]).filter(Boolean))];
      const ibRole = d.ib ? roleFromText(d.ib.role ?? d.ib.playing_role ?? "") : null;
      const keeperSignal = all.stumpings > 0 ? `${all.stumpings} stumping(s) in ${d.evidence === "ipl" ? "IPL" : "men's T20"} 2023–26` : wdRole.includes("WK") ? `Wikidata position "wicket-keeper" (${d.wd!.qid})` : ibRole === "WK" ? `Wikipedia infobox role "${plainText(d.ib!.role ?? "")}" (${wikiUrl(d.member!.wp)})` : null;
      const src2: Source = d.evidence === "ipl" ? "computed:cricsheet-ipl" : "computed:cricsheet-t20";
      const usage = `${bowlPm.toFixed(1)} balls bowled and ${batPm.toFixed(1)} balls faced per match, ${d.evidence === "ipl" ? "IPL 2024–26" : `men's T20 2023–26 (${[...(t20.comps.get(d.cs ?? "") ?? [])].join(", ")})`} (${s.m} matches)`;
      if (keeperSignal && bowlPm < 3) { d.role = "WK"; d.roleSrc = all.stumpings > 0 ? src2 : wdRole.includes("WK") ? "wikidata" : "wikipedia-infobox"; d.roleNote = keeperSignal; continue; }
      if (d.evidence === "ipl" || (d.evidence === "t20" && s.m >= 3)) {
        d.roleSrc = src2; d.roleNote = usage;
        d.role = (bowlPm >= 9 && batPm >= 6) || (bowlPm >= 5 && batPm >= 10) ? "AR" : bowlPm >= 9 ? "BOWL" : "BAT";
        continue;
      }
      const wr = wdRole.filter((r) => r !== "WK");
      if (wr.length === 1) { d.role = wr[0]; d.roleSrc = "wikidata"; d.roleNote = `Wikidata position (${d.wd!.positions.join(", ")}; ${d.wd!.qid})`; continue; }
      if (ibRole && ibRole !== "WK") { d.role = ibRole; d.roleSrc = "wikipedia-infobox"; d.roleNote = `infobox role "${plainText(d.ib!.role ?? d.ib!.playing_role ?? "")}" (${wikiUrl(d.member!.wp)})`; continue; }
      const bs = d.member ? parseBowlingStyle(d.member.row.bowlingCell) : null;
      // Unknown role: a listed bowling style -> AR (neutral: conservative batting AND bowling priors); none listed -> BAT.
      d.role = bs && !bs.none && bs.type ? "AR" : "BAT"; d.roleSrc = "fallback";
      d.roleNote = `no usage data and no role in Wikidata/Wikipedia – ${d.role === "AR" ? `bowling style "${bs!.text}" listed in the squad table, role unknown → all-rounder (neutral)` : "no bowling style listed → batter"}; please review`;
    }

    // Field values with source priority Wikidata -> Wikipedia infobox -> Wikipedia squad table (-> Cricsheet / fallback).
    const ages: number[] = [];
    const out: (Player & { cs: string | null; evidence: Draft["evidence"] })[] = [];
    const usedIds = new Set<string>();
    for (const d of drafts) {
      const p = d.wd, ib = d.ib, mem = d.member;
      const teamId = teamIdOf.get(d.teamName)!;
      const suffix = d.cs ?? (p ? p.qid.toLowerCase() : `wp${sha256(mem?.row.target ?? d.name).slice(0, 8)}`);
      let id = `${slugify(d.name).slice(0, 47 - suffix.length).replace(/-$/, "")}-${suffix}`;
      for (let k = 2; usedIds.has(id); k++) id = `${id.slice(0, 45)}-${k}`;
      usedIds.add(id);
      const N = (field: string, value: unknown, source: Source, n = "", unv = false) => note("player", id, d.name, field, value, source, n, unv);
      const ibUrl = mem ? wikiUrl(mem.wp) : "";
      const sqPage = page(seasonTitle(d.teamName));
      const sqUrl = wikiUrl(sqPage);
      const pick = <T>(field: string, cands: Cand<T>[], fallback: { value: T; note: string; source?: Source }, flagDisagree = true): T => {
        const have = cands.filter((c) => c.value !== null && c.value !== undefined);
        if (!have.length) { N(field, fallback.value, fallback.source ?? "fallback", fallback.note, true); return fallback.value; }
        // Priority order, except: when the top source is contradicted by two lower sources that agree with each other,
        // the agreeing value is used (e.g. a year-only / mistyped Wikidata date vs. infobox + squad table) – flagged.
        let first = have[0], overruled = "";
        const rest = have.slice(1);
        const majority = rest.find((c) => c.value !== first.value && rest.filter((o) => o.value === c.value).length >= 2);
        if (majority) { overruled = `${first.source} says ${String(first.value)} but ${rest.filter((o) => o.value === majority.value).map((o) => o.source).join(" and ")} agree on ${String(majority.value)}`; first = majority; }
        const others = have.filter((c) => c !== first && c.value !== first.value);
        const agree = have.filter((c) => c !== first && c.value === first.value).map((c) => c.source);
        const n = `${first.note}${agree.length ? `; agrees: ${agree.join(", ")}` : ""}${overruled ? `; ${overruled} – majority used, please review` : others.length ? `; DISAGREES: ${others.map((c) => `${c.source} says ${String(c.value)}`).join(", ")} – please review` : ""}`;
        N(field, first.value, first.source, n, flagDisagree && others.length > 0);
        return first.value as T;
      };

      N("name", d.name, d.nameSrc, d.nameNote);
      N("teamId", teamId, mem ? "wikipedia-squad" : "cricsheet-ipl", mem
        ? `${SEASON} ${d.teamName} squad table (${sqUrl})${mem.row.withdrawn ? " – listed as withdrawn during the season, kept (played in 2026; squad below the 25-player limit)" : ""}${mem.row.replacement ? "; joined as a replacement" : ""}; Cricsheet link: ${mem.cs ? `${mem.cs} (${mem.matchNote})` : `none (${mem.matchNote})`}`
        : `appeared for ${d.teamName} in IPL ${SEASON} (Cricsheet ${d.cs}) but not matched to the Wikipedia squad list – please review`, !mem || mem.initials);
      N("role", d.role, d.roleSrc, d.roleNote, d.roleSrc === "fallback");

      // Batting hand.
      const wdHands = [...new Set((p?.hand ?? []).map((h) => HANDS_WD[h]).filter(Boolean))];
      d.bat = pick("bat", [
        { value: wdHands.length === 1 ? wdHands[0] : null, source: "wikidata", note: `P741 playing hand (${p?.qid})` },
        { value: ib ? handFromText(ib.batting ?? "") : null, source: "wikipedia-infobox", note: `infobox batting "${plainText(ib?.batting ?? "")}" (${ibUrl})` },
        { value: mem ? handFromText(mem.row.battingCell) : null, source: "wikipedia-squad", note: `squad table batting style "${plainText(mem?.row.battingCell ?? "")}" (${sqUrl})` },
      ], { value: "R" as Hand, note: "no source for batting hand – default R" });

      // Bowling type / arm. Whether a player bowls in the game comes from usage data (as before); the type from sources.
      const ev = d.evidence === "ipl" ? stats.get(d.cs!) : d.evidence === "t20" ? t20.stats.get(d.cs!) : undefined;
      const all = sumSeasons(ev, RATING_SEASONS);
      const bowls = d.role !== "WK" && (d.role === "BOWL" || d.role === "AR" || all.bBalls >= 12);
      const wdBowl = [...new Set((p?.positions ?? []).map((x) => POSITION_BOWL[x.toLowerCase()]).filter(Boolean))];
      const ibBs = ib?.bowling ? parseBowlingStyle(ib.bowling) : null;
      const sqBs = mem ? parseBowlingStyle(mem.row.bowlingCell) : null;
      if (!bowls) {
        d.bowl = "none";
        const listed = [ibBs, sqBs].find((x) => x && x.type)?.text;
        N("bowl", "none", d.evidence === "t20" ? "computed:cricsheet-t20" : d.evidence === "ipl" ? "computed:cricsheet-ipl" : d.roleSrc, `${d.role === "WK" ? "wicket-keeper" : d.evidence === "none" ? `role ${d.role} (no usage data)` : `${all.bBalls} ball(s) bowled in ${d.evidence === "ipl" ? "IPL" : "men's T20"} 2023–26 (part-time threshold 12)`}${listed ? `; listed bowling style "${listed}" not used in the game` : ""}`);
        N("arm", d.arm, "fallback", "does not bowl – arm unused by the engine");
      } else {
        const typeC: Cand<BowlType>[] = [
          { value: wdBowl.length === 1 ? wdBowl[0] : null, source: "wikidata", note: `P413 position (${p?.positions.join(", ")}; ${p?.qid})` },
          { value: ibBs?.type ?? null, source: "wikipedia-infobox", note: `infobox bowling "${ibBs?.text}" (${ibUrl})` },
          { value: sqBs?.type ?? null, source: "wikipedia-squad", note: `squad table bowling style "${sqBs?.text}" (${sqUrl})` },
        ];
        if (typeC.some((c) => c.value)) d.bowl = pick("bowl", typeC, { value: "medium" as BowlType, note: "" });
        else {
          // No written style anywhere: infer pace/spin from IPL phase usage (as in v5), flagged.
          const use = d.cs ? usage.get(d.cs) : undefined;
          const tot = use ? use.pp + use.mid + use.death : 0;
          const mid = tot ? use!.mid / tot : 0, death = tot ? use!.death / tot : 0, pp = tot ? use!.pp / tot : 0;
          const desc = tot ? `phase shares PP ${(pp * 100).toFixed(0)}% / middle ${(mid * 100).toFixed(0)}% / death ${(death * 100).toFixed(0)}% over ${tot} legal balls` : "no ball-level usage";
          const why = `${[ibBs, sqBs].some((x) => x?.none) ? "sources list no bowling style although the player bowls" : "no written bowling style in Wikidata/Wikipedia"}`;
          if (tot >= 60 && pp <= 0.3 && mid >= 0.6) { d.bowl = "off"; N("bowl", "off", "inferred:cricsheet-ipl", `${why}; spin inferred from usage (${desc}) – generic "off" used`, true); } else if (tot >= 60 && mid < 0.6 && (pp >= 0.35 || death >= 0.25)) { d.bowl = "medium"; N("bowl", "medium", "inferred:cricsheet-ipl", `${why}; pace inferred from usage (${desc}) – "medium" used`, true); } else { d.bowl = "medium"; N("bowl", "medium", "fallback", `${why} (${desc}) – default "medium"`, true); }
        }
        const armC: Cand<Hand>[] = [
          { value: ibBs?.type && ibBs.arm ? ibBs.arm : null, source: "wikipedia-infobox", note: `infobox bowling "${ibBs?.text}" (${ibUrl})` },
          { value: sqBs?.type && sqBs.arm ? sqBs.arm : null, source: "wikipedia-squad", note: `squad table bowling style "${sqBs?.text}" (${sqUrl})` },
        ];
        if (d.bowl === "orthodox" || d.bowl === "wrist") d.arm = pick("arm", armC.map((c) => ({ ...c, value: c.value ?? null })), { value: "L" as Hand, note: `implied by ${d.bowl} (left-arm) bowling type`, source: "computed:cricsheet-ipl" });
        else d.arm = pick("arm", armC, { value: "R" as Hand, note: "no source for bowling arm – default R" });
        if ((d.bowl === "orthodox" || d.bowl === "wrist") && d.arm !== "L") { N("arm", "L", "fallback", `engine expects left arm for ${d.bowl}; source arm overridden – please review`, true); d.arm = "L"; }
      }

      // Nation: Wikidata P1532 -> (P27 unless the Cricsheet international team disagrees) -> Cricsheet internationals
      // -> Wikipedia infobox country -> squad-table nationality. The squad table is always used as a cross-check.
      const fromList = (xs: string[]) => [...new Set(xs.map((x) => COUNTRY_NAMES[x]).filter(Boolean))];
      const cs1 = fromList(p?.countrySport ?? []), cz = fromList(p?.citizenship ?? []);
      const it = [...(d.cs ? intl.byId.get(d.cs) ?? new Map<string, string>() : new Map<string, string>())].sort((a, b) => b[1].localeCompare(a[1]));
      const itCode = it.length ? COUNTRY_NAMES[it[0][0]] ?? (it[0][0] === "Oman" ? "OMAN" : it[0][0] === "Canada" ? "CAN" : null) : null;
      const itDesc = it.map(([t, dt]) => `${t} (last ${dt})`).join(", ");
      const ibNation = ib ? COUNTRY_NAMES[plainText(ib.country ?? "")] ?? null : null;
      const sqNation = mem ? nationFromCell(mem.row.nationCell) : null;
      let nation: string | null = null, nSrc: Source = "fallback", nNote = "", nFlag = false;
      if (cs1.length === 1) { nation = cs1[0]; nSrc = "wikidata"; nNote = `P1532 country for sport: ${p!.countrySport.join(", ")} (${p!.qid})`; } else if (cs1.length === 0 && cz.length === 1 && (!itCode || itCode === cz[0])) { nation = cz[0]; nSrc = "wikidata"; nNote = `P27 citizenship: ${p!.citizenship.join(", ")} (${p!.qid}); no P1532`; } else if (itCode) { nation = itCode; nSrc = "cricsheet-intl"; nNote = `latest men's international team in Cricsheet T20I/ODI data: ${itDesc}${cz.length ? `; Wikidata P27 ${cz.join("/")}` : ""}`; if (cz.length === 1 && cz[0] !== itCode) intlMismatch.push(`${d.name}: Wikidata P27 ${cz[0]}, Cricsheet internationals ${itDesc} – used ${itCode}`); } else if (ibNation) { nation = ibNation; nSrc = "wikipedia-infobox"; nNote = `infobox country "${plainText(ib!.country ?? "")}" (${ibUrl})`; } else if (sqNation) { nation = sqNation; nSrc = "wikipedia-squad"; nNote = `squad table nationality (${sqUrl})`; }
      if (!nation) { nation = "IND"; nNote = "no nationality in any source – default IND"; nFlag = true; }
      const checks = [{ v: itCode, s: "Cricsheet internationals" }, { v: ibNation, s: "Wikipedia infobox" }, { v: sqNation, s: "Wikipedia squad table" }].filter((c) => c.v && nSrc !== (c.s === "Wikipedia infobox" ? "wikipedia-infobox" : c.s === "Wikipedia squad table" ? "wikipedia-squad" : "cricsheet-intl"));
      const dis = checks.filter((c) => c.v !== nation);
      if (dis.length) { nFlag = true; nNote += `; DISAGREES: ${dis.map((c) => `${c.s} ${c.v}`).join(", ")} – please review`; if (nSrc === "wikidata") intlMismatch.push(`${d.name}: Wikidata ${nation}, ${dis.map((c) => `${c.s} ${c.v}`).join(", ")}`); } else if (checks.length) nNote += `; agrees: ${checks.map((c) => c.s).join(", ")}`;
      d.nation = nation;
      N("nation", nation, nSrc, nNote, nFlag);

      // Overseas: the squad table's "Overseas" note (the IPL designation); else nation ≠ IND.
      if (mem) {
        d.overseas = mem.row.overseas;
        const clash = d.overseas !== (d.nation !== "IND");
        N("overseas", d.overseas, "wikipedia-squad", `"Overseas" note in the squad table (${sqUrl})${clash ? `; nation ${d.nation} suggests otherwise – please review` : ""}`, clash);
      } else { d.overseas = d.nation !== "IND"; N("overseas", d.overseas, "computed:cricsheet-ipl", "nation !== IND"); }

      // Age (as of AS_OF): Wikidata P569 -> infobox birth_date -> squad-table birth date.
      const wdDob = p?.dob.length ? [...p.dob].sort()[0].slice(0, 10) : null;
      // A source date that implies an age outside the validator range (15–50) is treated as a source error and ignored.
      const rejected: string[] = [];
      const plausible = (x: string | null, src: string) => { if (x && (ageOn(x) < DATASET_LIMITS.ageMin || ageOn(x) > DATASET_LIMITS.ageMax)) { rejected.push(`${src} gives ${x} (implausible, ignored)`); return null; } return x; };
      const dobC: Cand<string>[] = [
        { value: plausible(wdDob, "Wikidata"), source: "wikidata", note: `P569 date of birth (${p?.qid})` },
        { value: plausible(ib ? birthDate(ib.birth_date ?? "") : null, "Wikipedia infobox"), source: "wikipedia-infobox", note: `infobox birth_date (${ibUrl})` },
        { value: plausible(mem ? birthDate(mem.row.birthCell) : null, "Wikipedia squad table"), source: "wikipedia-squad", note: `squad table birth date (${sqUrl})` },
      ];
      if (rejected.length) dobC.forEach((c) => { c.note += `; ${rejected.join("; ")}`; });
      const dob = pick("dateOfBirth", dobC, { value: null as string | null, note: `no plausible date of birth in any source${rejected.length ? ` (${rejected.join("; ")})` : ""}` });
      if (dob) { d.age = ageOn(dob); ages.push(d.age); }
      out.push({ cs: d.cs, evidence: d.evidence, id, teamId, name: d.name, short: "", role: d.role, bat: d.bat, bowl: d.bowl, arm: d.arm, overseas: d.overseas, nation: d.nation, age: d.age, r: { tech: 0, power: 0, skill: 0, control: 0, field: 0 } });
    }
    const medianAge = [...ages].sort((a, b) => a - b)[Math.floor(ages.length / 2)] ?? 27;
    for (const pl of out) {
      const dobRow = prov.find((r) => r.entity === "player" && r.id === pl.id && r.field === "dateOfBirth")!;
      if (!pl.age) { pl.age = medianAge; note("player", pl.id, pl.name, "age", pl.age, "fallback", "no date of birth – league median age used", true); } else note("player", pl.id, pl.name, "age", pl.age, dobRow.source, `from date of birth ${dobRow.value}, age on ${AS_OF.toISOString().slice(0, 10)}`, dobRow.unverified);
      if (pl.age < DATASET_LIMITS.ageMin || pl.age > DATASET_LIMITS.ageMax) { note("player", pl.id, pl.name, "age", pl.age, "fallback", "outside validator range – clamped", true); pl.age = Math.max(DATASET_LIMITS.ageMin, Math.min(DATASET_LIMITS.ageMax, pl.age)); }
    }

    // Short names: surname, unique league-wide (collisions get initials, then first names).
    const surname = (n: string) => n.trim().split(/\s+/).pop()!;
    const firstParts = (n: string) => n.trim().split(/\s+/).slice(0, -1);
    const shortOf = new Map(out.map((p) => [p.id, surname(p.name)]));
    for (let level = 1; level <= 3; level++) {
      const groups = new Map<string, string[]>();
      for (const p of out) { const k = shortOf.get(p.id)!.toLowerCase(); groups.set(k, [...(groups.get(k) ?? []), p.id]); }
      for (const ids of groups.values()) {
        if (ids.length < 2) continue;
        for (const pid of ids) {
          const p = out.find((x) => x.id === pid)!;
          const f = firstParts(p.name);
          const pre = level === 1 ? f.map((x) => x[0]).join("") : level === 2 ? f.join(" ") : `${f.join(" ")} (${p.teamId.split("-").map((x) => x[0]).join("").toUpperCase()})`;
          shortOf.set(pid, `${pre ? `${pre} ` : ""}${surname(p.name)}`.slice(0, 24));
        }
      }
    }
    for (const p of out) { p.short = shortOf.get(p.id)!; note("player", p.id, p.name, "short", p.short, "computed:cricsheet-ipl", p.short === surname(p.name) ? "surname" : "surname disambiguated (shared league-wide)"); }

    /* ---------- ratings ---------- */
    // Evidence: IPL 2023–26 (weighted) when present; else men's T20 2023–26 × OTHER_T20_WEIGHT; else none (conservative prior).
    const W = out.map((p) => (p.evidence === "ipl" ? weighted(stats.get(p.cs!)) : p.evidence === "t20" ? weighted(t20.stats.get(p.cs!), OTHER_T20_WEIGHT) : weighted(undefined)));
    const roleOf = out.map((p) => p.role);
    const prior = (f: (w: SeasonStats) => [number, number]) => {
      const res = new Map<Role, number>();
      for (const r of ["BAT", "BOWL", "AR", "WK"] as Role[]) {
        let num = 0, den = 0;
        W.forEach((w, i) => { if (roleOf[i] === r && out[i].evidence === "ipl") { const [a, b] = f(w); num += a; den += b; } });
        res.set(r, den ? num / den : 0);
      }
      return res;
    };
    const pAvg = prior((w) => [w.runs, w.outs]), pBpd = prior((w) => [w.balls, w.outs]), pRpb = prior((w) => [w.runs, w.balls]), pBnd = prior((w) => [w.fours + w.sixes, w.balls]);
    const pWpb = prior((w) => [w.wkts, w.bBalls]), pEco = prior((w) => [w.bRuns, w.bBalls]), pDot = prior((w) => [w.dots, w.bBalls]);
    const K_OUT = 4, K_BALL = 120, K_BOWL = 300, K_M = 8;
    const raw = out.map((p, i) => {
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
        wm: w.m,
        fieldEvents,
      };
    });
    const fMean = (wk: boolean) => { const xs = raw.filter((_, i) => (roleOf[i] === "WK") === wk && out[i].evidence === "ipl"); return xs.reduce((s, x) => s + x.fieldEvents, 0) / Math.max(0.01, xs.reduce((s, x) => s + x.wm, 0)); };
    const fm = { wk: fMean(true), other: fMean(false) };
    const fieldRate = raw.map((x, i) => (x.fieldEvents + K_M * (roleOf[i] === "WK" ? fm.wk : fm.other)) / (x.wm + K_M));

    // Percentiles are computed among players WITH evidence; no-evidence players get conservative priors below.
    const evI = out.map((p, i) => (p.evidence !== "none" ? i : -1)).filter((i) => i >= 0);
    const za = zs(evI.map((i) => raw[i].avg)), zb = zs(evI.map((i) => raw[i].bpd)), zsr = zs(evI.map((i) => raw[i].sr)), zbn = zs(evI.map((i) => raw[i].bnd));
    const techScore = za.map((z, k) => 0.5 * z + 0.5 * zb[k]);
    const powerScore = zsr.map((z, k) => 0.6 * z + 0.4 * zbn[k]);
    const bowlI = evI.filter((i) => out[i].bowl !== "none");
    const zw = zs(bowlI.map((i) => Math.log(raw[i].wpb))), ze = zs(bowlI.map((i) => -raw[i].eco)), zd = zs(bowlI.map((i) => raw[i].dot));
    const controlScore = ze.map((z, k) => 0.6 * z + 0.4 * zd[k]);
    const def = DEFAULT_ROSTER.players;
    const sortedVals = (xs: number[]) => [...xs].sort((a, b) => a - b);
    const T = {
      tech: sortedVals(def.map((p) => p.r.tech)), power: sortedVals(def.map((p) => p.r.power)),
      skill: sortedVals(def.filter((p) => p.bowl !== "none").map((p) => p.r.skill)), control: sortedVals(def.filter((p) => p.bowl !== "none").map((p) => p.r.control)),
      fieldWK: sortedVals(def.filter((p) => p.role === "WK").map((p) => p.r.field)), field: sortedVals(def.filter((p) => p.role !== "WK").map((p) => p.r.field)),
    };
    const pTech = pct(techScore), pPow = pct(powerScore), pSk = pct(zw), pCo = pct(controlScore);
    out.forEach((p) => { p.r.skill = 0; p.r.control = 0; });
    evI.forEach((i, k) => { out[i].r.tech = clampR(quantile(T.tech, pTech[k]) + BAT_SHIFT); out[i].r.power = clampR(quantile(T.power, pPow[k]) + BAT_SHIFT); });
    bowlI.forEach((i, k) => { out[i].r.skill = clampR(quantile(T.skill, pSk[k]) - BOWL_SHIFT); out[i].r.control = clampR(quantile(T.control, pCo[k]) - BOWL_SHIFT); });
    const wkI = evI.filter((i) => out[i].role === "WK"), nkI = evI.filter((i) => out[i].role !== "WK");
    const pFw = pct(wkI.map((i) => fieldRate[i])), pFn = pct(nkI.map((i) => fieldRate[i]));
    wkI.forEach((i, k) => { out[i].r.field = clampR(quantile(T.fieldWK, pFw[k])); });
    nkI.forEach((i, k) => { out[i].r.field = clampR(quantile(T.field, pFn[k])); });
    // Conservative priors: the 25th percentile of the same rating among evidence players of the same role – or of ALL
    // evidence players when the role itself is a fallback (unknown role).
    const q25 = (xs: number[]) => (xs.length ? sortedVals(xs)[Math.floor((xs.length - 1) * 0.25)] : 40);
    const priorsUsed: Record<string, Record<string, number>> = {};
    out.forEach((p) => {
      if (p.evidence !== "none") return;
      const unknownRole = drafts.find((d) => d.cs === p.cs && d.name === p.name)?.roleSrc === "fallback";
      const peers = out.filter((x) => x.evidence !== "none" && (unknownRole || x.role === p.role));
      const bowlPeers = out.filter((x) => x.evidence !== "none" && x.bowl !== "none" && (unknownRole || x.role === p.role || p.role === "BAT" || p.role === "WK"));
      p.r.tech = q25(peers.map((x) => x.r.tech)); p.r.power = q25(peers.map((x) => x.r.power)); p.r.field = q25(peers.map((x) => x.r.field));
      if (p.bowl !== "none") { p.r.skill = Math.max(1, q25(bowlPeers.map((x) => x.r.skill))); p.r.control = Math.max(1, q25(bowlPeers.map((x) => x.r.control))); }
      priorsUsed[`${p.role}${unknownRole ? " (unknown role)" : ""}`] = { tech: p.r.tech, power: p.r.power, field: p.r.field, ...(p.bowl !== "none" ? { skill: p.r.skill, control: p.r.control } : {}) };
    });
    out.forEach((p, i) => {
      const x = raw[i];
      if (p.evidence === "none") {
        for (const k of ["tech", "power", "skill", "control", "field"] as const) note("player", p.id, p.name, `r.${k}`, p.r[k], "prior", k !== "tech" && k !== "power" && k !== "field" && p.bowl === "none" ? "does not bowl" : `no IPL or men's T20 data in Cricsheet 2023–26 – conservative prior (25th percentile of ${drafts.find((d) => d.cs === p.cs && d.name === p.name)?.roleSrc === "fallback" ? "all" : p.role} players with data)`, !((k === "skill" || k === "control") && p.bowl === "none"));
        return;
      }
      const srcR: Source = p.evidence === "ipl" ? "computed:cricsheet-ipl" : "computed:cricsheet-t20";
      const win = p.evidence === "ipl" ? "IPL 2023–26 weighted" : `men's T20 2023–26 (${[...(t20.comps.get(p.cs!) ?? [])].join(", ")}) weighted ×${OTHER_T20_WEIGHT}`;
      const basis = `${win} (w.matches ${x.wm.toFixed(1)}): avg ${x.avg.toFixed(1)}, balls/dismissal ${x.bpd.toFixed(1)}, SR ${x.sr.toFixed(1)}, boundary% ${(x.bnd * 100).toFixed(1)}`;
      note("player", p.id, p.name, "r.tech", p.r.tech, srcR, basis);
      note("player", p.id, p.name, "r.power", p.r.power, srcR, basis);
      const bb = p.bowl === "none" ? "does not bowl" : `${win}: wkts/ball ${x.wpb.toFixed(4)} (SR ${(1 / x.wpb).toFixed(1)}), econ ${x.eco.toFixed(2)}, dot% ${(x.dot * 100).toFixed(1)}`;
      note("player", p.id, p.name, "r.skill", p.r.skill, srcR, bb);
      note("player", p.id, p.name, "r.control", p.r.control, srcR, bb);
      note("player", p.id, p.name, "r.field", p.r.field, srcR, `${p.role === "WK" ? "catches+stumpings+run-outs" : "catches+run-outs"} per match (shrunk) ${fieldRate[i].toFixed(3)}`);
    });

    /* ---------- dataset ---------- */
    const dataset: LeagueDataset = {
      league: { name: "Indian Premier League 2026", shortName: "IPL", tagline: "IPL 2026 squads. Data: Cricsheet (ODC-By 1.0), Wikidata (CC0), Wikipedia (CC BY-SA 4.0). Ratings computed by PlayNexus." },
      awards: { runLeader: { name: "Orange Cap", colour: "#FF8A1F" }, wicketLeader: { name: "Purple Cap", colour: "#8B5CF6" }, mvp: { name: "Most Valuable Player" }, emerging: { name: "Emerging Player" } },
      teams,
      players: out.map(({ cs: _cs, evidence: _e, ...p }) => p),
    };
    note("league", "league", "league", "name", dataset.league.name, "playnexus-entry", "as specified by the product owner");
    note("league", "league", "league", "tagline", dataset.league.tagline, "playnexus-entry", "data attribution line");
    const v = validateDataset(dataset);

    /* ---------- outputs ---------- */
    const unverified = prov.filter((x) => x.unverified);
    const playerFields = prov.filter((x) => x.entity === "player");
    const bySource = (rows: Prov[]) => Object.fromEntries([...new Set(rows.map((r) => r.source))].sort().map((s) => [s, `${((100 * rows.filter((r) => r.source === s).length) / rows.length).toFixed(1)}%`]));
    const coreFields = ["name", "teamId", "role", "bat", "bowl", "arm", "nation", "overseas", "dateOfBirth", "age", "r.tech", "r.skill"];
    const perField = Object.fromEntries(coreFields.map((f) => { const rows = playerFields.filter((r) => r.field === f); return [f, { ...bySource(rows), verified: `${((100 * rows.filter((r) => !r.unverified).length) / Math.max(1, rows.length)).toFixed(1)}%` }]; }));
    await writeFile(join(OUT_DIR, "ipl-2026.json"), `${JSON.stringify(dataset, null, 2)}\n`);
    const header = "entity,id,name,field,value,source,unverified,note";
    await writeFile(join(OUT_DIR, "provenance.csv"), [header, ...prov.map((r) => [r.entity, r.id, r.name, r.field, r.value, r.source, r.unverified ? "yes" : "", r.note].map((c) => csvCell(String(c))).join(","))].join("\n") + "\n");

    const dist = (k: keyof Ratings, filter: (p: Player) => boolean = () => true) => {
      const xs = sortedVals(dataset.players.filter(filter).map((p) => p.r[k]));
      return xs.length ? { n: xs.length, min: xs[0], p25: xs[Math.floor(xs.length * 0.25)], median: xs[Math.floor(xs.length / 2)], p75: xs[Math.floor(xs.length * 0.75)], max: xs[xs.length - 1] } : null;
    };
    const ratingDist = { tech: dist("tech"), power: dist("power"), skill: dist("skill", (p) => p.bowl !== "none"), control: dist("control", (p) => p.bowl !== "none"), field: dist("field") };
    const teamSummary = teams.map((t) => {
      const sq = out.filter((p) => p.teamId === t.id);
      const rows = squadRows.get(t.name)!;
      return { team: t.name, short: t.short, squad: sq.length, listedOnWikipedia: rows.length, listedActive: rows.filter((r) => !r.withdrawn).length, withIplData: sq.filter((p) => p.evidence === "ipl").length, withT20DataOnly: sq.filter((p) => p.evidence === "t20").length, priorsOnly: sq.filter((p) => p.evidence === "none").length, overseas: sq.filter((p) => p.overseas).length, wk: sq.filter((p) => p.role === "WK").length, bowlOptions: sq.filter((p) => (p.role === "BOWL" || p.role === "AR") && p.bowl !== "none").length, colours: t.colors, ground: t.ground, city: t.city, style: t.style };
    });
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

    const wpRevisions = [...meta.pages.values(), ...players.pages.values()].filter((p) => !p.missing).map((p) => ({ title: p.title, revid: p.revid, timestamp: p.timestamp }));
    const report = {
      builtAt: new Date().toISOString(),
      draftName: DRAFT_NAME,
      sources: {
        register: { path: reg.path.replace(API_ROOT + "/", ""), sha256: reg.sha },
        wikidataFiles: [...wdFiles, wdTeams.file].map((f) => f.replace(API_ROOT + "/", "")),
        wikipediaFiles: [...meta.files, ...players.files].map((f) => f.replace(API_ROOT + "/", "")),
        wikipediaRevisions: wpRevisions.length,
        cricsheetT20: t20.files, cricsheetInternationals: intl.files,
      },
      validation: { ok: v.ok, errors: v.errors, warnings: v.warnings },
      teams: teamSummary,
      players: dataset.players.length,
      evidence: { ipl: out.filter((p) => p.evidence === "ipl").length, t20Only: out.filter((p) => p.evidence === "t20").length, none: out.filter((p) => p.evidence === "none").length },
      excluded,
      matchIssues,
      squadMembersWithoutCricsheetId: chosen.filter((m) => !m.cs).map((m) => `${m.team}: ${m.row.label} (${m.matchNote})`),
      nationalityDisagreements: intlMismatch,
      phaseUsageUnmatchedBalls: unmatched,
      sourceShare: { allPlayerFields: bySource(playerFields), byField: perField },
      unverifiedCount: unverified.length,
      unverifiedByField: Object.fromEntries([...new Set(unverified.map((u) => u.field))].map((f) => [f, unverified.filter((u) => u.field === f).length])),
      ratingDistribution: ratingDist,
      conservativePriors: priorsUsed,
      topBatters: topBat,
      topBowlers: topBowl,
      priors: { avg: Object.fromEntries(pAvg), sr: Object.fromEntries([...pRpb].map(([k, x]) => [k, round1(x * 100)])), wpb: Object.fromEntries(pWpb), eco: Object.fromEntries([...pEco].map(([k, x]) => [k, round1(x * 6)])) },
      calibration,
    };
    await writeFile(join(OUT_DIR, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
    await writeFile(join(OUT_DIR, "unverified.csv"), [header, ...unverified.map((r) => [r.entity, r.id, r.name, r.field, r.value, r.source, "yes", r.note].map((c) => csvCell(String(c))).join(","))].join("\n") + "\n");
    await writeFile(join(OUT_DIR, "wikipedia-revisions.csv"), ["title,revid,timestamp,url", ...wpRevisions.map((r) => [r.title, r.revid, r.timestamp, wikiUrl(r)].map((c) => csvCell(String(c))).join(","))].join("\n") + "\n");

    console.log(JSON.stringify({ ...report, sources: { ...report.sources, wikidataFiles: report.sources.wikidataFiles.length, wikipediaFiles: report.sources.wikipediaFiles.length } }, null, 2));
    if (!v.ok) {
      console.error(`Dataset is INVALID (${v.errors.length} errors) – not saved.`);
      process.exitCode = 1;
      return;
    }

    /* ---------- save DRAFT (never publish) ---------- */
    if (NO_SAVE) { console.log("--no-save: DB draft not touched."); return; }
    await saveDraft(prisma, v.data, notesText(report.sources.register.sha256, wpRevisions.length));
  } finally {
    await prisma.$disconnect();
  }
}

function notesText(registerSha: string, revisions: number) {
  return [
    `${NOTES_MARKER}.`,
    "DRAFT – not published. Real IPL team and player names: the site admin stated (2026-12-09) that Emizentech holds legal clearance; publishing remains the admin's decision.",
    "Sources: Cricsheet IPL ball-by-ball, people register and men's T20/ODI archives (cricsheet.org, ODC-By 1.0) for teams, grounds, Cricsheet ids, roles, nationality cross-checks and all ratings;",
    `register sha256 ${registerSha.slice(0, 12)};`,
    "Wikidata (CC0) for names, dates of birth, nationality, playing hand / position, team short names and home venues;",
    `English Wikipedia (CC BY-SA 4.0; ${revisions} article revisions, listed in apps/api/data/ipl-dataset/wikipedia-revisions.csv) for full 2026 squads, batting/bowling styles, birth dates, nationality, roles, team colours and short codes.`,
    "No logos, crests, photos or sponsor marks. Per-field provenance and the review list: apps/api/data/ipl-dataset/provenance.csv and unverified.csv.",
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
  // Every dataset row that is not our own draft must stay untouched (checked after saving).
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
