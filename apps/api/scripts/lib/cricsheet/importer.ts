import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Prisma, PrismaClient } from "@prisma/client";
import { validateCricsheet } from "./cricsheet";
import { parseMatch, type ParsedMatch } from "./parse";
import { CRICSHEET, DATA_DIR, downloadArchive, LICENCE_NOTICE, readLocalArchive, sha256, storeArchive } from "./source";
import { readZip } from "./zip";

/**
 * Cricsheet import pipeline (CLI: scripts/import-cricsheet.ts, admin: POST /api/admin/history/imports).
 *  1. get the archive (one download, or a local file), sha256 it, keep it with the licence notice under data/cricsheet/<sha256>/
 *  2. same sha256 as the last successful import → record a NOOP import and stop
 *  3. read entries in memory (safe zip reader), JSON.parse + schema-validate + parse + reconcile each match
 *  4. per match, in its own transaction: unchanged content hash → skip; new or changed → replace the match and its rows
 *  5. matches failing validation / reconciliation are NOT stored; they are listed in HistImport.failures
 */
export interface ImportOptions { filePath?: string; buffer?: Buffer; trigger: "cli" | "admin"; triggeredById?: string | null; log?: (msg: string) => void; /** Where archives are kept (tests use a temp dir). */ dataDir?: string }
export interface ImportFailure { file: string; matchId: number | null; issues: string[] }
export interface ImportSummary {
  importId: string; status: "SUCCEEDED" | "FAILED" | "NOOP"; sha256: string | null; byteSize: number | null; fileCount: number;
  matchesSeen: number; created: number; updated: number; unchanged: number; skipped: number; failures: ImportFailure[]; durationMs: number; error?: string;
}

const MATCH_FILE = /^(\d{1,9})\.json$/;
const ACCEPT = (n: string) => MATCH_FILE.test(n) || n === "README.txt" || n === "LICENSE.txt";
/** An import still RUNNING after this long is assumed to have crashed and no longer blocks a new one. */
const STALE_RUNNING_MS = 30 * 60_000;

export class ImportInProgressError extends Error {}

/** Creates the RUNNING import row (refusing if another import is running). Split out so the admin endpoint can return its id at once. */
export async function beginImport(prisma: PrismaClient, opts: Pick<ImportOptions, "trigger" | "triggeredById" | "filePath">) {
  const running = await prisma.histImport.findFirst({ where: { status: "RUNNING", startedAt: { gt: new Date(Date.now() - STALE_RUNNING_MS) } } });
  if (running) throw new ImportInProgressError(`Import ${running.id} is already running`);
  return prisma.histImport.create({
    data: { sourceUrl: opts.filePath ? `file:${opts.filePath.split("/").pop()}` : CRICSHEET.downloadUrl, trigger: opts.trigger, triggeredById: opts.triggeredById ?? null, licence: LICENCE_NOTICE },
  });
}

