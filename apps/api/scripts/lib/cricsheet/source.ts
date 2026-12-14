import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

/** Cricsheet attribution (ODC-By 1.0 requires visible attribution wherever the data is used). */
export const CRICSHEET = {
  name: "Cricsheet",
  url: "https://cricsheet.org/",
  downloadUrl: "https://cricsheet.org/downloads/ipl_json.zip",
  licence: "ODC-By 1.0",
  licenceUrl: "https://opendatacommons.org/licenses/by/1-0/",
  attribution: "Ball-by-ball data from Cricsheet (cricsheet.org), licensed under ODC-By 1.0",
} as const;

export const LICENCE_NOTICE =
  "Ball-by-ball data from Cricsheet (https://cricsheet.org/), made available under the Open Data Commons Attribution License 1.0 " +
  "(ODC-By 1.0, https://opendatacommons.org/licenses/by/1-0/). PlayNexus computes all statistics from this data. " +
  "PlayNexus is not affiliated with Cricsheet, the Indian Premier League (IPL) or the BCCI; team, tournament and award names belong to their owners.";

/** Download caps: the archive is ~5 MB today; anything far larger is not what we expect. */
export const MAX_ARCHIVE_BYTES = 50 * 1024 * 1024;
const USER_AGENT = "PlayNexus-HistoryImporter/1.0 (+data import; contact via site operator)";

/** Where downloaded archives are kept: apps/api/data/cricsheet/<sha256>/ipl_json.zip (gitignored, untrusted content). */
export const DATA_DIR = resolve(__dirname, "..", "..", "..", "data", "cricsheet");

export const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");

/** The parts of the fetch Response used here. Typed locally so the build doesn't depend on which global
 *  Response type a toolchain resolves (Vercel's Node builder resolved a different one than @types/node). */
interface ArchiveResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  body: unknown;
}

/** Single GET of the Cricsheet archive with a size cap and a timeout. Never called per request – only by an import. */
export async function downloadArchive(url: string = CRICSHEET.downloadUrl): Promise<Buffer> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 120_000);
  try {
    const res = (await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/zip" }, redirect: "follow", signal: ctrl.signal })) as unknown as ArchiveResponse;
    if (!res.ok || !res.body) throw new Error(`Download failed: HTTP ${res.status}`);
    const declared = Number(res.headers.get("content-length") ?? 0);
    if (declared > MAX_ARCHIVE_BYTES) throw new Error(`Archive is ${declared} bytes (limit ${MAX_ARCHIVE_BYTES})`);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      if (size > MAX_ARCHIVE_BYTES) throw new Error(`Archive exceeds ${MAX_ARCHIVE_BYTES} bytes`);
      chunks.push(Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  } finally {
    clearTimeout(timer);
  }
}

/** Stores the archive (and the licence notice) in its own directory named after its sha256. Returns the path. */
export async function storeArchive(buf: Buffer, digest: string, root: string = DATA_DIR): Promise<string> {
  const dir = join(root, digest);
  await mkdir(dir, { recursive: true });
  const target = join(dir, "ipl_json.zip");
  const tmp = `${target}.part`;
  await writeFile(tmp, buf, { mode: 0o600 });
  await rename(tmp, target);
  await writeFile(join(dir, "LICENCE-NOTICE.txt"), `${LICENCE_NOTICE}\nSource: ${CRICSHEET.downloadUrl}\nSHA-256: ${digest}\nStored: ${new Date().toISOString()}\n`);
  return target;
}

export async function readLocalArchive(path: string): Promise<Buffer> {
  const buf = await readFile(path);
  if (buf.length > MAX_ARCHIVE_BYTES) throw new Error(`Archive exceeds ${MAX_ARCHIVE_BYTES} bytes`);
  return buf;
}

export async function removeQuietly(path: string) { await rm(path, { force: true }).catch(() => undefined); }
