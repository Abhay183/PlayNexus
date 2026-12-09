import { Body, Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser, RequireAuth } from "../common/decorators";
import type { AuthUser } from "../common/types";
import { FinishSessionDto, StartSessionDto } from "./sessions.dto";
import { SessionsService } from "./sessions.service";

@Controller()
export class SessionsController {
  constructor(private sessions: SessionsService) {}

  @Post("sessions")
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  start(@Body() dto: StartSessionDto, @CurrentUser() user?: AuthUser) {
    return this.sessions.start(dto, user?.id);
  }

  @Post("sessions/:id/finish")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  finish(@Param("id") id: string, @Body() dto: FinishSessionDto, @CurrentUser() user?: AuthUser) {
    return this.sessions.finish(id, dto, user?.id);
  }

  @Get("me/history")
  @RequireAuth()
  history(@CurrentUser() user: AuthUser, @Query("page") page?: string) {
    return this.sessions.history(user.id, Math.max(1, Math.min(1000, Number(page) || 1)));
  }

  @Get("me/recent")
  @RequireAuth()
  recent(@CurrentUser() user: AuthUser) { return this.sessions.recent(user.id); }

  @Get("me/bests")
  @RequireAuth()
  bests(@CurrentUser() user: AuthUser) { return this.sessions.personalBests(user.id); }
}
