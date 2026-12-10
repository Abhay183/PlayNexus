import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { GOLDEN_FILE, GOLDEN_FILE_V3, goldenHashes, goldenHashesModern } from "./league-golden";

/** Engine v1 / v2 must behave exactly as when the fixture was recorded (before engine v3 was added). */
describe("league engine v1 / v2 golden replays", () => {
  const golden = JSON.parse(readFileSync(GOLDEN_FILE, "utf8")) as Record<string, Record<string, string>>;
  for (const v of [1, 2]) {
    it(`engine v${v}: ${Object.keys(golden[v]).length} matches (AI + scripted user, 2–20 overs, 3 difficulties) are byte-identical`, () => {
      const now = goldenHashes(v);
      const diff = Object.keys(golden[v]).filter((k) => golden[v][k] !== now[k]);
      assert.deepEqual(diff, [], `changed: ${diff.join(", ")}`);
    });
  }
});

/** Engine v3+ (v3 recorded before engine v4 existed; v4 when it shipped). */
describe("league engine v3+ golden replays", () => {
  const golden = JSON.parse(readFileSync(GOLDEN_FILE_V3, "utf8")) as Record<string, Record<string, string>>;
  for (const v of Object.keys(golden).map(Number)) {
    it(`engine v${v}: ${Object.keys(golden[v]).length} matches (AI + scripted user incl. v3 shots / plans, 1–50 overs, 5 difficulties) are byte-identical`, () => {
      const now = goldenHashesModern(v);
      const diff = Object.keys(golden[v]).filter((k) => golden[v][k] !== now[k]);
      assert.deepEqual(diff, [], `changed: ${diff.join(", ")}`);
    });
  }
});
