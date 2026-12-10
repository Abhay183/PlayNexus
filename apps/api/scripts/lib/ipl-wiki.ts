/**
 * Pure wikitext / value parsers used by scripts/build-ipl-dataset.ts (no I/O, unit-tested in
 * test/ipl-wiki.test.ts). Wikitext is untrusted input: it is only scanned as text – never evaluated –
 * and every extracted value is checked against a small allow-list or a strict pattern before use.
 */
import type { BowlType, Hand, Role } from "../../src/league/engine";

/* ------------------------------ generic wikitext helpers ------------------------------ */

/** Removes <ref>…</ref>, <ref …/>, HTML comments and <nowiki> tags. */
export function stripRefs(s: string): string {
  return s
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<ref\b[^>]*\/>/gi, "")
    .replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, "")
    .replace(/<\/?nowiki>/gi, "");
}

/** Splits `s` on `sep` only at template/link depth 0 ({{…}} and […]). */
export function splitTop(s: string, sep: string): string[] {
  const out: string[] = [];
  let depthT = 0, depthL = 0, cur = "";
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === "{{") { depthT++; cur += two; i++; continue; }
    if (two === "}}" && depthT > 0) { depthT--; cur += two; i++; continue; }
    if (two === "[[") { depthL++; cur += two; i++; continue; }
    if (two === "]]" && depthL > 0) { depthL--; cur += two; i++; continue; }
    if (depthT === 0 && depthL === 0 && s.startsWith(sep, i)) { out.push(cur); cur = ""; i += sep.length - 1; continue; }
    cur += s[i];
  }
  out.push(cur);
  return out;
}

/** Top-level templates `{{name|…}}` (name matched case-insensitively) with their raw argument lists. */
export function findTemplates(s: string, name: RegExp): { name: string; args: string[]; start: number; end: number }[] {
  const out: { name: string; args: string[]; start: number; end: number }[] = [];
  for (let i = 0; i < s.length - 1; i++) {
    if (s[i] !== "{" || s[i + 1] !== "{") continue;
    // Find the matching close.
    let depth = 0, j = i;
    for (; j < s.length - 1; j++) {
      if (s[j] === "{" && s[j + 1] === "{") { depth++; j++; } else if (s[j] === "}" && s[j + 1] === "}") { depth--; j++; if (depth === 0) break; }
    }
    if (depth !== 0) break;
    const inner = s.slice(i + 2, j - 1);
    const parts = splitTop(inner, "|");
    const tname = parts[0].trim();
    if (name.test(tname)) { out.push({ name: tname, args: parts.slice(1), start: i, end: j + 1 }); i = j; }
  }
  return out;
}

/** Plain text of a wikitext fragment: links -> label, bold/italics removed, templates dropped. */
export function plainText(s: string): string {
  let t = stripRefs(s);
  t = t.replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1");
  t = t.replace(/\[https?:[^\s\]]+\s*([^\]]*)\]/g, "$1");
  // Drop templates (innermost first, bounded).
  for (let k = 0; k < 10 && /\{\{[^{}]*\}\}/.test(t); k++) t = t.replace(/\{\{[^{}]*\}\}/g, "");
  t = t.replace(/'{2,}/g, "").replace(/<br\s*\/?>/gi, ", ").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ");
  return t.replace(/\s+/g, " ").trim();
}

/** First wiki link in a fragment: target page title and displayed label. */
export function firstLink(s: string): { target: string; label: string } | null {
  const m = /\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/.exec(s);
  if (!m) return null;
  const target = m[1].trim().replace(/_/g, " ");
  return { target: target.charAt(0).toUpperCase() + target.slice(1), label: (m[2] ?? m[1]).trim() };
}

/** ISO date from a birth-date template (`Birth date and age2` uses its 2nd date; `Birth date (and age)` its 1st). */
export function birthDate(s: string): string | null {
  for (const t of findTemplates(s, /^birth[ _]date/i)) {
    const nums = t.args.map((a) => a.trim()).filter((a) => /^\d{1,4}$/.test(a)).map(Number);
    const second = /age2/i.test(t.name);
    const [y, m, d] = second ? nums.slice(3, 6) : nums.slice(0, 3);
    if (y && m && d && y > 1900 && y < 2030 && m >= 1 && m <= 12 && d >= 1 && d <= 31) {
      return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    }
  }
  return null;
}

/* ------------------------------ cricket value parsers ------------------------------ */

