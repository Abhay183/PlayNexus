/**
 * CSV import / export for league datasets (MIRRORED – see types.ts).
 *
 * Three files (all UTF-8, comma-separated, first row = header, RFC 4180 quoting):
 *   teams.csv   – id,name,short,city,primary,secondary,accent,motto,ground,style
 *   players.csv – id,teamId,name,short,role,bat,bowl,arm,overseas,nation,age,tech,power,skill,control,field
 *   league.csv  – key,value  (optional on import; keys listed in LEAGUE_KEYS)
 *
 * Export guards against spreadsheet formula injection: a cell starting with = + - @ (or a tab /
 * carriage return) is prefixed with an apostrophe. Import removes exactly that apostrophe again,
 * so export → import round-trips to an identical dataset.
 */
import type { DatasetAwards, DatasetIssue, LeagueDataset, LeagueInfo } from "./dataset";

export const TEAM_COLUMNS = ["id", "name", "short", "city", "primary", "secondary", "accent", "motto", "ground", "style"] as const;
export const PLAYER_COLUMNS = ["id", "teamId", "name", "short", "role", "bat", "bowl", "arm", "overseas", "nation", "age", "tech", "power", "skill", "control", "field"] as const;
export const LEAGUE_KEYS = [
  "league.name", "league.shortName", "league.tagline",
  "awards.runLeader.name", "awards.runLeader.colour", "awards.wicketLeader.name", "awards.wicketLeader.colour",
  "awards.mvp.name", "awards.emerging.name",
] as const;
const REQUIRED_TEAM = ["id", "name", "short", "city", "primary", "secondary", "accent", "ground"];
const REQUIRED_PLAYER = ["id", "teamId", "name", "role", "bat", "bowl", "overseas", "age", "tech", "power", "skill", "control", "field"];
const MAX_ROWS = 2000;

const RISKY = /^[=+\-@\t\r]/;

