import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, UploadedFile, UseInterceptors } from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Request } from "express";
import { CurrentUser, RequireAuth, RequirePermission } from "../common/decorators";
import { permissionsFor } from "../common/permissions";
import type { AuthUser } from "../common/types";
import { parseId } from "../common/ids";
import { AnnouncementDto, AnnouncementPatchDto, ReportUpdateDto, UpdateCategoryDto, UpdateGameDto, UserRoleDto, UserStatusDto } from "./admin.dto";
import { AdminService } from "./admin.service";

const page = (p?: string) => Math.max(1, Math.min(1000, Number(p) || 1));
const id = parseId;

/** Every route requires an explicit permission; the guard enforces it server-side. */
@Controller("admin")
@RequireAuth()
export class AdminController {
  constructor(private admin: AdminService) {}

  @Get("me")
  me(@CurrentUser() u: AuthUser) { return { role: u.role, permissions: permissionsFor(u.role) }; }

  @Get("overview") @RequirePermission("admin.dashboard")
  overview() { return this.admin.overview(); }

  @Get("games") @RequirePermission("games.manage")
  games() { return this.admin.games(); }

  @Patch("games/:id") @RequirePermission("games.manage")
  updateGame(@CurrentUser() u: AuthUser, @Param("id") gid: string, @Body() dto: UpdateGameDto, @Req() req: Request) { return this.admin.updateGame(u, id(gid), dto, req.ip); }

  @Post("games/:id/thumbnail") @RequirePermission("games.manage")
  @UseInterceptors(FileInterceptor("file", { limits: { fileSize: 512 * 1024, files: 1 } }))
  thumbnail(@CurrentUser() u: AuthUser, @Param("id") gid: string, @UploadedFile() file?: Express.Multer.File) { return this.admin.setThumbnail(u, id(gid), file); }

  @Delete("games/:id/thumbnail") @RequirePermission("games.manage")
  resetThumbnail(@CurrentUser() u: AuthUser, @Param("id") gid: string) { return this.admin.resetThumbnail(u, id(gid)); }

  @Patch("categories/:slug") @RequirePermission("games.manage")
  category(@CurrentUser() u: AuthUser, @Param("slug") slug: string, @Body() dto: UpdateCategoryDto) { return this.admin.updateCategory(u, String(slug).slice(0, 40), dto); }

  @Get("users") @RequirePermission("users.view")
  users(@Query("q") q?: string, @Query("page") p?: string, @Query("status") status?: string, @Query("role") role?: string) {
    return this.admin.users(String(q ?? "").trim().slice(0, 80), page(p), status, role);
  }

  @Patch("users/:id/status") @RequirePermission("users.moderate")
  status(@CurrentUser() u: AuthUser, @Param("id") uid: string, @Body() dto: UserStatusDto, @Req() req: Request) { return this.admin.setStatus(u, id(uid), dto.status, dto.reason, req.ip); }

  @Patch("users/:id/role") @RequirePermission("users.roles")
  role(@CurrentUser() u: AuthUser, @Param("id") uid: string, @Body() dto: UserRoleDto, @Req() req: Request) { return this.admin.setRole(u, id(uid), dto.role, req.ip); }

  @Get("reports") @RequirePermission("reports.review")
  reports(@Query("status") status?: string, @Query("page") p?: string) { return this.admin.reports(status, page(p)); }

  @Patch("reports/:id") @RequirePermission("reports.review")
  report(@CurrentUser() u: AuthUser, @Param("id") rid: string, @Body() dto: ReportUpdateDto) { return this.admin.updateReport(u, id(rid), dto); }

  @Get("announcements") @RequirePermission("content.manage")
  announcements() { return this.admin.announcements(); }

  @Post("announcements") @RequirePermission("content.manage")
  createAnnouncement(@CurrentUser() u: AuthUser, @Body() dto: AnnouncementDto) { return this.admin.createAnnouncement(u, dto); }

  @Patch("announcements/:id") @RequirePermission("content.manage")
  updateAnnouncement(@CurrentUser() u: AuthUser, @Param("id") aid: string, @Body() dto: AnnouncementPatchDto) { return this.admin.updateAnnouncement(u, id(aid), dto); }

  @Delete("announcements/:id") @RequirePermission("content.manage")
  deleteAnnouncement(@CurrentUser() u: AuthUser, @Param("id") aid: string) { return this.admin.deleteAnnouncement(u, id(aid)); }

  @Get("audit") @RequirePermission("audit.view")
  audit(@Query("page") p?: string, @Query("action") action?: string) { return this.admin.auditLog(page(p), action ? String(action) : undefined); }
}