/** Cricket-country template codes ({{cr|XXX}}) and English country names -> engine nation codes. */
const CR_CODES: Record<string, string> = {
  IND: "IND", AUS: "AUS", ENG: "ENG", SA: "RSA", RSA: "RSA", NZ: "NZ", WIN: "WI", WI: "WI", SL: "SL", AFG: "AFG", BAN: "BAN", PAK: "PAK",
  ZIM: "ZIM", IRE: "IRE", SCO: "SCO", NED: "NED", USA: "USA", NEP: "NEP", UAE: "UAE", NAM: "NAM", OMA: "OMAN", CAN: "CAN",
};
export const COUNTRY_NAMES: Record<string, string> = {
  India: "IND", Australia: "AUS", England: "ENG", "United Kingdom": "ENG", Wales: "ENG", "South Africa": "RSA", "New Zealand": "NZ", "Sri Lanka": "SL",
  Afghanistan: "AFG", Bangladesh: "BAN", Pakistan: "PAK", Zimbabwe: "ZIM", Ireland: "IRE", "Republic of Ireland": "IRE", Netherlands: "NED", Scotland: "SCO",
  "United States": "USA", "United States of America": "USA", Nepal: "NEP", "United Arab Emirates": "UAE", Namibia: "NAM",
  "West Indies": "WI", Jamaica: "WI", "Trinidad and Tobago": "WI", Barbados: "WI", Guyana: "WI", "Antigua and Barbuda": "WI", "Saint Kitts and Nevis": "WI",
  "Saint Lucia": "WI", "Saint Vincent and the Grenadines": "WI", Grenada: "WI", Dominica: "WI",
};

/** Nation code from a squad-table cell ({{cr|AUS}} / {{flagicon|…}}) or a plain country name. */
export function nationFromCell(s: string): string | null {
  for (const t of findTemplates(s, /^(cr|crw|cricon|flagicon|flag|flagcountry)$/i)) {
    const a = (t.args[0] ?? "").trim();
    if (CR_CODES[a.toUpperCase()]) return CR_CODES[a.toUpperCase()];
    if (COUNTRY_NAMES[a]) return COUNTRY_NAMES[a];
  }
  const txt = plainText(s);
  return COUNTRY_NAMES[txt] ?? null;
}

export function handFromText(s: string): Hand | null {
  const t = plainText(s).toLowerCase();
  const l = /\bleft[- ]hand/.test(t), r = /\bright[- ]hand/.test(t);
  return l && !r ? "L" : r && !l ? "R" : null;
}

export interface BowlingStyle { type: BowlType | null; arm: Hand | null; none: boolean; text: string }
/**
 * Maps a written bowling style ("Right-arm off break", "Left-arm fast-medium", "Slow left-arm orthodox",
 * "Left-arm wrist spin", "N/A") to the engine's types. `none` = the source says the player doesn't bowl.
 * fast / fast-medium -> fast, medium-fast / medium -> medium. Only the first listed style is used.
 */
export function parseBowlingStyle(raw: string): BowlingStyle {
  const hasNA = /\{\{\s*(n\/a|na|n\.a\.)\s*\}\}/i.test(raw);
  const text = plainText(raw);
  if (hasNA || !text || /^(n\/?a|none|-|–|—)$/i.test(text)) return { type: null, arm: null, none: true, text };
  const first = text.split(/\s*(?:,|\/|;| and | or )\s*(?=(?:right|left|slow)\b)/i)[0].toLowerCase();
  const arm: Hand | null = /\bleft[- ]arm\b|\bslow left\b/.test(first) ? "L" : /\bright[- ]arm\b/.test(first) ? "R" : null;
  let type: BowlType | null = null;
  if (/unorthodox|wrist|chinaman/.test(first)) type = arm === "R" ? "leg" : "wrist";
  else if (/orthodox/.test(first)) type = "orthodox";
  else if (/\bleg[- ]?(break|spin|spinner)|googly/.test(first)) type = arm === "L" ? "wrist" : "leg";
  else if (/\boff[- ]?(break|spin|spinner)/.test(first)) type = arm === "L" ? "orthodox" : "off";
  else if (/fast[- ]medium|\bfast\b(?![- ]medium)|\bexpress\b/.test(first) && !/medium[- ]fast/.test(first)) type = "fast";
  else if (/medium/.test(first) || /\bseam/.test(first)) type = "medium";
  if ((type === "orthodox" || type === "wrist") && arm === null) return { type, arm: "L", none: false, text };
  return { type, arm, none: false, text };
}