export async function runImport(prisma: PrismaClient, opts: ImportOptions, importId?: string): Promise<ImportSummary> {
  const t0 = Date.now();
  const log = opts.log ?? (() => undefined);
  const id = importId ?? (await beginImport(prisma, opts)).id;
  const summary: ImportSummary = { importId: id, status: "FAILED", sha256: null, byteSize: null, fileCount: 0, matchesSeen: 0, created: 0, updated: 0, unchanged: 0, skipped: 0, failures: [], durationMs: 0 };
  try {
    const buf = opts.buffer ?? (opts.filePath ? await readLocalArchive(opts.filePath) : (log(`Downloading ${CRICSHEET.downloadUrl} …`), await downloadArchive()));
    const digest = sha256(buf);
    summary.sha256 = digest; summary.byteSize = buf.length;
    const root = opts.dataDir ?? DATA_DIR;
    if (!existsSync(join(root, digest, "ipl_json.zip"))) await storeArchive(buf, digest, root);
    log(`Archive ${buf.length} bytes, sha256 ${digest}`);

    const last = await prisma.histImport.findFirst({ where: { status: "SUCCEEDED" }, orderBy: { finishedAt: "desc" } });
    if (last?.sha256 === digest) {
      summary.status = "NOOP";
      await prisma.histImport.update({ where: { id }, data: { status: "NOOP", sha256: digest, byteSize: buf.length, finishedAt: new Date(), errorSummary: `Same archive as import ${last.id}; nothing to do` } });
      log("Same archive as the last successful import – no-op.");
      return { ...summary, durationMs: Date.now() - t0 };
    }

    const zip = readZip(buf, ACCEPT);
    const files = zip.entries.filter((e) => MATCH_FILE.test(e.name));
    summary.fileCount = zip.entries.length;
    for (const r of zip.rejected) summary.failures.push({ file: r.name, matchId: null, issues: [`rejected: ${r.reason}`] });
    if (!files.length) throw new Error("Archive contains no match files");
    // Keep Cricsheet's own README / licence text beside the stored archive (fixed file names – never entry paths).
    for (const doc of zip.entries.filter((e) => e.name === "README.txt" || e.name === "LICENSE.txt")) {
      const target = join(root, digest, `cricsheet-${doc.name}`);
      if (!existsSync(target)) await writeFile(target, doc.data);
    }
    await prisma.histImport.update({ where: { id }, data: { sha256: digest, byteSize: buf.length, fileCount: zip.entries.length } });

    const existing = new Map((await prisma.histMatch.findMany({ select: { id: true, contentHash: true } })).map((m) => [m.id, m.contentHash]));
    const seenIds = new Set<number>();
    const versions = new Set<string>();
    const players = new Map<string, string>();

    for (const entry of files) {
      summary.matchesSeen++;
      const matchId = Number(MATCH_FILE.exec(entry.name)![1]);
      seenIds.add(matchId);
      const hash = sha256(entry.data);
      let raw: unknown;
      try { raw = JSON.parse(entry.data.toString("utf8")); } catch { summary.skipped++; summary.failures.push({ file: entry.name, matchId, issues: ["invalid JSON"] }); continue; }
      const v = validateCricsheet(raw);
      if (!v.ok) { summary.skipped++; summary.failures.push({ file: entry.name, matchId, issues: v.errors }); continue; }
      const parsed = parseMatch(matchId, v.data);
      if (parsed.issues.length) { summary.skipped++; summary.failures.push({ file: entry.name, matchId, issues: parsed.issues }); continue; }
      versions.add(parsed.dataVersion);
      for (const p of parsed.people) players.set(p.id, p.name);
      const prev = existing.get(matchId);
      if (prev === hash) { summary.unchanged++; continue; }
      await saveMatch(prisma, parsed, hash, id, prev !== undefined);
      if (prev === undefined) summary.created++; else summary.updated++;
      if ((summary.created + summary.updated) % 200 === 0) log(`… ${summary.created + summary.updated} matches written`);
    }

    // Players: insert new ids, refresh names that changed (registry ids are stable, display names can be corrected upstream).
    const known = new Map((await prisma.histPlayer.findMany()).map((p) => [p.id, p.name]));
    const fresh = [...players].filter(([pid]) => !known.has(pid)).map(([pid, name]) => ({ id: pid, name }));
    if (fresh.length) await prisma.histPlayer.createMany({ data: fresh, skipDuplicates: true });
    for (const [pid, name] of players) if (known.has(pid) && known.get(pid) !== name) await prisma.histPlayer.update({ where: { id: pid }, data: { name } });

    for (const mid of existing.keys()) if (!seenIds.has(mid)) summary.failures.push({ file: `${mid}.json`, matchId: mid, issues: ["stored from an earlier import but not in this archive – kept unchanged"] });

    summary.status = "SUCCEEDED";
    await prisma.histImport.update({
      where: { id },
      data: {
        status: "SUCCEEDED", finishedAt: new Date(), matchesSeen: summary.matchesSeen, matchesCreated: summary.created, matchesUpdated: summary.updated,
        matchesUnchanged: summary.unchanged, matchesSkipped: summary.skipped, failures: summary.failures as unknown as Prisma.InputJsonValue,
        dataVersion: [...versions].sort().join(", ") || null,
        errorSummary: summary.skipped ? `${summary.skipped} match file(s) failed validation or reconciliation and were not stored` : null,
      },
    });
  } catch (e) {
    summary.status = "FAILED";
    summary.error = e instanceof Error ? e.message : String(e);
    await prisma.histImport.update({
      where: { id },
      data: {
        status: "FAILED", finishedAt: new Date(), errorSummary: summary.error.slice(0, 500), matchesSeen: summary.matchesSeen, matchesCreated: summary.created,
        matchesUpdated: summary.updated, matchesUnchanged: summary.unchanged, matchesSkipped: summary.skipped, failures: summary.failures as unknown as Prisma.InputJsonValue,
      },
    }).catch(() => undefined);
  }
  summary.durationMs = Date.now() - t0;
  return summary;
}

const json = (x: unknown) => x as Prisma.InputJsonValue;

async function saveMatch(prisma: PrismaClient, p: ParsedMatch, contentHash: string, importId: string, replace: boolean) {
  await prisma.$transaction(async (tx) => {
    if (replace) await tx.histMatch.delete({ where: { id: p.id } }); // cascades to innings / batting / bowling / fielding / appearances
    await tx.histMatch.create({
      data: {
        id: p.id, season: p.season, seasonLabel: p.seasonLabel, startDate: new Date(`${p.dates[0]}T00:00:00Z`), dates: p.dates, venue: p.venue, city: p.city,
        team1: p.team1, team2: p.team2, tossWinner: p.tossWinner, tossDecision: p.tossDecision, resultType: p.resultType, winner: p.winner,
        marginRuns: p.marginRuns, marginWickets: p.marginWickets, method: p.method, eliminator: p.eliminator, stage: p.stage, matchNumber: p.matchNumber,
        playerOfMatch: p.playerOfMatch, playerOfMatchIds: p.playerOfMatchIds, oversLimit: p.oversLimit, ballsPerOver: p.ballsPerOver,
        dataVersion: p.dataVersion, revision: p.revision, contentHash, importId,
      },
    });
    await tx.histInnings.createMany({
      data: p.innings.map((i) => ({
        matchId: p.id, number: i.number, team: i.team, bowlingTeam: i.bowlingTeam, superOver: i.superOver, runs: i.runs, wickets: i.wickets,
        legalBalls: i.legalBalls, allOut: i.allOut, extras: json(i.extras), targetRuns: i.targetRuns, targetBalls: i.targetBalls,
        overs: json(i.overs), fow: json(i.fow), partnerships: json(i.partnerships), didNotBat: i.didNotBat, absentHurt: i.absentHurt, balls: json(i.balls),
      })),
    });
    if (p.batting.length) await tx.histBatting.createMany({ data: p.batting.map(({ name: _, ...b }) => ({ ...b, matchId: p.id, season: p.season })) });
    if (p.bowling.length) await tx.histBowling.createMany({ data: p.bowling.map(({ name: _, ...b }) => ({ ...b, matchId: p.id, season: p.season })) });
    if (p.fielding.length) await tx.histFielding.createMany({ data: p.fielding.map(({ name: _, ...f }) => ({ ...f, matchId: p.id, season: p.season })) });
    if (p.appearances.length) await tx.histAppearance.createMany({ data: p.appearances.map(({ name: _, ...a }) => ({ ...a, matchId: p.id, season: p.season })), skipDuplicates: true });
  }, { timeout: 30_000 });
}
