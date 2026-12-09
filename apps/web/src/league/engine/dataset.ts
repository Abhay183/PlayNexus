/**
 * League datasets (MIRRORED – see types.ts): the admin-editable league name, award names, teams and
 * squads. ONE validator shared by the admin UI preview and the server, so both always agree.
 *
 * A dataset is versioned on the server (DRAFT → PUBLISHED → ARCHIVED). Published versions are
 * immutable and every season stores the id of the version it was created with.
 */
import { DEFAULT_ROSTER } from "./data";
import { feasibleXI, isBowlingOption, MAX_OVERSEAS, MIN_BOWLING_OPTIONS, XI_SIZE } from "./rules";
import type { BowlType, Hand, Player, Ratings, Role, Roster, Team } from "./types";

export interface LeagueInfo {
  name: string;
  shortName: string;
  tagline: string;
}
export interface CapAward {
  name: string;
  /** #RRGGBB – tints the cap icon. */
  colour: string;
}
export interface DatasetAwards {
  runLeader: CapAward;
  wicketLeader: CapAward;
  mvp: { name: string };
  emerging: { name: string };
}
export interface LeagueDataset {
  league: LeagueInfo;
  awards: DatasetAwards;
  teams: Team[];
  players: Player[];
}

export const DEFAULT_DATASET_NAME = "Nexus Premier League (original)";
export const DEFAULT_LEAGUE: LeagueInfo = {
  name: "Nexus Premier League",
  shortName: "NPL",
  tagline: "An original PlayNexus T20 league – fictional teams and players.",
};
export const DEFAULT_AWARDS: DatasetAwards = {
  runLeader: { name: "Run Leader Cap", colour: "#FF8A1F" },
  wicketLeader: { name: "Wicket Leader Cap", colour: "#8B5CF6" },
  mvp: { name: "Most Valuable Player" },
  emerging: { name: "Emerging Player" },
};

export const DATASET_LIMITS = {
  minTeams: 4,
  maxTeams: 12,
  minSquad: 15,
  maxSquad: 25,
  /** Max JSON / CSV upload size accepted by the API and the admin import. */
  maxBytes: 1_000_000,
  ratingMin: 1,
  ratingMax: 100,
  ageMin: 15,
  ageMax: 50,
} as const;

export const ROLES: readonly Role[] = ["BAT", "BOWL", "AR", "WK"];
export const HANDS: readonly Hand[] = ["R", "L"];
export const BOWL_TYPES: readonly BowlType[] = ["fast", "medium", "off", "leg", "orthodox", "wrist", "none"];
export const RATING_KEYS: readonly (keyof Ratings)[] = ["tech", "power", "skill", "control", "field"];

const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T;

/** The built-in fictional dataset (version 1). Returns a fresh copy. */
export function defaultDataset(): LeagueDataset {
  return clone({ league: DEFAULT_LEAGUE, awards: DEFAULT_AWARDS, teams: DEFAULT_ROSTER.teams, players: DEFAULT_ROSTER.players });
}

/** The engine roster (teams + players) of a dataset. */
export function datasetRoster(ds: LeagueDataset): Roster {
  return { teams: ds.teams, players: ds.players };
}

/** Last word of a name, used as the scorecard / commentary surname when none is given. */
export function surnameOf(name: string): string {
  const t = name.trim();
  return t.slice(t.lastIndexOf(" ") + 1);
}

/** "Some Team Name" → "some-team-name" (ids are lowercase slugs). */
export function slugify(s: string): string {
  return s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

/* ------------------------------ validation ------------------------------ */

export interface DatasetIssue {
  /** JSON-ish path, e.g. "teams[2].short" or "players[17].r.skill". */
  path: string;
  message: string;
}
export type DatasetValidation =
  | { ok: true; data: LeagueDataset; errors: DatasetIssue[]; warnings: DatasetIssue[] }
  | { ok: false; data: null; errors: DatasetIssue[]; warnings: DatasetIssue[] };

const HEX = /^#[0-9A-Fa-f]{6}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SHORT_CODE = /^[A-Z0-9]{2,4}$/;
const NATION = /^[A-Z]{2,4}$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001F\u007F]/;
/** Hard caps so a hostile upload can't make the validator loop for long. */
const MAX_TEAM_ENTRIES = 40;
const MAX_PLAYER_ENTRIES = 1000;