/** Infobox "role" text -> engine role. */
export function roleFromText(s: string): Role | null {
  // "Occasional(ly) wicket-keeper" describes a part-time keeper – it is not the player's main role.
  const t = plainText(s).toLowerCase().replace(/occasional(ly)?[- ]+wicket[- ]?keep(er|ing)(-bat(ter|sman))?/g, " ");
  if (!t.trim()) return null;
  if (/wicket[- ]?keeper/.test(t)) return "WK";
  if (/all[- ]?rounder/.test(t)) return "AR";
  if (/\bbowler\b/.test(t)) return "BOWL";
  if (/\bbat(ter|sman|smen|ting)\b/.test(t)) return "BAT";
  return null;
}

/* ------------------------------ squad tables ------------------------------ */

export interface SquadRow {
  target: string; label: string; capped: boolean; withdrawn: boolean; overseas: boolean; captain: boolean; replacement: boolean;
  nationCell: string; birthCell: string; battingCell: string; bowlingCell: string; notes: string; rowIndex: number;
}

/** Parses the "Squad" table of a "20xx <Team> season" article (columns located by header names). */
export function parseSquadTable(wikitext: string): { rows: SquadRow[]; header: string[] } {
  const sec = /^==\s*Squad\s*==\s*$/im.exec(wikitext);
  if (!sec) throw new Error("No '== Squad ==' section");
  const start = wikitext.indexOf("{|", sec.index);
  const end = wikitext.indexOf("\n|}", start);
  if (start < 0 || end < 0) throw new Error("No squad table");
  const table = wikitext.slice(start, end);
  const parts = table.split(/\n\|-[^\n]*/);
  const headLine = table.split("\n").find((l) => l.startsWith("!"));
  if (!headLine) throw new Error("Squad table has no header row");
  const header = splitTop(headLine.replace(/^!\s*/, "").replace(/!!/g, "||"), "||").map((h) => plainText(h).toLowerCase());
  const col = (re: RegExp) => header.findIndex((h) => re.test(h));
  const ci = { name: col(/^name$/), nat: col(/nationality/), birth: col(/birth/), bat: col(/batting/), bowl: col(/bowling/), notes: col(/notes/) };
  if (Object.values(ci).some((i) => i < 0)) throw new Error(`Unexpected squad table header: ${header.join(" | ")}`);
  const rows: SquadRow[] = [];
  for (const p of parts.slice(1)) {
    const body = p.replace(/^\s*\n/, "");
    if (!body.startsWith("|") || body.startsWith("|+") || body.startsWith("|}")) continue;
    const cells = splitTop(body.replace(/^\|\s*/, "").replace(/\n\|\s*/g, "||"), "||").map((c) => c.trim());
    if (cells.length < header.length) continue;
    const nameCell = cells[ci.name];
    // Players without an article are written as plain text (target "" = no article).
    const link = firstLink(nameCell);
    const label = link ? plainText(link.label) : plainText(nameCell.replace(/\{\{\s*dagger\s*\}\}/gi, ""));
    if (!label || label.length < 3) continue;
    const notes = plainText(cells[ci.notes]);
    rows.push({
      target: link?.target ?? "", label, capped: /'''/.test(nameCell), withdrawn: /\{\{\s*dagger\s*\}\}/i.test(nameCell) || /^withdrawn/i.test(notes) || /;\s*withdrawn/i.test(notes),
      overseas: /\boverseas\b/i.test(notes), captain: /\bcaptain\b/i.test(notes), replacement: /\breplacement\b/i.test(notes),
      nationCell: cells[ci.nat], birthCell: cells[ci.birth], battingCell: cells[ci.bat], bowlingCell: cells[ci.bowl], notes, rowIndex: rows.length,
    });
  }
  return { rows, header };
}

/* ------------------------------ infoboxes ------------------------------ */

/** Top-level parameters of the first `{{Infobox <kind>` in an article. */
export function infobox(wikitext: string, kind: RegExp): Record<string, string> | null {
  const t = findTemplates(wikitext, new RegExp(`^infobox\\s+${kind.source}`, "i"))[0];
  if (!t) return null;
  const out: Record<string, string> = {};
  for (const a of t.args) {
    const eq = a.indexOf("=");
    if (eq < 0) continue;
    const k = a.slice(0, eq).trim().toLowerCase().replace(/\s+/g, "_");
    const v = a.slice(eq + 1).trim();
    if (k && !(k in out)) out[k] = v;
  }
  return out;
}

/* ------------------------------ colours / short codes ------------------------------ */

/** CSS named colours (exact sRGB values from the CSS Color specification) that appear in team navboxes. */
const CSS_COLOURS: Record<string, string> = {
  black: "#000000", white: "#FFFFFF", red: "#FF0000", yellow: "#FFFF00", gold: "#FFD700", blue: "#0000FF", navy: "#000080", darkblue: "#00008B",
  mediumblue: "#0000CD", royalblue: "#4169E1", deeppink: "#FF1493", crimson: "#DC143C", orange: "#FFA500", darkorange: "#FF8C00", purple: "#800080",
  indigo: "#4B0082", maroon: "#800000", silver: "#C0C0C0", gray: "#808080", grey: "#808080", green: "#008000", darkgreen: "#006400", teal: "#008080",
  skyblue: "#87CEEB", lightblue: "#ADD8E6", orangered: "#FF4500", firebrick: "#B22222", darkred: "#8B0000", goldenrod: "#DAA520", midnightblue: "#191970",
};

/** Normalises "#abc", "#aabbcc", "#aabbccff" or a CSS colour name to "#AABBCC" (null if unknown). */
export function normColour(v: string): string | null {
  const s = v.trim().toLowerCase().replace(/;$/, "");
  if (/^#[0-9a-f]{3}$/.test(s)) return `#${s.slice(1).split("").map((c) => c + c).join("")}`.toUpperCase();
  if (/^#[0-9a-f]{6}$/.test(s)) return s.toUpperCase();
  if (/^#[0-9a-f]{8}$/.test(s)) return s.slice(0, 7).toUpperCase();
  return CSS_COLOURS[s] ?? null;
}

/** Hex colours of `{{color box|#hex}}` templates in a fragment (in order). */
export function colourBoxes(s: string): string[] {
  return findTemplates(s, /^colou?r ?box$/i).map((t) => t.args.map((a) => a.trim()).find((a) => !a.includes("=")) ?? "").map(normColour).filter((x): x is string => !!x);
}

/** Navbox `basestyle` (or `titlestyle`) background and text colours. */
export function navboxColours(wikitext: string): { background: string | null; text: string | null; group: string | null } {
  const style = (key: string) => new RegExp(`\\|\\s*${key}\\s*=\\s*([^\\n|]*)`, "i").exec(wikitext)?.[1] ?? "";
  const base = style("basestyle") || style("titlestyle");
  const pick = (st: string, prop: string) => { const m = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, "i").exec(st); return m ? normColour(m[1]) : null; };
  return { background: pick(base, "background(?:-color)?"), text: pick(base, "color"), group: pick(style("groupstyle"), "background(?:-color)?") };
}

/** `|name_XXX=[[Team]]` pairs of a Module:Sports table invocation -> team name -> short code. */
export function sportsTableShortCodes(wikitext: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const m of wikitext.matchAll(/\|\s*name_([A-Z0-9]{2,4})\s*=\s*\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g)) out.set(m[2].trim(), m[1]);
  return out;
}

/** Normalised name key for exact (not fuzzy) name comparisons: case, accents, dots and spacing ignored. */
export const nameKey = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[.'’]/g, "").replace(/[-\s]+/g, " ").trim();

/**
 * Cricsheet's "initials + surname" convention ("SU Parakh", "R Smaran", "T Vijay") against a full name
 * ("Sahil Parakh", "Smaran Ravichandran", "Tripurana Vijay"): the Cricsheet surname must be one of the full
 * name's words and the first initial must start another of its words. Callers only accept a match that is
 * unique in both directions within one team's 2026 list – and flag it for review.
 */
export function initialsMatch(cricsheetName: string, fullName: string): boolean {
  const cs = nameKey(cricsheetName).split(" ").filter(Boolean);
  const full = nameKey(fullName).split(" ").filter(Boolean);
  if (cs.length < 2 || full.length < 2) return false;
  const surname = cs[cs.length - 1];
  const first = cs[0][0];
  const si = full.indexOf(surname);
  if (si < 0) return false;
  return full.some((w, i) => i !== si && w[0] === first);
}

/** Squared-RGB distance between two "#RRGGBB" colours (used to skip near-duplicate shades). */
export function colourDistance(a: string, b: string): number {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return Math.sqrt(x.reduce((s, v, i) => s + (v - y[i]) ** 2, 0));
}

/** Plain colour names listed in an infobox ("Blue, Red & Sky Blue", "Orange and black") -> exact CSS hex values. */
export function namedColours(s: string): string[] {
  const text = plainText(s.replace(/\[\[(?:File|Image):[^\]]*\]\]/gi, "").replace(/\{\{[^{}]*\}\}/g, ""));
  return text.split(/\s*(?:,|&|\/|\band\b)\s*/i).map((w) => normColour(w.replace(/\s+/g, ""))).filter((x): x is string => !!x);
}
