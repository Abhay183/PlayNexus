import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { addDays, dayKey, utcDay } from "../common/dates";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { ACHIEVEMENTS, type AchievementCode } from "./achievements";
import { levelForXp, levelProgress } from "./levels";

/** Single gateway for every XP / achievement / streak change. Never callable directly from the client. */
@Injectable()
export class ProgressionService {
  private readonly log = new Logger("Progression");
  constructor(private prisma: PrismaService, private notifications: NotificationsService) {}

  /**
   * Grants XP exactly once per (userId, reason, refKey) thanks to a unique index.
   * Returns the XP actually granted (0 if already granted).
   */
  async awardXp(userId: string, amount: number, reason: string, refKey: string): Promise<{ granted: number; levelUp: number | null }> {
    if (amount <= 0) return { granted: 0, levelUp: null };
    try {
      const { before, after } = await this.prisma.$transaction(async (tx) => {
        await tx.xpEvent.create({ data: { userId, amount, reason, refKey } });
        const stats = await tx.userStats.upsert({ where: { userId }, create: { userId, xp: amount }, update: { xp: { increment: amount } } });
        const level = levelForXp(stats.xp);
        const prevLevel = levelForXp(stats.xp - amount);
        if (level !== stats.level) await tx.userStats.update({ where: { userId }, data: { level } });
        return { before: prevLevel, after: level };
      });
      if (after > before) {
        await this.notifications.notify(userId, "LEVEL_UP", `Level up! You reached level ${after}`, { link: "/dashboard" });
        if (after >= 10) await this.unlock(userId, "LEVEL_10");
        return { granted: amount, levelUp: after };
      }
      return { granted: amount, levelUp: null };
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return { granted: 0, levelUp: null };
      throw e;
    }
  }

