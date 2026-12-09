import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { GOLDEN_FILE, goldenHashes } from "./league-golden";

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
