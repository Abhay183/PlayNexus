/**
 * Golden-hash helper for the NPL engine: plays a fixed set of AI-vs-AI and scripted user matches for a given
 * engine version and returns a sha256 per match over the full final state. Used by league-golden.test.ts to prove
 * engine v1 / v2 behaviour never changes when newer engine versions are added. Regenerate the fixture ONLY
 * for a new engine version: `node --import tsx test/league-golden.ts write`.
 */
import { createHash } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { applyAction, createMatch, DEFAULT_ROSTER, simulateMatch, suggestXI, TEAM_IDS, type Difficulty, type MatchAction, type MatchState, type Overs } from "../src/league/engine";

export const GOLDEN_FILE = join(__dirname, "fixtures/league-golden-v1v2.json");
const sha = (v: unknown) => createHash("sha256").update(JSON.stringify(v)).digest("hex");

function userMatch(engine: number, overs: Overs, difficulty: Difficulty, i: number): MatchState {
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
    else if (p.kind === "BAT") a = { type: "BAT", input: { shot: (["defend", "ground", "loft"] as const)[k % 3], direction: (["off", "straight", "leg"] as const)[(k * 7) % 3], timing: ((k * 53) % 300) - 150 } };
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

if (require.main === module && process.argv[2] === "write") {
  writeFileSync(GOLDEN_FILE, JSON.stringify({ 1: goldenHashes(1), 2: goldenHashes(2) }, null, 1) + "\n");
  console.log(`wrote ${GOLDEN_FILE}`);
}