  /** Unlocks an achievement once and grants its XP. Returns the achievement if newly unlocked. */
  async unlock(userId: string, code: AchievementCode) {
    const ach = await this.prisma.achievement.findUnique({ where: { code } });
    if (!ach) {
      this.log.warn(`Achievement ${code} missing – run the seed`);
      return null;
    }
    try {
      await this.prisma.userAchievement.create({ data: { userId, achievementId: ach.id } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return null;
      throw e;
    }
    await this.notifications.notify(userId, "ACHIEVEMENT", `Achievement unlocked: ${ach.name}`, { body: ach.description, link: "/achievements", data: { code } });
    await this.awardXp(userId, ach.xpReward, "ACHIEVEMENT", code);
    return { code: ach.code, name: ach.name, description: ach.description, icon: ach.icon, xpReward: ach.xpReward };
  }

  /** Updates the consecutive-day streak. Call on any qualifying activity. */
  async touchStreak(userId: string) {
    const today = utcDay();
    const stats = await this.prisma.userStats.upsert({ where: { userId }, create: { userId }, update: {} });
    const last = stats.lastActiveDate ? utcDay(stats.lastActiveDate) : null;
    if (last && +last === +today) return stats.currentStreak;
    const current = last && +last === +addDays(today, -1) ? stats.currentStreak + 1 : 1;
    await this.prisma.userStats.update({
      where: { userId },
      data: { currentStreak: current, longestStreak: Math.max(stats.longestStreak, current), lastActiveDate: today },
    });
    if (current >= 3) await this.unlock(userId, "DAILY_PLAYER");
    if (current >= 7) await this.unlock(userId, "STREAK_7");
    return current;
  }

  async dailyRewardStatus(userId: string) {
    const claimed = await this.prisma.xpEvent.findUnique({ where: { userId_reason_refKey: { userId, reason: "DAILY_LOGIN", refKey: dayKey() } } });
    const stats = await this.prisma.userStats.findUnique({ where: { userId } });
    return { claimedToday: !!claimed, streak: stats?.currentStreak ?? 0, reward: this.dailyRewardAmount(stats?.currentStreak ?? 0, !!claimed) };
  }

  private dailyRewardAmount(streak: number, claimed: boolean) {
    // If not yet claimed today, claiming will extend the streak by one.
    const s = claimed ? streak : streak + 1;
    return 25 + Math.min(50, (s - 1) * 5);
  }

  async claimDailyReward(userId: string) {
    const streak = await this.touchStreak(userId);
    const amount = 25 + Math.min(50, (streak - 1) * 5);
    const res = await this.awardXp(userId, amount, "DAILY_LOGIN", dayKey());
    return { ...res, alreadyClaimed: res.granted === 0, streak };
  }

  async overview(userId: string) {
    const stats = await this.prisma.userStats.upsert({ where: { userId }, create: { userId }, update: {} });
    return { ...stats, ...levelProgress(stats.xp) };
  }

  async achievements(userId?: string) {
    const all = await this.prisma.achievement.findMany({ orderBy: { xpReward: "asc" } });
    const mine = userId ? await this.prisma.userAchievement.findMany({ where: { userId } }) : [];
    const unlocked = new Map(mine.map((m) => [m.achievementId, m.unlockedAt]));
    const holders = await this.prisma.userAchievement.groupBy({ by: ["achievementId"], _count: { _all: true } });
    const holderMap = new Map(holders.map((h) => [h.achievementId, h._count._all]));
    return all.map((a) => ({ ...a, unlockedAt: unlocked.get(a.id) ?? null, holders: holderMap.get(a.id) ?? 0 }));
  }

  async rewardHistory(userId: string) {
    return this.prisma.xpEvent.findMany({ where: { userId }, orderBy: { createdAt: "desc" }, take: 50 });
  }

  /** Lazily creates today's challenges (3 games picked deterministically from the date). */
  async todaysChallenges(userId?: string) {
    const date = utcDay();
    let challenges = await this.prisma.dailyChallenge.findMany({ where: { date }, include: { game: { select: { slug: true, title: true, thumbnailUrl: true, accentColor: true, maxScorePerSecond: true } } } });
    if (!challenges.length) {
      const games = await this.prisma.game.findMany({
        where: { status: "ACTIVE", singlePlayer: true, scoreOrder: "HIGHER_IS_BETTER" },
        select: { id: true, maxScorePerSecond: true },
        orderBy: { slug: "asc" },
      });
      if (games.length) {
        const seed = Number(dayKey().replace(/-/g, ""));
        const chosen = new Set<number>();
        for (let i = 0; chosen.size < Math.min(3, games.length) && i < 50; i++) chosen.add((seed * (i + 7) * 2654435761) % games.length);
        const since = addDays(date, -30);
        for (const idx of chosen) {
          const g = games[idx];
          const target = await this.challengeTarget(g.id, g.maxScorePerSecond, since);
          await this.prisma.dailyChallenge.upsert({
            where: { date_gameId: { date, gameId: g.id } },
            create: { date, gameId: g.id, targetScore: target, xpReward: 100 },
            update: {},
          });
        }
        challenges = await this.prisma.dailyChallenge.findMany({ where: { date }, include: { game: { select: { slug: true, title: true, thumbnailUrl: true, accentColor: true, maxScorePerSecond: true } } } });
      }
    }
    const done = userId
      ? new Set((await this.prisma.challengeCompletion.findMany({ where: { userId, challengeId: { in: challenges.map((c) => c.id) } } })).map((c) => c.challengeId))
      : new Set<string>();
    return challenges.map((c) => ({
      id: c.id, date: c.date, targetScore: c.targetScore, xpReward: c.xpReward, completed: done.has(c.id),
      game: { slug: c.game.slug, title: c.game.title, thumbnailUrl: c.game.thumbnailUrl, accentColor: c.game.accentColor },
    }));
  }

  /** Target = 60th percentile of the last 30 days of real scores, or a conservative default when data is thin. */
  private async challengeTarget(gameId: string, maxPerSec: number | null, since: Date) {
    const scores = await this.prisma.gameScore.findMany({ where: { gameId, createdAt: { gte: since } }, select: { score: true }, orderBy: { score: "asc" }, take: 2000 });
    if (scores.length >= 10) return Math.max(10, scores[Math.floor(scores.length * 0.6)].score);
    const fallback = Math.floor(((maxPerSec ?? 10) * 60 * 0.15) / 10) * 10;
    return Math.max(10, fallback);
  }

  async checkChallenge(userId: string, gameId: string, score: number) {
    const ch = await this.prisma.dailyChallenge.findUnique({ where: { date_gameId: { date: utcDay(), gameId } } });
    if (!ch || score < ch.targetScore) return null;
    try {
      await this.prisma.challengeCompletion.create({ data: { userId, challengeId: ch.id } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return null;
      throw e;
    }
    await this.awardXp(userId, ch.xpReward, "CHALLENGE", ch.id);
    await this.unlock(userId, "CHALLENGER");
    return { challengeId: ch.id, xpReward: ch.xpReward };
  }

  /** Evaluates run-based achievements after a completed single-player session. */
  async afterRun(userId: string, game: { id: string; categories: string[] }, won: boolean | undefined, score: number) {
    const unlocked: NonNullable<Awaited<ReturnType<ProgressionService["unlock"]>>>[] = [];
    const push = (a: Awaited<ReturnType<ProgressionService["unlock"]>>) => { if (a) unlocked.push(a); };
    const stats = await this.prisma.userStats.findUnique({ where: { userId } });
    const played = stats?.gamesPlayed ?? 0;
    if (played >= 1) push(await this.unlock(userId, "FIRST_GAME"));
    if (played >= 25) push(await this.unlock(userId, "GAMES_25"));
    if (played >= 100) push(await this.unlock(userId, "GAMES_100"));
    if (won) push(await this.unlock(userId, "FIRST_WIN"));

    const distinct = await this.prisma.gameSession.findMany({ where: { userId, status: "COMPLETED" }, distinct: ["gameId"], select: { gameId: true }, take: 5 });
    if (distinct.length >= 5) push(await this.unlock(userId, "EXPLORER"));

    if (game.categories.includes("racing")) {
      const racingRuns = await this.prisma.gameSession.count({ where: { userId, status: "COMPLETED", game: { categories: { some: { category: { slug: "racing" } } } } } });
      if (racingRuns >= 10) push(await this.unlock(userId, "SPEED_MASTER"));
      const top = await this.prisma.gameScore.findFirst({ where: { gameId: game.id }, orderBy: [{ score: "desc" }, { createdAt: "asc" }], select: { userId: true, score: true } });
      if (top && top.userId === userId && top.score === score) push(await this.unlock(userId, "RACING_CHAMPION"));
    }
    if (won && game.categories.some((c) => c === "puzzle" || c === "logic" || c === "brain")) {
      const puzzleWins = await this.prisma.gameSession.count({
        where: { userId, status: "COMPLETED", won: true, game: { categories: { some: { category: { slug: { in: ["puzzle", "logic", "brain"] } } } } } },
      });
      if (puzzleWins >= 10) push(await this.unlock(userId, "PUZZLE_EXPERT"));
    }
    return unlocked;
  }

  /** Called when a multiplayer match finishes. */
  async afterMatch(userId: string, result: "WIN" | "LOSS" | "DRAW", matchId: string) {
    await this.prisma.userStats.upsert({
      where: { userId },
      create: { userId, gamesPlayed: 1, wins: result === "WIN" ? 1 : 0, losses: result === "LOSS" ? 1 : 0, draws: result === "DRAW" ? 1 : 0 },
      update: {
        gamesPlayed: { increment: 1 },
        ...(result === "WIN" ? { wins: { increment: 1 } } : result === "LOSS" ? { losses: { increment: 1 } } : { draws: { increment: 1 } }),
      },
    });
    await this.touchStreak(userId);
    await this.awardXp(userId, result === "WIN" ? 40 : result === "DRAW" ? 20 : 10, "MATCH", matchId);
    await this.unlock(userId, "MULTIPLAYER_DEBUT");
    if (result === "WIN") {
      await this.unlock(userId, "FIRST_WIN");
      const wins = await this.prisma.matchParticipant.count({ where: { userId, result: "WIN" } });
      if (wins >= 10) await this.unlock(userId, "MULTIPLAYER_LEGEND");
    }
  }

  static seedAchievements() { return ACHIEVEMENTS; }
}
