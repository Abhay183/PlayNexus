/**
 * Cricsheet JSON (format 1.x) – hand-written schema validation.
 * Downloaded files are untrusted: we only ever JSON.parse them, then validate every field we read
 * (types, lengths, ranges, array sizes) before any of it reaches the database. Unknown fields are ignored.
 * Reference: https://cricsheet.org/format/json/
 */
export interface CsFielder { name?: string; substitute?: boolean }
export interface CsWicket { kind: string; player_out: string; fielders?: CsFielder[] }
export interface CsExtras { wides?: number; noballs?: number; byes?: number; legbyes?: number; penalty?: number }
export interface CsDelivery {
  batter: string; bowler: string; non_striker: string;
  runs: { batter: number; extras: number; total: number; non_boundary?: boolean };
  extras?: CsExtras; wickets?: CsWicket[];
}
export interface CsOver { over: number; deliveries: CsDelivery[] }
export interface CsInnings {
  team: string; overs: CsOver[]; super_over?: boolean;
  target?: { overs?: number; runs?: number; balls?: number };
  absent_hurt?: string[];
}
export interface CsOutcome {
  winner?: string; by?: { runs?: number; wickets?: number; innings?: number };
  result?: string; method?: string; eliminator?: string; bowl_out?: string;
}
export interface CsInfo {
  balls_per_over?: number; city?: string; dates: string[];
  event?: { name?: string; match_number?: number; stage?: string; group?: string };
  gender?: string; match_type?: string; outcome: CsOutcome; overs?: number;
  player_of_match?: string[]; players: Record<string, string[]>;
  registry: { people: Record<string, string> };
  season: string | number; teams: string[];
  toss?: { winner?: string; decision?: string }; venue: string;
}
export interface CsMatch { meta: { data_version: string; created?: string; revision?: number }; info: CsInfo; innings: CsInnings[] }

const MAX_NAME = 120;
const KEYS_EXTRAS = ["wides", "noballs", "byes", "legbyes", "penalty"] as const;

class V {
  errors: string[] = [];
  fail(path: string, msg: string) { if (this.errors.length < 20) this.errors.push(`${path}: ${msg}`); return false; }
  obj(v: unknown, path: string): v is Record<string, unknown> {
    return (v !== null && typeof v === "object" && !Array.isArray(v)) || this.fail(path, "expected object");
  }
  arr(v: unknown, path: string, max: number): v is unknown[] {
    if (!Array.isArray(v)) return this.fail(path, "expected array");
    return v.length <= max || this.fail(path, `more than ${max} items`);
  }
  str(v: unknown, path: string, max = MAX_NAME): v is string {
    if (typeof v !== "string" || !v.trim()) return this.fail(path, "expected non-empty string");
    if (v.length > max || /[\u0000-\u001f]/.test(v)) return this.fail(path, "string too long or has control characters");
    return true;
  }
  int(v: unknown, path: string, max: number): v is number {
    return (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max) || this.fail(path, `expected integer 0..${max}`);
  }
  num(v: unknown, path: string, max: number): v is number {
    return (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max) || this.fail(path, `expected number 0..${max}`);
  }
  optStr(v: unknown, path: string, max = MAX_NAME) { return v === undefined || this.str(v, path, max); }
  optInt(v: unknown, path: string, max: number) { return v === undefined || this.int(v, path, max); }
}

