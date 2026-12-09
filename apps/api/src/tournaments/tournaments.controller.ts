import { Body, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Req } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request } from "express";
import { CurrentUser, RequireAuth, RequirePermission } from "../common/decorators";
import { parseId } from "../common/ids";
import type { AuthUser } from "../common/types";
import { CreateTournamentDto, UpdateTournamentDto } from "./tournaments.dto";
import { TournamentsService } from "./tournaments.service";

const SLUG_RE = /^[a-z0-9-]{1,80}$/;
const CODE_RE = /^[A-Z0-9]{6}$/;
function slug(v: unknown) {
  if (typeof v !== "string" || !SLUG_RE.test(v)) throw new NotFoundException("Tournament not found");
  return v;
}

@Controller()
export class TournamentsController {
  constructor(private tournaments: TournamentsService) {}

  @Get("tournaments")
  list() { return this.tournaments.list(); }

  @Get("tournaments/room/:code")
  @RequireAuth()
  async room(@CurrentUser() u: AuthUser, @Param("code") code: string) {
    const c = String(code).toUpperCase();
    return { tournament: CODE_RE.test(c) ? await this.tournaments.roomInfo(c, u.id) : null };
  }

  @Get("tournaments/:slug")
  detail(@Param("slug") s: string, @CurrentUser() u?: AuthUser) { return this.tournaments.detail(slug(s), u?.id); }

  @Post("tournaments/:slug/register")
  @RequireAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  register(@CurrentUser() u: AuthUser, @Param("slug") s: string) { return this.tournaments.register(slug(s), u.id); }

  @Delete("tournaments/:slug/register")
  @RequireAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  withdraw(@CurrentUser() u: AuthUser, @Param("slug") s: string) { return this.tournaments.withdraw(slug(s), u.id); }

  @Post("tournaments/:slug/matches/:id/play")
  @RequireAuth()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  play(@CurrentUser() u: AuthUser, @Param("slug") s: string, @Param("id") id: string) { return this.tournaments.play(slug(s), parseId(id), u.id); }

  /* ---------------- admin ---------------- */

  @Get("admin/tournaments")
  @RequirePermission("tournaments.manage")
  adminList() { return this.tournaments.adminList(); }

  @Get("admin/tournaments/games")
  @RequirePermission("tournaments.manage")
  games() { return this.tournaments.eligibleGames(); }

  @Post("admin/tournaments")
  @RequirePermission("tournaments.manage")
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateTournamentDto, @Req() req: Request) { return this.tournaments.create(u, dto, req.ip); }

  @Patch("admin/tournaments/:id")
  @RequirePermission("tournaments.manage")
  update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: UpdateTournamentDto, @Req() req: Request) { return this.tournaments.update(u, parseId(id), dto, req.ip); }

  @Post("admin/tournaments/:id/open")
  @RequirePermission("tournaments.manage")
  open(@CurrentUser() u: AuthUser, @Param("id") id: string, @Req() req: Request) { return this.tournaments.openRegistration(u, parseId(id), req.ip); }

  @Post("admin/tournaments/:id/start")
  @RequirePermission("tournaments.manage")
  start(@CurrentUser() u: AuthUser, @Param("id") id: string, @Req() req: Request) { return this.tournaments.start(u, parseId(id), req.ip); }

  @Post("admin/tournaments/:id/cancel")
  @RequirePermission("tournaments.manage")
  cancel(@CurrentUser() u: AuthUser, @Param("id") id: string, @Req() req: Request) { return this.tournaments.cancel(u, parseId(id), req.ip); }

  @Delete("admin/tournaments/:id")
  @RequirePermission("tournaments.manage")
  remove(@CurrentUser() u: AuthUser, @Param("id") id: string, @Req() req: Request) { return this.tournaments.remove(u, parseId(id), req.ip); }
}
