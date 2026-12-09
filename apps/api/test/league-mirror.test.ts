import { strict as assert } from "node:assert";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

/** The NPL engine is mirrored (web = canonical). Both copies must be byte-identical and self-contained. */
describe("league engine mirror", () => {
  const webDir = join(__dirname, "../../web/src/league/engine");
  const apiDir = join(__dirname, "../src/league/engine");
  const web = readdirSync(webDir).filter((f) => f.endsWith(".ts")).sort();
  const api = readdirSync(apiDir).filter((f) => f.endsWith(".ts")).sort();

  it("has the same files in both copies", () => assert.deepEqual(api, web));

  it("keeps every file byte-identical", () => {
    for (const f of web) assert.ok(readFileSync(join(webDir, f)).equals(readFileSync(join(apiDir, f))), `${f} differs – copy apps/web/src/league/engine/${f} to the API`);
  });

  it("imports nothing outside the engine folder and uses no DOM / Node APIs", () => {
    for (const f of web) {
      const src = readFileSync(join(webDir, f), "utf8");
      for (const m of src.matchAll(/from\s+"([^"]+)"/g)) assert.ok(m[1].startsWith("./"), `${f} imports ${m[1]}`);
      assert.ok(!/\b(window|document|localStorage|process\.|require\(|Buffer)\b/.test(src), `${f} uses a platform API`);
    }
  });
});
