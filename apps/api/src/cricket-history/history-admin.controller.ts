import { ConflictException, Controller, Get, HttpCode, Logger, Post, Req } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request } from "express";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireAuth, RequirePermission } from "../common/decorators";
import type { AuthUser } from "../common/types";
import { PrismaService } from "../prisma/prisma.service";
import { HistoryService } from "./history.service";
import { beginImport, ImportInProgressError, runImport } from "./importer";

/** Admin: Cricsheet import status and a manual re-import. "history.manage" (ADMIN+), audit-logged. */
@Controller("admin/history")
@RequireAuth()
export class HistoryAdminController {
  private readonly log = new Logger("HistoryImport");
  constructor(private history: HistoryService, private prisma: PrismaService, private audit: AuditService) {}

  @Get("imports") @RequirePermission("history.manage")
  imports() { return this.history.adminImports(); }

  /**
   * Starts one download + import in the background and returns its id at once (poll GET imports).
   * Only one import can run at a time; an unchanged archive finishes as a NOOP.
   */
  @Post("imports") @RequirePermission("history.manage") @HttpCode(202)
  @Throttle({ default: { limit: 3, ttl: 60 * 60_000 } })
  async trigger(@CurrentUser() u: AuthUser, @Req() req: Request) {
    let imp;
    try {
      imp = await beginImport(this.prisma, { trigger: "admin", triggeredById: u.id });
    } catch (e) {
      if (e instanceof ImportInProgressError) throw new ConflictException(e.message);
      throw e;
    }
    await this.audit.record(u.id, "history.import.start", "HistImport", imp.id, { source: imp.sourceUrl }, req.ip);
    void runImport(this.prisma, { trigger: "admin", triggeredById: u.id, log: (m) => this.log.log(m) }, imp.id)
      .then((s) => this.audit.record(u.id, `history.import.${s.status.toLowerCase()}`, "HistImport", imp.id, { sha256: s.sha256, created: s.created, updated: s.updated, unchanged: s.unchanged, skipped: s.skipped, durationMs: s.durationMs, error: s.error ?? null }))
      .catch((e) => this.log.error(`Import ${imp.id} crashed`, e as Error));
    return { importId: imp.id, status: imp.status };
  }
}
