import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { appCache } from "../common/cache";
import { utcDay } from "../common/dates";
import { PrismaService } from "../prisma/prisma.service";
import { DAILY_GAME_XP_CAP, xpForRun } from "../progression/levels";
import { ProgressionService } from "../progression/progression.service";
import { replayVerifier, sessionSeed } from "./replays";
import { validateScore, type ValidationResult } from "./score-validation";
import type { FinishSessionDto, StartSessionDto } from "./sessions.dto";

@Injectable()
export class SessionsService {
  constructor(private prisma: PrismaService, private progression: ProgressionService) {}

  async start(dto: StartSessionDto, userId?: string) {
    const game = await this.prisma.game.findFirst({ where: { slug: dto.gameSlug, status: "ACTIVE" }, select: { id: true } });
    if (!game) throw new NotFoundException("Game not found");
    const [session] = await this.prisma.$transaction([
      this.prisma.gameSession.create({ data: { gameId: game.id, userId: userId ?? null, difficulty: dto.difficulty ?? "NORMAL" }, select: { id: true, startedAt: true } }),
      this.prisma.game.update({ where: { id: game.id }, data: { playCount: { increment: 1 } } }),
    ]);
    // Deterministic games deal from this seed; the server re-derives it to verify the replay.
    return { ...session, seed: sessionSeed(session.id) };
  }

  async finish(sessionId: string, dto: FinishSessionDto, userId?: string) {
    const session = await this.prisma.gameSession.findUnique({
      where: { id: sessionId },
      include: { game: { select: { id: true, slug: true, title: true, moduleKey: true, minSessionSec: true, maxScore: true, maxScorePerSecond: true, scoreOrder: true, categories: { select: { category: { select: { slug: true } } } } } } },
    });
    if (!session) throw new NotFoundException("Session not found");
    if (session.status !== "STARTED") throw new BadRequestException("Session already finished");
    if (session.userId && session.userId !== userId) throw new ForbiddenException("Not your session");

    const endedAt = new Date();
    const durationSec = Math.round((endedAt.getTime() - session.startedAt.getTime()) / 1000);
    let verdict: ValidationResult = validateScore(dto.score, durationSec, session.game);
    // Replay-verified games: the round is re-played from the session seed; the client's claim must match it exactly.
    const verify = replayVerifier(session.game.moduleKey);
    if (verify && verdict.ok) {
      const replay = verify(sessionSeed(session.id), session.difficulty, dto.proof);
      if (!replay.ok) verdict = { ok: false, reason: replay.reason };
      else if (replay.score !== dto.score || replay.won !== (dto.won ?? false)) verdict = { ok: false, reason: "replay_mismatch" };
    }

    // Atomically claim the session so double submissions cannot both succeed.
    const claimed = await this.prisma.gameSession.updateMany({
      where: { id: session.id, status: "STARTED" },
      data: {
        status: verdict.ok ? "COMPLETED" : "REJECTED",
        endedAt, durationSec, score: dto.score, won: dto.won ?? null,
        rejectReason: verdict.ok ? null : verdict.reason,
      },
    });
    if (!claimed.count) throw new BadRequestException("Session already finished");

    if (!verdict.ok) return { accepted: false, reason: verdict.reason };
    // Guest sessions count plays but never enter leaderboards or progression.
    if (!session.userId) return { accepted: true, saved: false };

    const uid = session.userId;
    const prevBest = await this.prisma.gameScore.aggregate({ where: { userId: uid, gameId: session.game.id }, _max: { score: true } });
    await this.prisma.gameScore.create({ data: { sessionId: session.id, userId: uid, gameId: session.game.id, score: dto.score, difficulty: session.difficulty } });
    await this.prisma.userStats.upsert({
      where: { userId: uid },
      create: { userId: uid, gamesPlayed: 1, playtimeSec: durationSec, wins: dto.won ? 1 : 0 },
      update: { gamesPlayed: { increment: 1 }, playtimeSec: { increment: durationSec }, ...(dto.won ? { wins: { increment: 1 } } : {}) },
    });
    await this.progression.touchStreak(uid);

    // XP with a daily cap on game-run XP.
    const todaysGameXp = await this.prisma.xpEvent.aggregate({ where: { userId: uid, reason: "GAME_COMPLETED", createdAt: { gte: utcDay() } }, _sum: { amount: true } });
    const room = Math.max(0, DAILY_GAME_XP_CAP - (todaysGameXp._sum.amount ?? 0));
    const xp = await this.progression.awardXp(uid, Math.min(room, xpForRun(durationSec, dto.won)), "GAME_COMPLETED", session.id);

    const categories = session.game.categories.map((c) => c.category.slug);
    const newAchievements = await this.progression.afterRun(uid, { id: session.game.id, categories }, dto.won, dto.score);
    const challenge = await this.progression.checkChallenge(uid, session.game.id, dto.score);
    appCache.invalidate(`lb:game:${session.game.slug}`);
    appCache.invalidate(`game:${session.game.slug}`); // game page stats (record, players)

    const previous = prevBest._max.score;
    return {
      accepted: true,
      saved: true,
      score: dto.score,
      personalBest: previous === null ? dto.score : Math.max(previous, dto.score),
      isNewBest: previous === null || dto.score > previous,
      xpGained: xp.granted,
      xpCapped: room === 0,
      levelUp: xp.levelUp,
      newAchievements,
      challengeCompleted: challenge,
    };
  }

  async history(userId: string, page: number) {
    const where = { userId, status: { in: ["COMPLETED" as const, "REJECTED" as const] } };
    const [total, items] = await Promise.all([
      this.prisma.gameSession.count({ where }),
      this.prisma.gameSession.findMany({
        where, orderBy: { startedAt: "desc" }, skip: (page - 1) * 20, take: 20,
        select: { id: true, startedAt: true, durationSec: true, score: true, won: true, status: true, difficulty: true, rejectReason: true, game: { select: { slug: true, title: true, thumbnailUrl: true, accentColor: true } } },
      }),
    ]);
    return { items, total, page, pageSize: 20, totalPages: Math.max(1, Math.ceil(total / 20)) };
  }

  /** Distinct recently played games (for "Continue playing"). */
  async recent(userId: string) {
    const rows = await this.prisma.gameSession.findMany({
      where: { userId }, orderBy: { startedAt: "desc" }, distinct: ["gameId"], take: 12,
      select: { startedAt: true, game: { select: { slug: true, title: true, thumbnailUrl: true, accentColor: true, shortDescription: true, status: true, moduleKey: true, multiplayer: true } } },
    });
    return rows.filter((r) => r.game.status === "ACTIVE").map((r) => ({ lastPlayedAt: r.startedAt, ...r.game }));
  }

  async personalBests(userId: string) {
    const rows = await this.prisma.gameScore.groupBy({ by: ["gameId"], where: { userId }, _max: { score: true }, _count: { _all: true } });
    const games = await this.prisma.game.findMany({ where: { id: { in: rows.map((r) => r.gameId) } }, select: { id: true, slug: true, title: true, thumbnailUrl: true, accentColor: true } });
    const byId = new Map(games.map((g) => [g.id, g]));
    return rows
      .map((r) => ({ game: byId.get(r.gameId)!, best: r._max.score ?? 0, runs: r._count._all }))
      .filter((r) => r.game)
      .sort((a, b) => b.runs - a.runs);
  }
}
