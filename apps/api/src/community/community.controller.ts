import { Controller, Get, Module } from "@nestjs/common";
import { appCache } from "../common/cache";
import { PublicCache } from "../common/http-cache";
import { PrismaService } from "../prisma/prisma.service";

/** Real recent activity from public (non-private) profiles. */
@Controller("community")
export class CommunityController {
  constructor(private prisma: PrismaService) {}

  @Get("highlights") @PublicCache(30)
  highlights() {
    return appCache.wrap("community:highlights", 30_000, async () => {
      const publicUser = { status: "ACTIVE" as const, profile: { isPrivate: false } };
      const userSel = { username: true, profile: { select: { displayName: true, avatarUrl: true } } };
      const [achievements, scores] = await Promise.all([
        this.prisma.userAchievement.findMany({
          where: { user: publicUser }, orderBy: { unlockedAt: "desc" }, take: 8,
          select: { unlockedAt: true, user: { select: userSel }, achievement: { select: { name: true, icon: true } } },
        }),
        this.prisma.gameScore.findMany({
          where: { user: publicUser, game: { status: "ACTIVE" } }, orderBy: { createdAt: "desc" }, take: 40,
          select: { score: true, createdAt: true, user: { select: userSel }, game: { select: { slug: true, title: true, accentColor: true } } },
        }),
      ]);
      return {
        achievements: achievements.map((a) => ({ type: "achievement" as const, at: a.unlockedAt, user: a.user, achievement: a.achievement })),
        scores: scores.slice(0, 8).map((s) => ({ type: "score" as const, at: s.createdAt, user: s.user, score: s.score, game: s.game })),
      };
    });
  }
}

@Module({ controllers: [CommunityController] })
export class CommunityModule {}
