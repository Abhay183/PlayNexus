import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { appCache } from "../common/cache";
import { addDays, dayKey, utcDay } from "../common/dates";
import { NotificationsService } from "../notifications/notifications.service";
import { PrismaService } from "../prisma/prisma.service";
import { ACHIEVEMENTS, type AchievementCode } from "./achievements";
import { liveStreak, nextStreak, pickDailyGames, seedForDay, SWEEP_BONUS_XP, targetFor, TIER_ORDER, TIERS } from "./daily-challenges";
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

  /**
   * Today's challenges, one per tier (Easy, Medium, Hard), created on first request of the UTC day. The public part is
   * cached per day; `completed` is filled in per player.
   */
  async todaysChallenges(userId?: string) {
    const day = dayKey();
    const list = await appCache.wrap(`challenges:${day}`, 5 * 60_000, () => this.ensureChallenges(utcDay()));
    const done = userId && list.length
      ? new Set((await this.prisma.challengeCompletion.findMany({ where: { userId, challengeId: { in: list.map((c) => c.id) } }, select: { challengeId: true } })).map((c) => c.challengeId))
      : new Set<string>();
    return list.map((c) => ({ ...c, completed: done.has(c.id) }));
  }

  private async loadChallenges(date: Date) {
    const rows = await this.prisma.dailyChallenge.findMany({
      where: { date },
      include: { game: { select: { slug: true, title: true, thumbnailUrl: true, accentColor: true, moduleKey: true } } },
    });
    const resetsAt = addDays(date, 1).toISOString();
    return rows
      .sort((a, b) => TIER_ORDER[a.tier] - TIER_ORDER[b.tier])
      .map((c) => ({
        id: c.id, date: c.date, tier: c.tier, targetScore: c.targetScore, xpReward: c.xpReward, resetsAt,
        game: { slug: c.game.slug, title: c.game.title, thumbnailUrl: c.game.thumbnailUrl, accentColor: c.game.accentColor, moduleKey: c.game.moduleKey },
      }));
  }

  /** Creates the day's challenges if they don't exist yet. Deterministic, so concurrent first requests agree. */
  private async ensureChallenges(date: Date) {
    const existing = await this.loadChallenges(date);
    if (existing.length) return existing;
    const games = await this.prisma.game.findMany({
      where: { status: "ACTIVE", singlePlayer: true, scoreOrder: "HIGHER_IS_BETTER" },
      select: { id: true, maxScorePerSecond: true, maxScore: true, categories: { select: { category: { select: { slug: true } } }, take: 1 } },
    });
    if (!games.length) return [];
    const yesterday = await this.prisma.dailyChallenge.findMany({ where: { date: addDays(date, -1) }, select: { gameId: true } });
    const picks = pickDailyGames(
      games.map((g) => ({ ...g, category: g.categories[0]?.category.slug ?? null })),
      seedForDay(dayKey(date)), TIERS.length, new Set(yesterday.map((y) => y.gameId)),
    );
    const since = addDays(date, -30);
    await Promise.all(picks.map(async (g, i) => {
      const t = TIERS[i];
      const scores = await this.prisma.gameScore.findMany({ where: { gameId: g.id, createdAt: { gte: since } }, select: { score: true }, orderBy: { score: "asc" }, take: 2000 });
      const targetScore = targetFor(t.tier, scores.map((x) => x.score), g.maxScorePerSecond, g.maxScore);
      await this.prisma.dailyChallenge.upsert({
        where: { date_gameId: { date, gameId: g.id } },
        create: { date, gameId: g.id, tier: t.tier, targetScore, xpReward: t.xp },
        update: {},
      });
    }));
    return this.loadChallenges(date);
  }

  /**
   * Called after every accepted signed-in run. Completes today's challenge for that game if the score reaches the
   * target, extends the challenge streak and grants the all-three bonus once the day is cleared.
   */
  async checkChallenge(userId: string, gameId: string, score: number) {
    const today = utcDay();
    const ch = await this.prisma.dailyChallenge.findUnique({ where: { date_gameId: { date: today, gameId } } });
    if (!ch || score < ch.targetScore) return null;
    try {
      await this.prisma.challengeCompletion.create({ data: { userId, challengeId: ch.id } });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return null;
      throw e;
    }
    await this.awardXp(userId, ch.xpReward, "CHALLENGE", ch.id);
    await this.unlock(userId, "CHALLENGER");

    const stats = await this.prisma.userStats.upsert({ where: { userId }, create: { userId }, update: {} });
    const last = stats.lastChallengeDate ? utcDay(stats.lastChallengeDate) : null;
    const next = nextStreak(last, today, stats.challengeStreak);
    if (next.extended) {
      await this.prisma.userStats.update({
        where: { userId },
        data: { challengeStreak: next.current, bestChallengeStreak: Math.max(stats.bestChallengeStreak, next.current), lastChallengeDate: today },
      });
    }

    const [total, mine] = await Promise.all([
      this.prisma.dailyChallenge.count({ where: { date: today } }),
      this.prisma.challengeCompletion.count({ where: { userId, challenge: { date: today } } }),
    ]);
    let sweepBonus: number | null = null;
    if (total > 0 && mine >= total) {
      const res = await this.awardXp(userId, SWEEP_BONUS_XP, "CHALLENGE_SWEEP", dayKey(today));
      if (res.granted) {
        sweepBonus = res.granted;
        await this.notifications.notify(userId, "ACHIEVEMENT", "All of today's challenges done", { body: `+${res.granted} XP bonus. New challenges at midnight UTC.`, link: "/challenges" });
      }
    }
    return { challengeId: ch.id, xpReward: ch.xpReward, tier: ch.tier, streak: next.current, remaining: Math.max(0, total - mine), sweepBonus };
  }

  /** The signed-in player's challenge record: streak, today's progress and the last 14 days. */
  async challengeSummary(userId: string) {
    const today = utcDay();
    const from = addDays(today, -13);
    const [stats, days, totalCompleted, xp, sweep] = await Promise.all([
      this.prisma.userStats.findUnique({ where: { userId }, select: { challengeStreak: true, bestChallengeStreak: true, lastChallengeDate: true } }),
      this.prisma.dailyChallenge.findMany({ where: { date: { gte: from, lte: today } }, select: { date: true, _count: { select: { completions: { where: { userId } } } } } }),
      this.prisma.challengeCompletion.count({ where: { userId } }),
      this.prisma.xpEvent.aggregate({ where: { userId, reason: { in: ["CHALLENGE", "CHALLENGE_SWEEP"] } }, _sum: { amount: true } }),
      this.prisma.xpEvent.findUnique({ where: { userId_reason_refKey: { userId, reason: "CHALLENGE_SWEEP", refKey: dayKey(today) } }, select: { amount: true } }),
    ]);
    const byDay = new Map<string, { total: number; completed: number }>();
    for (const d of days) {
      const k = dayKey(d.date);
      const cur = byDay.get(k) ?? { total: 0, completed: 0 };
      byDay.set(k, { total: cur.total + 1, completed: cur.completed + d._count.completions });
    }
    const history = Array.from({ length: 14 }, (_, i) => {
      const k = dayKey(addDays(from, i));
      return { date: k, ...(byDay.get(k) ?? { total: 0, completed: 0 }) };
    });
    const last = stats?.lastChallengeDate ? utcDay(stats.lastChallengeDate) : null;
    const todayRow = history[history.length - 1];
    return {
      streak: liveStreak(last, today, stats?.challengeStreak ?? 0),
      bestStreak: stats?.bestChallengeStreak ?? 0,
      /** True when today hasn't counted yet but yesterday did: finishing one today keeps the streak alive. */
      streakAtRisk: !!last && +last === +addDays(today, -1),
      today: { completed: todayRow.completed, total: todayRow.total, sweepBonus: SWEEP_BONUS_XP, sweepClaimed: !!sweep },
      totalCompleted,
      xpEarned: xp._sum.amount ?? 0,
      history,
      resetsAt: addDays(today, 1).toISOString(),
    };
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
