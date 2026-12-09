import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, type OnModuleInit } from "@nestjs/common";
import { Prisma, type LeagueDataset as DatasetRow } from "@prisma/client";
import { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/types";
import { PrismaService } from "../prisma/prisma.service";
import {
  coerceDataset, DATASET_LIMITS, DEFAULT_DATASET_NAME, datasetCounts, datasetFromCsv, datasetRoster, defaultDataset, validateDataset,
  type DatasetIssue, type LeagueDataset, type Roster,
} from "./engine";

/** Fixed id of the built-in dataset (also created by migration 20261208091930_league_datasets). */
export const DEFAULT_DATASET_ID = "nploriginaldataset0001";
/** Postgres advisory-lock key serialising publish / version allocation. */
const PUBLISH_LOCK = 724_100_301;
const PUBLISHED_TTL_MS = 15_000;

export interface PublicDataset {
  id: string;
  name: string;
  version: number;
  status: DatasetRow["status"];
  publishedAt: Date | null;
  data: LeagueDataset;
}

const json = (v: unknown) => v as Prisma.InputJsonValue;

/**
 * Versioned league datasets: one PUBLISHED at a time; PUBLISHED / ARCHIVED rows are immutable
 * (only DRAFT data can change), so a season that references a dataset id keeps exactly the
 * teams, players and award names it was created with.
 */
@Injectable()
export class LeagueDatasetService implements OnModuleInit {
  private readonly log = new Logger("LeagueDatasets");
  /** Immutable (non-draft) datasets by id. */
  private cache = new Map<string, PublicDataset>();
  private publishedCache: { at: number; value: PublicDataset } | null = null;

  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async onModuleInit() {
    try {
      await this.ensureDefault();
    } catch (e) {
      this.log.error("Could not ensure the default league dataset", e as Error);
    }
  }

  /** Creates version 1 (the built-in fictional data) if no dataset exists at all. */
  async ensureDefault() {
    if (await this.prisma.leagueDataset.count()) return;
    const v = validateDataset(defaultDataset());
    if (!v.ok) throw new Error(`Built-in dataset is invalid: ${v.errors[0]?.message}`);
    await this.prisma.leagueDataset.create({
      data: { id: DEFAULT_DATASET_ID, name: DEFAULT_DATASET_NAME, version: 1, data: json(v.data), status: "PUBLISHED", publishedAt: new Date(), notes: "Built-in fictional teams and players shipped with PlayNexus." },
    }).catch((e) => {
      if (!(e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")) throw e;
    });
  }

  /* ------------------------------ public reads ------------------------------ */

  private toPublic(row: DatasetRow): PublicDataset {
    return { id: row.id, name: row.name, version: row.version, status: row.status, publishedAt: row.publishedAt, data: row.data as unknown as LeagueDataset };
  }

  /** The currently published dataset (short in-process cache, cleared on publish). */
  async published(): Promise<PublicDataset> {
    if (this.publishedCache && Date.now() - this.publishedCache.at < PUBLISHED_TTL_MS) return this.publishedCache.value;
    let row = await this.prisma.leagueDataset.findFirst({ where: { status: "PUBLISHED" }, orderBy: { publishedAt: "desc" } });
    if (!row) {
      await this.ensureDefault();
      row = await this.prisma.leagueDataset.findFirst({ where: { status: "PUBLISHED" }, orderBy: { publishedAt: "desc" } });
    }
    if (!row) throw new NotFoundException("No league dataset is published");
    const value = this.toPublic(row);
    this.publishedCache = { at: Date.now(), value };
    this.cache.set(value.id, value);
    return value;
  }

  /** A dataset that has been published at some point (what seasons reference). Drafts are never public. */
  async byId(id: string): Promise<PublicDataset> {
    const hit = this.cache.get(id);
    if (hit) return hit;
    const row = await this.prisma.leagueDataset.findUnique({ where: { id } });
    if (!row || row.status === "DRAFT" || !row.publishedAt) throw new NotFoundException("Dataset not found");
    const value = this.toPublic(row);
    this.cache.set(id, value);
    return value;
  }

  async roster(id: string): Promise<Roster> {
    return datasetRoster((await this.byId(id)).data);
  }

  /** Lightweight public descriptor (no squads) for season / match payloads. */
  static ref(d: Pick<PublicDataset, "id" | "name" | "version">) {
    return { id: d.id, name: d.name, version: d.version };
  }

  /* ------------------------------ admin ------------------------------ */

  async list() {
    const rows = await this.prisma.leagueDataset.findMany({ orderBy: { version: "desc" }, include: { createdBy: { select: { username: true } } } });
    const usage = await this.prisma.leagueSeason.groupBy({ by: ["datasetId"], _count: { _all: true } });
    const used = new Map(usage.map((u) => [u.datasetId, u._count._all]));
    return rows.map((r) => {
      const data = r.data as unknown as LeagueDataset;
      const v = r.status === "DRAFT" ? validateDataset(data) : null;
      return {
        id: r.id, name: r.name, version: r.version, status: r.status, notes: r.notes, createdAt: r.createdAt, updatedAt: r.updatedAt, publishedAt: r.publishedAt,
        createdBy: r.createdBy?.username ?? null, leagueName: data?.league?.name ?? "", counts: datasetCounts({ teams: data?.teams ?? [], players: data?.players ?? [] }),
        seasons: used.get(r.id) ?? 0, errors: v ? v.errors.length : 0,
      };
    });
  }

  async get(id: string) {
    const r = await this.prisma.leagueDataset.findUnique({ where: { id }, include: { createdBy: { select: { username: true } } } });
    if (!r) throw new NotFoundException("Dataset not found");
    const data = r.data as unknown as LeagueDataset;
    const v = validateDataset(data);
    const seasons = await this.prisma.leagueSeason.count({ where: { datasetId: id } });
    return {
      id: r.id, name: r.name, version: r.version, status: r.status, notes: r.notes, createdAt: r.createdAt, updatedAt: r.updatedAt, publishedAt: r.publishedAt,
      createdBy: r.createdBy?.username ?? null, seasons, data, validation: { ok: v.ok, errors: v.errors, warnings: v.warnings },
    };
  }

  /** New version number + insert, serialised with publish via an advisory lock. */
  private async insertDraft(actor: AuthUser, name: string, notes: string | null, data: LeagueDataset) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PUBLISH_LOCK})`;
      const max = await tx.leagueDataset.aggregate({ _max: { version: true } });
      return tx.leagueDataset.create({ data: { name, notes, version: (max._max.version ?? 0) + 1, data: json(data), status: "DRAFT", createdById: actor.id } });
    });
  }

  /** Creates a draft copied from `fromId` (default: the published dataset). */
  async createDraft(actor: AuthUser, fromId: string | undefined, name: string | undefined, ip?: string) {
    const src = fromId ? await this.prisma.leagueDataset.findUnique({ where: { id: fromId } }) : await this.prisma.leagueDataset.findFirst({ where: { status: "PUBLISHED" } });
    if (!src) throw new NotFoundException("Source dataset not found");
    const row = await this.insertDraft(actor, cleanName(name) ?? `${src.name} (draft)`.slice(0, 80), null, coerceDataset(src.data));
    await this.audit.record(actor.id, "league_dataset.create", "LeagueDataset", row.id, { version: row.version, from: src.id, fromVersion: src.version }, ip);
    return this.get(row.id);
  }

  async updateDraft(actor: AuthUser, id: string, patch: { name?: string; notes?: string | null; data?: unknown }, ip?: string) {
    const row = await this.prisma.leagueDataset.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Dataset not found");
    if (row.status !== "DRAFT") throw new ConflictException("Only drafts can be edited – create a new draft from this version instead");
    const data = patch.data === undefined ? undefined : coerceDataset(patch.data);
    const upd = await this.prisma.leagueDataset.updateMany({
      where: { id, status: "DRAFT" },
      data: { ...(cleanName(patch.name) ? { name: cleanName(patch.name)! } : {}), ...(patch.notes !== undefined ? { notes: cleanNotes(patch.notes) } : {}), ...(data ? { data: json(data) } : {}) },
    });
    if (!upd.count) throw new ConflictException("This draft was published or deleted meanwhile");
    await this.audit.record(actor.id, "league_dataset.update", "LeagueDataset", id, { version: row.version, data: data !== undefined }, ip);
    return this.get(id);
  }

  /**
   * Import JSON or CSV into a NEW draft (never published directly). The files are parsed and
   * validated on the server; the response carries the same validation report the admin UI shows.
   */
  async import(actor: AuthUser, input: { format: "json" | "csv"; name?: string; json?: string; teams?: string; players?: string; league?: string }, ip?: string) {
    const issues: DatasetIssue[] = [];
    let raw: unknown = null;
    if (input.format === "json") {
      if (!input.json) throw new BadRequestException("Choose a JSON file to import");
      try {
        const parsed = JSON.parse(input.json) as unknown;
        // Accept either a bare dataset or an export envelope { name, version, data }.
        raw = parsed && typeof parsed === "object" && "data" in (parsed as object) && !("teams" in (parsed as object)) ? (parsed as { data: unknown }).data : parsed;
      } catch {
        throw new BadRequestException("The JSON file could not be parsed");
      }
    } else {
      if (!input.teams || !input.players) throw new BadRequestException("Choose both teams.csv and players.csv");
      const base = (await this.published()).data;
      const r = datasetFromCsv({ teams: input.teams, players: input.players, league: input.league ?? null }, base);
      issues.push(...r.errors);
      raw = r.raw;
    }
    if (!raw || issues.some((i) => /csv$/.test(i.path))) {
      throw new BadRequestException({ message: issues[0]?.message ?? "The files could not be read", errors: issues });
    }
    const data = coerceDataset(raw);
    const row = await this.insertDraft(actor, cleanName(input.name) ?? `Imported ${input.format.toUpperCase()} ${new Date().toISOString().slice(0, 10)}`, null, data);
    const v = validateDataset(data);
    await this.audit.record(actor.id, "league_dataset.import", "LeagueDataset", row.id, {
      version: row.version, format: input.format, teams: data.teams.length, players: data.players.length, errors: v.errors.length + issues.length,
    }, ip);
    const out = await this.get(row.id);
    return { ...out, importIssues: issues };
  }

  /** Publishes a DRAFT or re-publishes an ARCHIVED version. The previous published version is archived. */
  async publish(actor: AuthUser, id: string, ip?: string) {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${PUBLISH_LOCK})`;
      const row = await tx.leagueDataset.findUnique({ where: { id } });
      if (!row) throw new NotFoundException("Dataset not found");
      if (row.status === "PUBLISHED") throw new ConflictException("This version is already published");
      const v = validateDataset(row.data);
      if (!v.ok) throw new BadRequestException({ message: `Fix ${v.errors.length} validation error${v.errors.length === 1 ? "" : "s"} before publishing`, errors: v.errors.slice(0, 50) });
      const prev = await tx.leagueDataset.findMany({ where: { status: "PUBLISHED" }, select: { id: true, version: true } });
      await tx.leagueDataset.updateMany({ where: { status: "PUBLISHED" }, data: { status: "ARCHIVED" } });
      // Archived rows are immutable, so re-publishing keeps the stored data; drafts store the normalised form.
      await tx.leagueDataset.update({ where: { id }, data: { status: "PUBLISHED", publishedAt: new Date(), ...(row.status === "DRAFT" ? { data: json(v.data) } : {}) } });
      const count = await tx.leagueDataset.count({ where: { status: "PUBLISHED" } });
      if (count !== 1) throw new ConflictException("Publish conflict – try again");
      return { row, prev };
    });
    this.publishedCache = null;
    this.cache.delete(id);
    await this.audit.record(actor.id, "league_dataset.publish", "LeagueDataset", id, { version: result.row.version, from: result.row.status, archived: result.prev.map((p) => p.version) }, ip);
    return this.get(id);
  }

  async archive(actor: AuthUser, id: string, ip?: string) {
    const row = await this.prisma.leagueDataset.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Dataset not found");
    if (row.status === "PUBLISHED") throw new ConflictException("The published version can't be archived – publish another version first");
    if (row.status === "ARCHIVED") return this.get(id);
    await this.prisma.leagueDataset.updateMany({ where: { id, status: "DRAFT" }, data: { status: "ARCHIVED" } });
    await this.audit.record(actor.id, "league_dataset.archive", "LeagueDataset", id, { version: row.version }, ip);
    return this.get(id);
  }

  async remove(actor: AuthUser, id: string, ip?: string) {
    const row = await this.prisma.leagueDataset.findUnique({ where: { id } });
    if (!row) throw new NotFoundException("Dataset not found");
    if (row.status === "PUBLISHED") throw new ConflictException("The published version can't be deleted");
    const seasons = await this.prisma.leagueSeason.count({ where: { datasetId: id } });
    if (seasons) throw new ConflictException(`${seasons} season${seasons === 1 ? " uses" : "s use"} this version, so it can't be deleted (archive it instead)`);
    try {
      await this.prisma.leagueDataset.delete({ where: { id } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") throw new ConflictException("A season started with this version meanwhile, so it can't be deleted");
      throw e;
    }
    this.cache.delete(id);
    await this.audit.record(actor.id, "league_dataset.delete", "LeagueDataset", id, { version: row.version, name: row.name, status: row.status }, ip);
    return { ok: true };
  }
}

function cleanName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, 80);
  return t.length >= 2 ? t : null;
}
function cleanNotes(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, 1000);
  return t || null;
}

export const MAX_UPLOAD_BYTES = DATASET_LIMITS.maxBytes;