class Issues {
  errors: DatasetIssue[] = [];
  warnings: DatasetIssue[] = [];
  err(path: string, message: string) {
    if (this.errors.length < 300) this.errors.push({ path, message });
  }
  warn(path: string, message: string) {
    if (this.warnings.length < 100) this.warnings.push({ path, message });
  }
}

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x);

function str(is: Issues, o: Record<string, unknown>, key: string, path: string, label: string, min: number, max: number, def?: string): string {
  const v = o[key];
  if ((v === undefined || v === null || v === "") && def !== undefined) return def;
  if (typeof v !== "string") {
    is.err(`${path}.${key}`, `${label} is required`);
    return "";
  }
  const t = v.trim();
  if (CONTROL.test(t)) is.err(`${path}.${key}`, `${label} contains line breaks or control characters`);
  else if (t.length < min || t.length > max) is.err(`${path}.${key}`, min > 0 && t.length < min ? `${label} must be ${min}–${max} characters` : `${label} must be at most ${max} characters`);
  return t;
}

function colour(is: Issues, o: Record<string, unknown>, key: string, path: string, label: string): string {
  const v = o[key];
  if (typeof v !== "string" || !HEX.test(v.trim())) {
    is.err(`${path}.${key}`, `${label} must be a hex colour like #1A2B3C`);
    return "#000000";
  }
  return v.trim().toUpperCase();
}

function int(is: Issues, v: unknown, path: string, label: string, min: number, max: number): number {
  const n = typeof v === "string" && /^-?\d+$/.test(v.trim()) ? Number(v) : v;
  if (typeof n !== "number" || !Number.isInteger(n) || n < min || n > max) {
    is.err(path, `${label} must be a whole number from ${min} to ${max}`);
    return min;
  }
  return n;
}

function oneOf<T extends string>(is: Issues, v: unknown, allowed: readonly T[], path: string, label: string): T {
  if (typeof v === "string" && (allowed as readonly string[]).includes(v)) return v as T;
  is.err(path, `${label} must be one of ${allowed.join(", ")}`);
  return allowed[0];
}

function bool(is: Issues, v: unknown, path: string, label: string): boolean {
  if (typeof v === "boolean") return v;
  is.err(path, `${label} must be true or false`);
  return false;
}

/**
 * Validates and normalises a dataset (trims strings, upper-cases short codes / colours, fills
 * optional fields: player short name = surname, bowling arm = L for left-arm spin types else R,
 * nation/motto/style = ""). Unknown fields are dropped. Returns per-field errors (blocking) and
 * warnings (allowed, shown to the admin).
 */
