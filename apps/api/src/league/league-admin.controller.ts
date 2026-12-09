import { BadRequestException, Body, Controller, Delete, Get, Param, Patch, Post, Req, UploadedFile, UploadedFiles, UseInterceptors } from "@nestjs/common";
import { FileFieldsInterceptor, FileInterceptor } from "@nestjs/platform-express";
import type { Request } from "express";
import { CurrentUser, RequireAuth, RequirePermission } from "../common/decorators";
import { parseId } from "../common/ids";
import type { AuthUser } from "../common/types";
import { CreateDraftDto, ImportDatasetDto, UpdateDraftDto } from "./league.dto";
import { LeagueDatasetService, MAX_UPLOAD_BYTES } from "./league-dataset.service";

/** Dataset ids are cuids, except the built-in one created by the migration (also lowercase alphanumerics). */
const id = parseId;

function text(file: Express.Multer.File | undefined, label: string): string | undefined {
  if (!file) return undefined;
  if (file.size > MAX_UPLOAD_BYTES) throw new BadRequestException(`${label} is larger than 1 MB`);
  const s = file.buffer.toString("utf8");
  if (s.includes("\u0000")) throw new BadRequestException(`${label} is not a text file`);
  return s;
}

/**
 * Admin: versioned league datasets (league + award names, teams, squads). Every route requires
 * "league.manage" (ADMIN / SUPER_ADMIN). Uploads are multipart so the 1 MB limit applies (the JSON
 * body parser's default limit is 100 KB). Publish / import / archive / delete are audit-logged.
 */
@Controller("admin/league")
@RequireAuth()
export class LeagueAdminController {
  constructor(private datasets: LeagueDatasetService) {}

  @Get("datasets") @RequirePermission("league.manage")
  list() { return this.datasets.list(); }

  @Get("datasets/:id") @RequirePermission("league.manage")
  get(@Param("id") did: string) { return this.datasets.get(id(did)); }

  @Post("datasets") @RequirePermission("league.manage")
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateDraftDto, @Req() req: Request) {
    return this.datasets.createDraft(u, dto.fromId ? id(dto.fromId) : undefined, dto.name, req.ip);
  }

  /** Save a draft: multipart with an optional `data` file (dataset JSON) plus `name` / `notes` fields. */
  @Patch("datasets/:id") @RequirePermission("league.manage")
  @UseInterceptors(FileInterceptor("data", { limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 4, fieldSize: 4096 } }))
  update(@CurrentUser() u: AuthUser, @Param("id") did: string, @Body() dto: UpdateDraftDto, @Req() req: Request, @UploadedFile() file?: Express.Multer.File) {
    const raw = text(file, "Dataset");
    let data: unknown;
    if (raw !== undefined) {
      try { data = JSON.parse(raw); } catch { throw new BadRequestException("Dataset JSON could not be parsed"); }
    }
    return this.datasets.updateDraft(u, id(did), { name: dto.name, notes: dto.notes, data }, req.ip);
  }

  /** Import into a NEW draft: format=json with a `json` file, or format=csv with `teams`, `players` (+ optional `league`) files. */
  @Post("datasets/import") @RequirePermission("league.manage")
  @UseInterceptors(FileFieldsInterceptor([{ name: "json", maxCount: 1 }, { name: "teams", maxCount: 1 }, { name: "players", maxCount: 1 }, { name: "league", maxCount: 1 }], { limits: { fileSize: MAX_UPLOAD_BYTES, files: 4, fields: 4, fieldSize: 4096 } }))
  import(@CurrentUser() u: AuthUser, @Body() dto: ImportDatasetDto, @Req() req: Request, @UploadedFiles() files: Partial<Record<"json" | "teams" | "players" | "league", Express.Multer.File[]>> = {}) {
    const total = Object.values(files).flat().reduce((s, f) => s + (f?.size ?? 0), 0);
    if (total > MAX_UPLOAD_BYTES) throw new BadRequestException("Import files must be 1 MB or less in total");
    return this.datasets.import(u, {
      format: dto.format, name: dto.name,
      json: text(files.json?.[0], "JSON file"), teams: text(files.teams?.[0], "teams.csv"), players: text(files.players?.[0], "players.csv"), league: text(files.league?.[0], "league.csv"),
    }, req.ip);
  }

  @Post("datasets/:id/publish") @RequirePermission("league.manage")
  publish(@CurrentUser() u: AuthUser, @Param("id") did: string, @Req() req: Request) { return this.datasets.publish(u, id(did), req.ip); }

  @Post("datasets/:id/archive") @RequirePermission("league.manage")
  archive(@CurrentUser() u: AuthUser, @Param("id") did: string, @Req() req: Request) { return this.datasets.archive(u, id(did), req.ip); }

  @Delete("datasets/:id") @RequirePermission("league.manage")
  remove(@CurrentUser() u: AuthUser, @Param("id") did: string, @Req() req: Request) { return this.datasets.remove(u, id(did), req.ip); }
}
