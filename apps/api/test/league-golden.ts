/**
 * Golden-hash helper for the NPL engine: plays a fixed set of AI-vs-AI and scripted user matches for a given
 * engine version and returns a sha256 per match over the full final state. Used by league-golden.test.ts to prove
 * engine v1 / v2 behaviour never changes when newer engine versions are added. Regenerate the fixture ONLY
 * for a new engine version: `node --import tsx test/league-golden.ts write`.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyAction, createMatch, DEFAULT_ROSTER, simulateMatch, suggestXI, TEAM_IDS, type Difficulty, type MatchAction, type MatchState, type Overs } from "../src/league/engine";

export const GOLDEN_FILE = join(__dirname, "fixtures/league-golden-v1v2.json");
/** Engine v3+ goldens (v3 recorded before engine v4 was added; each later version is appended once, when it ships). */
export const GOLDEN_FILE_V3 = join(__dirname, "fixtures/league-golden-v3plus.json");
const sha = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

const SHOTS3 = ["defend", "ground", "loft", "drive", "cut", "pull", "sweep"] as const;
/** Engine v5 batting extras (only sent to v5+ matches, so older goldens are unchanged). */
const FEET = ["stay", "advance", "back", "across"] as const;
const RUNS = ["normal", "push", "none"] as const;

function userMatch(engine: number, overs: Overs, difficulty: Difficulty, i: number, modern = false): MatchState {
  const home = TEAM_IDS[i % 10], away = TEAM_IDS[(i + 4) % 10];
  let st = createMatch({ matchId: `g-u-${engine}-${overs}-${difficulty}-${i}`, seed: `golden-${i}`, overs, difficulty, home, away, userTeam: home, roster: DEFAULT_ROSTER, engine });
  let k = 0;
  for (let g = 0; st.pending && g < 3000; g++) {
    const p = st.pending;
    k++;
    let a: MatchAction;
    if (p.kind === "TOSS") a = { type: "TOSS", call: i % 2 ? "heads" : "tails" };
    else if (p.kind === "DECIDE") a = { type: "DECIDE", choice: i % 2 ? "bat" : "bowl" };
    else if (p.kind === "XI") a = { type: "XI", players: suggestXI(DEFAULT_ROSTER, home).players };
    else if (p.kind === "BOWLER") a = { type: "BOWLER", playerId: p.eligible[k % p.eligible.length] };
    else if (p.kind === "BAT") a = { type: "BAT", input: { shot: modern ? SHOTS3[k % 7] : (["defend", "ground", "loft"] as const)[k % 3], direction: (["off", "straight", "leg"] as const)[(k * 7) % 3], timing: ((k * 53) % 300) - 150, ...(engine >= 5 ? { foot: FEET[k % 4], run: RUNS[(k * 3) % 5 % 3] } : {}) } };
    else if (p.kind === "REVIEW") a = { type: "REVIEW", take: k % 3 !== 0 };
    else if (modern && p.lengths) a = { type: "BOWL", input: { length: p.lengths[k % p.lengths.length], line: (["off", "middle", "leg", "wide-off"] as const)[k % 4], pace: p.paces![(k * 5) % p.paces!.length], variation: p.variations![(k * 3) % p.variations!.length], accuracy: ((k * 13) % 11) / 10 } };
    else a = { type: "BOWL", input: { delivery: p.options[k % p.options.length], line: (["off", "middle", "leg", "wide-off"] as const)[k % 4], accuracy: ((k * 13) % 11) / 10 } };
    const r = applyAction(st, a);
    if (!r.ok) throw new Error(r.error);
    st = r.state;
  }
  return st;
}

export function goldenHashes(engine: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const overs of [2, 5, 10, 20] as Overs[]) {
    for (const difficulty of ["EASY", "NORMAL", "HARD"] as Difficulty[]) {
      for (let i = 0; i < 3; i++) {
        const home = TEAM_IDS[(i * 3) % 10], away = TEAM_IDS[(i * 3 + 1) % 10];
        out[`ai-${overs}-${difficulty}-${i}`] = sha(simulateMatch({ matchId: `g-ai-${overs}-${i}`, seed: `golden-ai-${i}`, overs, difficulty, home, away, roster: DEFAULT_ROSTER, engine }));
        out[`user-${overs}-${difficulty}-${i}`] = sha(userMatch(engine, overs, difficulty, i));
      }
    }
  }
  return out;
}

/**
 * Engine v3+ goldens: the classic set above plus v3 shots / bowling plans, all five difficulties and 1 / 50-over
 * formats (only valid from v3).
 */
export function goldenHashesModern(engine: number): Record<string, string> {
  const out = goldenHashes(engine);
  for (const overs of [1, 3, 20, 50] as Overs[]) {
    for (const difficulty of ["BEGINNER", "EASY", "NORMAL", "HARD", "LEGEND"] as Difficulty[]) {
      for (let i = 0; i < 2; i++) {
        const home = TEAM_IDS[(i * 5 + 2) % 10], away = TEAM_IDS[(i * 5 + 3) % 10];
        out[`m-ai-${overs}-${difficulty}-${i}`] = sha(simulateMatch({ matchId: `g-mai-${overs}-${difficulty}-${i}`, seed: `golden-m-${i}`, overs, difficulty, home, away, roster: DEFAULT_ROSTER, engine }));
        out[`m-user-${overs}-${difficulty}-${i}`] = sha(userMatch(engine, overs, difficulty, i, true));
      }
    }
  }
  return out;
}

if (require.main === module && process.argv[2] === "write-modern") {
  // Appends ONLY the versions named (e.g. `write-modern 4`); recorded versions are never rewritten.
  const cur = existsSync(GOLDEN_FILE_V3) ? (JSON.parse(readFileSync(GOLDEN_FILE_V3, "utf8")) as Record<string, Record<string, string>>) : {};
  for (const v of process.argv.slice(3).map(Number)) {
    if (cur[v]) throw new Error(`engine v${v} goldens already recorded`);
    cur[v] = goldenHashesModern(v);
  }
  writeFileSync(GOLDEN_FILE_V3, JSON.stringify(cur, null, 1) + "\n");
  console.log(`wrote ${GOLDEN_FILE_V3}`);
}

if (require.main === module && process.argv[2] === "write") {
  writeFileSync(GOLDEN_FILE, JSON.stringify({ 1: goldenHashes(1), 2: goldenHashes(2) }, null, 1) + "\n");
  console.log(`wrote ${GOLDEN_FILE}`);
}