/** Escapes one cell: formula-injection guard, then RFC 4180 quoting when needed. */
export function csvCell(v: string | number | boolean): string {
  let s = String(v);
  if (RISKY.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: readonly (readonly (string | number | boolean)[])[]): string {
  return rows.map((r) => r.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

/** Reverses the export guard: "'=x" → "=x" (only when the apostrophe protects a risky character). */
export function unguardCell(s: string): string {
  return s.length > 1 && s[0] === "'" && RISKY.test(s.slice(1)) ? s.slice(1) : s;
}

/** Strict RFC 4180 parser. Throws Error with a line number on malformed input. Strips a UTF-8 BOM. */
export function parseCsv(text: string): string[][] {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let i = 0, line = 1, quoted = false, wasQuoted = false;
  const endCell = () => { row.push(cell); cell = ""; wasQuoted = false; };
  const endRow = () => {
    endCell();
    if (!(row.length === 1 && row[0] === "")) rows.push(row);
    if (rows.length > MAX_ROWS) throw new Error(`Too many rows (max ${MAX_ROWS})`);
    row = [];
  };
  while (i < src.length) {
    const c = src[i];
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') { cell += '"'; i += 2; continue; }
        quoted = false; i++;
        const n = src[i];
        if (n !== undefined && n !== "," && n !== "\n" && n !== "\r") throw new Error(`Line ${line}: unexpected character after a closing quote`);
        continue;
      }
      if (c === "\n") line++;
      cell += c; i++;
      continue;
    }
    if (c === '"') {
      if (cell !== "" || wasQuoted) throw new Error(`Line ${line}: a quote can only start a field`);
      quoted = true; wasQuoted = true; i++;
      continue;
    }
    if (c === ",") { endCell(); i++; continue; }
    if (c === "\r" || c === "\n") {
      endRow();
      if (c === "\r" && src[i + 1] === "\n") i++;
      i++; line++;
      continue;
    }
    cell += c; i++;
  }
  if (quoted) throw new Error(`Line ${line}: a quoted field is never closed`);
  if (cell !== "" || row.length) endRow();
  return rows;
}

/* ------------------------------ export ------------------------------ */

export interface DatasetCsv { teams: string; players: string; league: string }

export function datasetToCsv(ds: LeagueDataset): DatasetCsv {
  const teams = toCsv([
    [...TEAM_COLUMNS],
    ...ds.teams.map((t) => [t.id, t.name, t.short, t.city, t.colors.primary, t.colors.secondary, t.colors.accent, t.motto, t.ground, t.style]),
  ]);
  const players = toCsv([
    [...PLAYER_COLUMNS],
    ...ds.players.map((p) => [p.id, p.teamId, p.name, p.short, p.role, p.bat, p.bowl, p.arm, p.overseas ? "yes" : "no", p.nation, p.age, p.r.tech, p.r.power, p.r.skill, p.r.control, p.r.field]),
  ]);
  const a = ds.awards;
  const values: Record<(typeof LEAGUE_KEYS)[number], string> = {
    "league.name": ds.league.name, "league.shortName": ds.league.shortName, "league.tagline": ds.league.tagline,
    "awards.runLeader.name": a.runLeader.name, "awards.runLeader.colour": a.runLeader.colour,
    "awards.wicketLeader.name": a.wicketLeader.name, "awards.wicketLeader.colour": a.wicketLeader.colour,
    "awards.mvp.name": a.mvp.name, "awards.emerging.name": a.emerging.name,
  };
  const league = toCsv([["key", "value"], ...LEAGUE_KEYS.map((k) => [k, values[k]])]);
  return { teams, players, league };
}

/** Header-only templates with one clearly fictional example row each. */
export function csvTemplates(): DatasetCsv {
  return {
    teams: toCsv([[...TEAM_COLUMNS], ["harbour-hawks", "Example Harbour Hawks", "EHH", "Example City", "#0EA5A4", "#1F2937", "#FB7185", "Short motto", "Example Ground", "One-line description"]]),
    players: toCsv([[...PLAYER_COLUMNS], ["harbour-hawks-sample", "harbour-hawks", "Sample Player", "Player", "AR", "R", "medium", "R", "no", "IND", 24, 60, 65, 62, 60, 70]]),
    league: toCsv([["key", "value"], ...LEAGUE_KEYS.map((k) => [k, ""])]),
  };
}

/* ------------------------------ import ------------------------------ */

export interface CsvImportResult {
  /** Raw dataset object to pass to validateDataset (null if the files couldn't be read at all). */
  raw: unknown | null;
  /** File-level problems (bad CSV, missing/unknown columns, unparseable cells). */
  errors: DatasetIssue[];
}

function table(name: string, text: string, columns: readonly string[], required: string[], errors: DatasetIssue[]): Record<string, string>[] | null {
  let rows: string[][];
  try {
    rows = parseCsv(text);
  } catch (e) {
    errors.push({ path: name, message: `${name}: ${(e as Error).message}` });
    return null;
  }
  if (!rows.length) {
    errors.push({ path: name, message: `${name} is empty` });
    return null;
  }
  const header = rows[0].map((h) => h.trim());
  const unknown = header.filter((h) => !columns.includes(h));
  const missing = required.filter((h) => !header.includes(h));
  if (new Set(header).size !== header.length) errors.push({ path: name, message: `${name}: a column appears twice in the header` });
  if (unknown.length) errors.push({ path: name, message: `${name}: unknown column${unknown.length > 1 ? "s" : ""} ${unknown.map((u) => `"${u}"`).join(", ")} (expected ${columns.join(",")})` });
  if (missing.length) errors.push({ path: name, message: `${name}: missing column${missing.length > 1 ? "s" : ""} ${missing.join(", ")}` });
  if (unknown.length || missing.length) return null;
  const out: Record<string, string>[] = [];
  rows.slice(1).forEach((r, i) => {
    if (r.length !== header.length) {
      errors.push({ path: `${name} row ${i + 2}`, message: `${name} row ${i + 2}: has ${r.length} cells, the header has ${header.length}` });
      return;
    }
    out.push(Object.fromEntries(header.map((h, j) => [h, unguardCell(r[j])])));
  });
  return out;
}

const YES = ["yes", "y", "true", "1"];
const NO = ["no", "n", "false", "0", ""];

/**
 * Builds a raw dataset from CSV text. league.csv is optional: missing keys fall back to `base`
 * (normally the currently published dataset). The result still has to pass validateDataset.
 */
export function datasetFromCsv(files: { teams: string; players: string; league?: string | null }, base: { league: LeagueInfo; awards: DatasetAwards }): CsvImportResult {
  const errors: DatasetIssue[] = [];
  const teamRows = table("teams.csv", files.teams, TEAM_COLUMNS, REQUIRED_TEAM, errors);
  const playerRows = table("players.csv", files.players, PLAYER_COLUMNS, REQUIRED_PLAYER, errors);
  const settings = new Map<string, string>();
  if (files.league && files.league.trim()) {
    const rows = table("league.csv", files.league, ["key", "value"], ["key", "value"], errors);
    for (const [i, r] of (rows ?? []).entries()) {
      if (!(LEAGUE_KEYS as readonly string[]).includes(r.key)) errors.push({ path: `league.csv row ${i + 2}`, message: `league.csv row ${i + 2}: unknown key "${r.key}"` });
      else if (r.value.trim() !== "") settings.set(r.key, r.value);
    }
  }
  if (!teamRows || !playerRows) return { raw: null, errors };
  const s = (k: (typeof LEAGUE_KEYS)[number], d: string) => settings.get(k) ?? d;
  const b = base;
  const num = (v: string, where: string) => {
    if (!/^\s*-?\d+\s*$/.test(v)) errors.push({ path: where, message: `${where}: "${v}" is not a whole number` });
    return Number(v);
  };
  const raw = {
    league: { name: s("league.name", b.league.name), shortName: s("league.shortName", b.league.shortName), tagline: s("league.tagline", b.league.tagline) },
    awards: {
      runLeader: { name: s("awards.runLeader.name", b.awards.runLeader.name), colour: s("awards.runLeader.colour", b.awards.runLeader.colour) },
      wicketLeader: { name: s("awards.wicketLeader.name", b.awards.wicketLeader.name), colour: s("awards.wicketLeader.colour", b.awards.wicketLeader.colour) },
      mvp: { name: s("awards.mvp.name", b.awards.mvp.name) },
      emerging: { name: s("awards.emerging.name", b.awards.emerging.name) },
    },
    teams: teamRows.map((t) => ({
      id: t.id, name: t.name, short: t.short, city: t.city, colors: { primary: t.primary, secondary: t.secondary, accent: t.accent },
      motto: t.motto ?? "", ground: t.ground, style: t.style ?? "",
    })),
    players: playerRows.map((p, i) => {
      const where = (c: string) => `players.csv row ${i + 2}, column ${c}`;
      const os = (p.overseas ?? "").trim().toLowerCase();
      if (!YES.includes(os) && !NO.includes(os)) errors.push({ path: where("overseas"), message: `${where("overseas")}: use yes or no` });
      return {
        id: p.id, teamId: p.teamId, name: p.name, short: p.short ?? "", role: p.role.trim().toUpperCase(), bat: p.bat.trim().toUpperCase(),
        bowl: p.bowl.trim().toLowerCase(), arm: (p.arm ?? "").trim().toUpperCase(), overseas: YES.includes(os), nation: p.nation ?? "",
        age: num(p.age, where("age")),
        r: { tech: num(p.tech, where("tech")), power: num(p.power, where("power")), skill: num(p.skill, where("skill")), control: num(p.control, where("control")), field: num(p.field, where("field")) },
      };
    }),
  };
  return { raw, errors };
}
