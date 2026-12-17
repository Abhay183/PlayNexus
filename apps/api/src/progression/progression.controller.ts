import { Controller, Get, HttpCode, Post } from "@nestjs/common";
import { CurrentUser, RequireAuth } from "../common/decorators";
import type { AuthUser } from "../common/types";
import { ProgressionService } from "./progression.service";

@Controller()
export class ProgressionController {
  constructor(private p: ProgressionService) {}

  @Get("achievements")
  achievements(@CurrentUser() u?: AuthUser) { return this.p.achievements(u?.id); }

  @Get("challenges/today")
  challenges(@CurrentUser() u?: AuthUser) { return this.p.todaysChallenges(u?.id); }

  @Get("me/challenges")
  @RequireAuth()
  challengeSummary(@CurrentUser() u: AuthUser) { return this.p.challengeSummary(u.id); }

  @Get("me/progression")
  @RequireAuth()
  overview(@CurrentUser() u: AuthUser) { return this.p.overview(u.id); }

  @Get("me/rewards")
  @RequireAuth()
  rewards(@CurrentUser() u: AuthUser) { return this.p.rewardHistory(u.id); }

  @Get("me/daily-reward")
  @RequireAuth()
  dailyStatus(@CurrentUser() u: AuthUser) { return this.p.dailyRewardStatus(u.id); }

  @Post("me/daily-reward")
  @HttpCode(200)
  @RequireAuth()
  claim(@CurrentUser() u: AuthUser) { return this.p.claimDailyReward(u.id); }
}
