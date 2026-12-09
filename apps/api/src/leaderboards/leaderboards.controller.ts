import { Controller, Get, Param, Query } from "@nestjs/common";
import { CurrentUser, RequireAuth } from "../common/decorators";
import type { AuthUser } from "../common/types";
import { SlugPipe } from "../games/slug.pipe";
import { LeaderboardsService } from "./leaderboards.service";

const toPage = (p?: string) => Math.max(1, Math.min(400, Number(p) || 1));

@Controller("leaderboards")
export class LeaderboardsController {
  constructor(private lb: LeaderboardsService) {}

  @Get("global")
  global(@Query("period") period?: string, @Query("page") page?: string) {
    return this.lb.global(LeaderboardsService.parsePeriod(period), toPage(page));
  }

  @Get("friends")
  @RequireAuth()
  friends(@CurrentUser() u: AuthUser) { return this.lb.friends(u.id); }

  @Get("games/:slug")
  game(@Param("slug", SlugPipe) slug: string, @Query("period") period?: string, @Query("page") page?: string) {
    return this.lb.game(slug, LeaderboardsService.parsePeriod(period), toPage(page));
  }
}