/** Validates the parts of a Cricsheet match we use. Returns typed data or a list of problems. */
export function validateCricsheet(raw: unknown): { ok: true; data: CsMatch } | { ok: false; errors: string[] } {
  const v = new V();
  if (!v.obj(raw, "$")) return { ok: false, errors: v.errors };
  const meta = raw.meta, info = raw.info, innings = raw.innings;
  if (v.obj(meta, "meta")) { v.str(meta.data_version, "meta.data_version", 20); v.optInt(meta.revision, "meta.revision", 10_000); }
  if (v.obj(info, "info")) {
    v.optInt(info.balls_per_over, "info.balls_per_over", 10);
    v.optStr(info.city, "info.city");
    if (v.arr(info.dates, "info.dates", 10)) {
      if (!info.dates.length) v.fail("info.dates", "empty");
      info.dates.forEach((d, i) => { if (typeof d !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(d)) v.fail(`info.dates[${i}]`, "expected YYYY-MM-DD"); });
    }
    if (info.event !== undefined && v.obj(info.event, "info.event")) {
      v.optStr(info.event.name, "info.event.name"); v.optInt(info.event.match_number, "info.event.match_number", 1000); v.optStr(info.event.stage, "info.event.stage", 60);
    }
    v.optInt(info.overs, "info.overs", 50);
    if (typeof info.season !== "string" && typeof info.season !== "number") v.fail("info.season", "expected string or number");
    else if (!/^\d{4}(\/\d{2})?$/.test(String(info.season))) v.fail("info.season", "unexpected format");
    if (v.arr(info.teams, "info.teams", 2)) { if (info.teams.length !== 2) v.fail("info.teams", "expected 2 teams"); info.teams.forEach((t, i) => v.str(t, `info.teams[${i}]`)); }
    v.str(info.venue, "info.venue", 200);
    if (info.toss !== undefined && v.obj(info.toss, "info.toss")) { v.optStr(info.toss.winner, "info.toss.winner"); v.optStr(info.toss.decision, "info.toss.decision", 20); }
    if (info.player_of_match !== undefined && v.arr(info.player_of_match, "info.player_of_match", 5)) info.player_of_match.forEach((p, i) => v.str(p, `info.player_of_match[${i}]`));
    if (v.obj(info.players, "info.players")) {
      const teams = Object.keys(info.players);
      if (teams.length > 2) v.fail("info.players", "more than 2 teams");
      for (const t of teams) { const list = info.players[t]; if (v.arr(list, `info.players.${t}`, 30)) list.forEach((p, i) => v.str(p, `info.players.${t}[${i}]`)); }
    }
    if (v.obj(info.registry, "info.registry") && v.obj(info.registry.people, "info.registry.people")) {
      const people = Object.entries(info.registry.people);
      if (people.length > 200) v.fail("info.registry.people", "too many people");
      for (const [name, id] of people) { v.str(name, "info.registry.people key"); if (typeof id !== "string" || !/^[0-9a-f]{8}$/.test(id)) v.fail(`info.registry.people.${name.slice(0, 40)}`, "expected 8-hex id"); }
    }
    if (v.obj(info.outcome, "info.outcome")) {
      const o = info.outcome;
      v.optStr(o.winner, "info.outcome.winner"); v.optStr(o.result, "info.outcome.result", 40); v.optStr(o.method, "info.outcome.method", 40); v.optStr(o.eliminator, "info.outcome.eliminator");
      if (o.by !== undefined && v.obj(o.by, "info.outcome.by")) { v.optInt(o.by.runs, "info.outcome.by.runs", 1000); v.optInt(o.by.wickets, "info.outcome.by.wickets", 10); }
    }
  }
  if (v.arr(innings, "innings", 12)) {
    innings.forEach((inn, ii) => {
      const p = `innings[${ii}]`;
      if (!v.obj(inn, p)) return;
      v.str(inn.team, `${p}.team`);
      if (inn.super_over !== undefined && typeof inn.super_over !== "boolean") v.fail(`${p}.super_over`, "expected boolean");
      if (inn.target !== undefined && v.obj(inn.target, `${p}.target`)) { if (inn.target.overs !== undefined) v.num(inn.target.overs, `${p}.target.overs`, 50); v.optInt(inn.target.runs, `${p}.target.runs`, 1000); v.optInt(inn.target.balls, `${p}.target.balls`, 300); }
      if (inn.absent_hurt !== undefined && v.arr(inn.absent_hurt, `${p}.absent_hurt`, 11)) inn.absent_hurt.forEach((n, i) => v.str(n, `${p}.absent_hurt[${i}]`));
      if (!v.arr(inn.overs, `${p}.overs`, 60)) return;
      inn.overs.forEach((ov, oi) => {
        const op = `${p}.overs[${oi}]`;
        if (!v.obj(ov, op)) return;
        v.int(ov.over, `${op}.over`, 60);
        if (!v.arr(ov.deliveries, `${op}.deliveries`, 40)) return;
        ov.deliveries.forEach((d, di) => {
          const dp = `${op}.deliveries[${di}]`;
          if (!v.obj(d, dp)) return;
          v.str(d.batter, `${dp}.batter`); v.str(d.bowler, `${dp}.bowler`); v.str(d.non_striker, `${dp}.non_striker`);
          if (v.obj(d.runs, `${dp}.runs`)) {
            v.int(d.runs.batter, `${dp}.runs.batter`, 10); v.int(d.runs.extras, `${dp}.runs.extras`, 20); v.int(d.runs.total, `${dp}.runs.total`, 30);
            if (d.runs.non_boundary !== undefined && typeof d.runs.non_boundary !== "boolean") v.fail(`${dp}.runs.non_boundary`, "expected boolean");
          }
          if (d.extras !== undefined && v.obj(d.extras, `${dp}.extras`)) {
            for (const k of Object.keys(d.extras)) {
              if (!(KEYS_EXTRAS as readonly string[]).includes(k)) v.fail(`${dp}.extras.${k}`, "unknown extras type");
              else v.int(d.extras[k], `${dp}.extras.${k}`, 20);
            }
          }
          if (d.wickets !== undefined && v.arr(d.wickets, `${dp}.wickets`, 2)) {
            d.wickets.forEach((w, wi) => {
              const wp = `${dp}.wickets[${wi}]`;
              if (!v.obj(w, wp)) return;
              v.str(w.kind, `${wp}.kind`, 40); v.str(w.player_out, `${wp}.player_out`);
              if (w.fielders !== undefined && v.arr(w.fielders, `${wp}.fielders`, 4)) w.fielders.forEach((f, fi) => {
                if (v.obj(f, `${wp}.fielders[${fi}]`)) { v.optStr(f.name, `${wp}.fielders[${fi}].name`); if (f.substitute !== undefined && typeof f.substitute !== "boolean") v.fail(`${wp}.fielders[${fi}].substitute`, "expected boolean"); }
              });
            });
          }
        });
      });
    });
  }
  return v.errors.length ? { ok: false, errors: v.errors } : { ok: true, data: raw as unknown as CsMatch };
}
