import { inflateRawSync } from "node:zlib";

/**
 * Minimal, defensive ZIP reader (Node built-ins only – no dependency).
 *
 * The Cricsheet archive is downloaded, untrusted content, so this reader:
 *  - never writes extracted entries to disk (no zip-slip possible); callers get Buffers in memory,
 *  - only returns entries whose names pass `accept` (others are listed in `rejected`),
 *  - rejects absolute paths, "..", backslashes and NUL bytes in names,
 *  - caps the entry count, each entry's uncompressed size and the total uncompressed size
 *    (enforced by zlib's maxOutputLength, so a zip bomb cannot exhaust memory),
 *  - supports only "stored" (0) and "deflate" (8) entries; anything else (encryption, zip64) is rejected.
 */
export interface ZipLimits { maxEntries: number; maxEntryBytes: number; maxTotalBytes: number }
export const DEFAULT_ZIP_LIMITS: ZipLimits = { maxEntries: 5000, maxEntryBytes: 8 * 1024 * 1024, maxTotalBytes: 1024 * 1024 * 1024 };

export interface ZipEntry { name: string; data: Buffer }
export interface ZipResult { entries: ZipEntry[]; rejected: { name: string; reason: string }[] }

const EOCD_SIG = 0x06054b50;
const CEN_SIG = 0x02014b50;
const LOC_SIG = 0x04034b50;

export function unsafeName(name: string): string | null {
  if (!name || name.length > 255) return "bad length";
  if (name.includes("\u0000")) return "NUL byte";
  if (name.includes("\\")) return "backslash";
  if (name.startsWith("/") || /^[A-Za-z]:/.test(name)) return "absolute path";
  if (name.split("/").some((p) => p === "..")) return "parent traversal";
  return null;
}

export function readZip(buf: Buffer, accept: (name: string) => boolean, limits: ZipLimits = DEFAULT_ZIP_LIMITS): ZipResult {
  // End of central directory: last 22 bytes + up to 64 KB comment.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error("Not a ZIP archive (no end-of-central-directory record)");
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (count === 0xffff || cdOffset === 0xffffffff) throw new Error("ZIP64 archives are not supported");
  if (count > limits.maxEntries) throw new Error(`ZIP has ${count} entries (limit ${limits.maxEntries})`);
  if (cdOffset + cdSize > buf.length) throw new Error("ZIP central directory is out of bounds");

  const entries: ZipEntry[] = [];
  const rejected: ZipResult["rejected"] = [];
  let total = 0;
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN_SIG) throw new Error("Corrupt ZIP central directory");
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith("/")) continue; // directory entry
    const bad = unsafeName(name);
    if (bad) { rejected.push({ name: name.slice(0, 80), reason: bad }); continue; }
    if (!accept(name)) { rejected.push({ name, reason: "unexpected file" }); continue; }
    if (flags & 0x1) { rejected.push({ name, reason: "encrypted" }); continue; }
    if (method !== 0 && method !== 8) { rejected.push({ name, reason: `unsupported compression ${method}` }); continue; }
    if (size > limits.maxEntryBytes) { rejected.push({ name, reason: `larger than ${limits.maxEntryBytes} bytes` }); continue; }
    if (total + size > limits.maxTotalBytes) throw new Error("ZIP uncompressed size exceeds the limit");

    if (localOffset + 30 > buf.length || buf.readUInt32LE(localOffset) !== LOC_SIG) throw new Error(`Corrupt local header for ${name}`);
    const start = localOffset + 30 + buf.readUInt16LE(localOffset + 26) + buf.readUInt16LE(localOffset + 28);
    if (start + compSize > buf.length) throw new Error(`Entry ${name} is out of bounds`);
    const raw = buf.subarray(start, start + compSize);
    // maxOutputLength makes zlib throw instead of allocating more than the declared/allowed size.
    const data = method === 0 ? Buffer.from(raw) : inflateRawSync(raw, { maxOutputLength: Math.min(limits.maxEntryBytes, size + 1) });
    if (data.length !== size) throw new Error(`Entry ${name} size mismatch (${data.length} vs ${size})`);
    total += data.length;
    entries.push({ name, data });
  }
  return { entries, rejected };
}