export function validateDataset(raw: unknown): DatasetValidation {
  const is = new Issues();
  if (!isObj(raw)) {
    is.err("", "The dataset must be a JSON object with league, awards, teams and players");
    return { ok: false, data: null, errors: is.errors, warnings: is.warnings };
  }

  // League + awards.
  const lg = isObj(raw.league) ? raw.league : {};
  if (!isObj(raw.league)) is.err("league", "League details are missing");
  const league: LeagueInfo = {
    name: str(is, lg, "name", "league", "League name", 3, 60),
    shortName: str(is, lg, "shortName", "league", "League short name", 2, 8),
    tagline: str(is, lg, "tagline", "league", "Tagline", 0, 140, ""),
  };
  const aw = isObj(raw.awards) ? raw.awards : {};
  if (!isObj(raw.awards)) is.err("awards", "Award names are missing");
  const sub = (k: string) => (isObj(aw[k]) ? (aw[k] as Record<string, unknown>) : {});
  const awards: DatasetAwards = {
    runLeader: { name: str(is, sub("runLeader"), "name", "awards.runLeader", "Run leader award name", 3, 40), colour: colour(is, sub("runLeader"), "colour", "awards.runLeader", "Run leader award colour") },
    wicketLeader: { name: str(is, sub("wicketLeader"), "name", "awards.wicketLeader", "Wicket leader award name", 3, 40), colour: colour(is, sub("wicketLeader"), "colour", "awards.wicketLeader", "Wicket leader award colour") },
    mvp: { name: str(is, sub("mvp"), "name", "awards.mvp", "MVP award name", 3, 40) },
    emerging: { name: str(is, sub("emerging"), "name", "awards.emerging", "Emerging player award name", 3, 40) },
  };
  const awardNames = [awards.runLeader.name, awards.wicketLeader.name, awards.mvp.name, awards.emerging.name].map((n) => n.toLowerCase());
  if (new Set(awardNames).size !== awardNames.length) is.err("awards", "Each award needs a different name");

  // Teams.
  const teams: Team[] = [];
  if (!Array.isArray(raw.teams)) is.err("teams", "Teams must be a list");
  else if (raw.teams.length > MAX_TEAM_ENTRIES) is.err("teams", `Too many teams (${raw.teams.length}); the maximum is ${DATASET_LIMITS.maxTeams}`);
  else {
    if (raw.teams.length < DATASET_LIMITS.minTeams || raw.teams.length > DATASET_LIMITS.maxTeams) {
      is.err("teams", `A league needs ${DATASET_LIMITS.minTeams}–${DATASET_LIMITS.maxTeams} teams (found ${raw.teams.length})`);
    }
    raw.teams.forEach((t, i) => {
      const path = `teams[${i}]`;
      if (!isObj(t)) return is.err(path, `Team ${i + 1} is not an object`);
      const id = typeof t.id === "string" ? t.id.trim() : "";
      const label = `Team ${i + 1}${typeof t.name === "string" && t.name.trim() ? ` (${t.name.trim().slice(0, 40)})` : ""}`;
      if (!SLUG.test(id) || id.length < 2 || id.length > 24) is.err(`${path}.id`, `${label}: id must be 2–24 lowercase letters, digits and dashes (e.g. "harbour-hawks")`);
      const colors = isObj(t.colors) ? t.colors : {};
      const team: Team = {
        id,
        name: str(is, t, "name", path, `${label}: name`, 3, 40),
        short: (typeof t.short === "string" ? t.short.trim().toUpperCase() : ""),
        city: str(is, t, "city", path, `${label}: city`, 2, 40),
        colors: { primary: colour(is, colors, "primary", `${path}.colors`, `${label}: primary colour`), secondary: colour(is, colors, "secondary", `${path}.colors`, `${label}: secondary colour`), accent: colour(is, colors, "accent", `${path}.colors`, `${label}: accent colour`) },
        motto: str(is, t, "motto", path, `${label}: motto`, 0, 80, ""),
        ground: str(is, t, "ground", path, `${label}: ground`, 3, 60),
        style: str(is, t, "style", path, `${label}: description`, 0, 140, ""),
      };
      if (!SHORT_CODE.test(team.short)) is.err(`${path}.short`, `${label}: short code must be 2–4 letters or digits (e.g. "HBH")`);
      teams.push(team);
    });
    const dup = (key: (t: Team) => string, field: string, what: string) => {
      const seen = new Map<string, number>();
      teams.forEach((t, i) => {
        const k = key(t);
        if (!k) return;
        if (seen.has(k)) is.err(`teams[${i}].${field}`, `Team ${i + 1}: ${what} "${k}" is already used by team ${seen.get(k)! + 1}`);
        else seen.set(k, i);
      });
    };
    dup((t) => t.id, "id", "id");
    dup((t) => t.short, "short", "short code");
    dup((t) => t.name.toLowerCase(), "name", "name");
  }
  const teamIds = new Set(teams.map((t) => t.id));

  // Players.
  const players: Player[] = [];
  if (!Array.isArray(raw.players)) is.err("players", "Players must be a list");
  else if (raw.players.length > MAX_PLAYER_ENTRIES) is.err("players", `Too many players (${raw.players.length}); at most ${DATASET_LIMITS.maxTeams * DATASET_LIMITS.maxSquad} are possible`);
  else {
    raw.players.forEach((p, i) => {
      const path = `players[${i}]`;
      if (!isObj(p)) return is.err(path, `Player ${i + 1} is not an object`);
      const label = `Player ${i + 1}${typeof p.name === "string" && p.name.trim() ? ` (${p.name.trim().slice(0, 40)})` : ""}`;
      const id = typeof p.id === "string" ? p.id.trim() : "";
      if (!SLUG.test(id) || id.length < 2 || id.length > 48) is.err(`${path}.id`, `${label}: id must be 2–48 lowercase letters, digits and dashes`);
      const teamId = typeof p.teamId === "string" ? p.teamId.trim() : "";
      if (!teamIds.has(teamId)) is.err(`${path}.teamId`, `${label}: team "${teamId}" doesn't exist`);
      const name = str(is, p, "name", path, `${label}: name`, 3, 40);
      const role = oneOf(is, p.role, ROLES, `${path}.role`, `${label}: role`);
      const bowl = oneOf(is, p.bowl, BOWL_TYPES, `${path}.bowl`, `${label}: bowling type`);
      const arm = p.arm === undefined || p.arm === null || p.arm === "" ? (bowl === "orthodox" || bowl === "wrist" ? "L" : "R") : oneOf(is, p.arm, HANDS, `${path}.arm`, `${label}: bowling arm`);
      const nation = p.nation === undefined || p.nation === null || p.nation === "" ? "" : typeof p.nation === "string" ? p.nation.trim().toUpperCase() : "?";
      if (nation && !NATION.test(nation)) is.err(`${path}.nation`, `${label}: nation must be a 2–4 letter code (e.g. "IND") or empty`);
      const r = isObj(p.r) ? p.r : {};
      const ratings = {} as Ratings;
      for (const k of RATING_KEYS) {
        // Bowling ratings may be 0 for players who don't bowl; everything else is 1–100.
        const min = (k === "skill" || k === "control") && bowl === "none" ? 0 : DATASET_LIMITS.ratingMin;
        ratings[k] = int(is, r[k], `${path}.r.${k}`, `${label}: ${k} rating`, min, DATASET_LIMITS.ratingMax);
      }
      const player: Player = {
        id, teamId, name,
        short: str(is, p, "short", path, `${label}: short name`, 2, 24, surnameOf(name)),
        role,
        bat: oneOf(is, p.bat, HANDS, `${path}.bat`, `${label}: batting hand`),
        bowl, arm, overseas: bool(is, p.overseas, `${path}.overseas`, `${label}: overseas`), nation,
        age: int(is, p.age, `${path}.age`, `${label}: age`, DATASET_LIMITS.ageMin, DATASET_LIMITS.ageMax),
        r: ratings,
      };
      if ((role === "BOWL" || role === "AR") && bowl === "none") is.err(`${path}.bowl`, `${label}: a ${role === "BOWL" ? "bowler" : "all-rounder"} needs a bowling type`);
      if ((bowl === "orthodox" || bowl === "wrist") && arm !== "L") is.warn(`${path}.arm`, `${label}: ${bowl} spin is normally bowled left-arm`);
      players.push(player);
    });
    const seen = new Map<string, number>();
    players.forEach((p, i) => {
      if (!p.id) return;
      if (seen.has(p.id)) is.err(`players[${i}].id`, `Player ${i + 1} (${p.name}): id "${p.id}" is already used by player ${seen.get(p.id)! + 1}`);
      else seen.set(p.id, i);
    });
    const teamOfId = new Set(teams.map((t) => t.id));
    players.forEach((p, i) => {
      if (teamOfId.has(p.id)) is.err(`players[${i}].id`, `Player ${i + 1} (${p.name}): id "${p.id}" clashes with a team id`);
    });
  }

  // Squads.
  for (const [ti, t] of teams.entries()) {
    if (!t.id) continue;
    const squad = players.filter((p) => p.teamId === t.id);
    const label = `${t.name || t.id}`;
    if (squad.length < DATASET_LIMITS.minSquad || squad.length > DATASET_LIMITS.maxSquad) {
      is.err(`teams[${ti}]`, `${label}: squad must have ${DATASET_LIMITS.minSquad}–${DATASET_LIMITS.maxSquad} players (has ${squad.length})`);
    }
    if (!feasibleXI(squad)) {
      const domestic = squad.filter((p) => !p.overseas).length;
      const os = squad.length - domestic;
      const reasons: string[] = [];
      if (!squad.some((p) => p.role === "WK")) reasons.push("no wicket-keeper");
      if (squad.filter(isBowlingOption).length < MIN_BOWLING_OPTIONS) reasons.push(`fewer than ${MIN_BOWLING_OPTIONS} bowling options (bowlers / all-rounders with a bowling type)`);
      if (domestic + Math.min(MAX_OVERSEAS, os) < XI_SIZE) reasons.push(`not enough non-overseas players (max ${MAX_OVERSEAS} overseas in an XI)`);
      if (!reasons.length) reasons.push(`the ${MIN_BOWLING_OPTIONS} bowling options and keeper need more than ${MAX_OVERSEAS} overseas players`);
      is.err(`teams[${ti}]`, `${label}: can't field a legal XI – ${reasons.join("; ")}`);
    }
    const shorts = new Map<string, string>();
    for (const p of squad) {
      const k = p.short.toLowerCase();
      if (shorts.has(k)) is.err(`players[${players.indexOf(p)}].short`, `${label}: two players use the short name "${p.short}" (${shorts.get(k)} and ${p.name}) – scorecards would be ambiguous`);
      else shorts.set(k, p.name);
    }
  }
  const leagueShort = new Map<string, string>();
  for (const p of players) {
    const k = p.short.toLowerCase();
    const prev = leagueShort.get(k);
    if (prev && prev !== p.teamId) is.warn(`players[${players.indexOf(p)}].short`, `Short name "${p.short}" is used in more than one team – fine, but commentary may be less clear`);
    leagueShort.set(k, p.teamId);
  }

  if (is.errors.length) return { ok: false, data: null, errors: is.errors, warnings: is.warnings };
  return { ok: true, data: { league, awards, teams, players }, errors: [], warnings: is.warnings };
}

