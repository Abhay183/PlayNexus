/**
 * Import the Cricsheet IPL archive into the Hist* tables (input for scripts/build-ipl-dataset.ts; not shown on the site).
 *   pnpm --filter api import:cricsheet                 # one download of https://cricsheet.org/downloads/ipl_json.zip
 *   pnpm --filter api import:cricsheet --file <path>   # use a local copy instead (no network)
 * Idempotent: the same archive (sha256) again is a no-op; a newer archive only rewrites changed matches.
 */
import "../src/load-env";
import { resolve } from "node:path";
import { PrismaClient } from "@prisma/client";
import { ImportInProgressError, runImport } from "./lib/cricsheet/importer";

async function main() {
  const args = process.argv.slice(2);
  const fi = args.indexOf("--file");
  const filePath = fi >= 0 ? args[fi + 1] : undefined;
  if (fi >= 0 && !filePath) throw new Error("--file needs a path");
  const prisma = new PrismaClient();
  try {
    const s = await runImport(prisma, { trigger: "cli", filePath: filePath ? resolve(process.cwd(), filePath) : undefined, log: (m) => console.log(m) });
    const { failures, ...rest } = s;
    console.log(JSON.stringify({ ...rest, failureCount: failures.length, failures: failures.slice(0, 20) }, null, 2));
    if (s.status === "FAILED") process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((e) => {
  console.error(e instanceof ImportInProgressError ? e.message : e);
  process.exitCode = 1;
});