/** Counts shown in the admin overview. */
export function datasetCounts(ds: Pick<LeagueDataset, "teams" | "players">) {
  return { teams: ds.teams.length, players: ds.players.length, overseas: ds.players.filter((p) => p.overseas).length };
}

/**
 * Shape-only coercion used for DRAFTS (which may be work in progress and fail validation): keeps
 * the LeagueDataset structure (strings, numbers, booleans), drops unknown fields and caps sizes.
 * Values are NOT checked here – run validateDataset for that (publishing requires it to pass).
 */
export function coerceDataset(raw: unknown): LeagueDataset {
  const o = isObj(raw) ? raw : {};
  const s = (v: unknown, max = 200) => (typeof v === "string" ? v.slice(0, max) : typeof v === "number" ? String(v) : "");
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && /^\s*-?\d+(\.\d+)?\s*$/.test(v) ? Number(v) : 0);
  const sub = (x: unknown, k: string) => (isObj(x) && isObj(x[k]) ? (x[k] as Record<string, unknown>) : {});
  const lg = sub(o, "league");
  return {
    league: { name: s(lg.name), shortName: s(lg.shortName), tagline: s(lg.tagline, 300) },
    awards: {
      runLeader: { name: s(sub(o.awards, "runLeader").name), colour: s(sub(o.awards, "runLeader").colour, 20) },
      wicketLeader: { name: s(sub(o.awards, "wicketLeader").name), colour: s(sub(o.awards, "wicketLeader").colour, 20) },
      mvp: { name: s(sub(o.awards, "mvp").name) },
      emerging: { name: s(sub(o.awards, "emerging").name) },
    },
    teams: (Array.isArray(o.teams) ? o.teams.slice(0, MAX_TEAM_ENTRIES) : []).map((x) => {
      const t = isObj(x) ? x : {};
      const c = sub(t, "colors");
      return { id: s(t.id, 60), name: s(t.name), short: s(t.short, 10), city: s(t.city), colors: { primary: s(c.primary, 20), secondary: s(c.secondary, 20), accent: s(c.accent, 20) }, motto: s(t.motto, 300), ground: s(t.ground), style: s(t.style, 300) };
    }),
    players: (Array.isArray(o.players) ? o.players.slice(0, MAX_PLAYER_ENTRIES) : []).map((x) => {
      const p = isObj(x) ? x : {};
      const r = sub(p, "r");
      return {
        id: s(p.id, 60), teamId: s(p.teamId, 60), name: s(p.name), short: s(p.short), role: s(p.role, 10) as Role, bat: s(p.bat, 4) as Hand,
        bowl: s(p.bowl, 12) as BowlType, arm: s(p.arm, 4) as Hand, overseas: p.overseas === true, nation: s(p.nation, 10), age: n(p.age),
        r: { tech: n(r.tech), power: n(r.power), skill: n(r.skill), control: n(r.control), field: n(r.field) },
      };
    }),
  };
}
