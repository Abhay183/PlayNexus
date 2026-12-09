import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { appCache } from "../common/cache";
import { periodStart, type Period } from "../common/dates";
import { PrismaService } from "../prisma/prisma.service";

const PAGE = 25;
const TTL = 30_000;

type Row = { userId: string; value: number };

/** All rankings are computed from stored records (XpEvent, UserStats, GameScore) – never synthesised. */
@Injectable()
export class LeaderboardsService {
  constructor(private prisma: PrismaService) {}

  private async hydrate(rows: Row[], offset: number) {
    const users = await this.prisma.user.findMany({
      where: { id: { in: rows.map((r) => r.userId) } },
      select: {
        id: true, username: true,
        profile: { select: { displayName: true, avatarUrl: true } },
        stats: { select: { xp: true, level: true, wins: true } },
        _count: { select: { achievements: true } },
      },
    });
    const byId = new Map(users.map((u) => [u.id, u]));
    return rows
      .filter((r) => byId.has(r.userId))
      .map((r, i) => {
        const u = byId.get(r.userId)!;
        return {
          rank: offset + i + 1,
          userId: u.id,
          username: u.username,
          displayName: u.profile?.displayName ?? u.username,
          avatarUrl: u.profile?.avatarUrl ?? null,
          value: r.value,
          xp: u.stats?.xp ?? 0,
          level: u.stats?.level ?? 1,
          wins: u.stats?.wins ?? 0,
          achievements: u._count.achievements,
        };
      });
  }

  global(period: Period, page: number) {
    return appCache.wrap(`lb:global:${period}:${page}`, TTL, async () => {
      const offset = (page - 1) * PAGE;
      const since = periodStart(period);
      let rows: Row[];
      let total: number;
      if (!since) {
        const where: Prisma.UserStatsWhereInput = { xp: { gt: 0 }, user: { status: "ACTIVE" } };
        const [t, stats] = await Promise.all([
          this.prisma.userStats.count({ where }),
          this.prisma.userStats.findMany({ where, orderBy: [{ xp: "desc" }, { updatedAt: "asc" }], skip: offset, take: PAGE, select: { userId: true, xp: true } }),
        ]);
        total = t;
        rows = stats.map((s) => ({ userId: s.userId, value: s.xp }));
      } else {
        rows = await this.prisma.$queryRaw<Row[]>`
          SELECT e."userId", SUM(e.amount)::int AS value
          FROM "XpEvent" e JOIN "User" u ON u.id = e."userId"
          WHERE e."createdAt" >= ${since} AND u.status = 'ACTIVE'
          GROUP BY e."userId" ORDER BY value DESC, MIN(e."createdAt") ASC
          LIMIT ${PAGE} OFFSET ${offset}`;
        const [{ count }] = await this.prisma.$queryRaw<{ count: number }[]>`
          SELECT COUNT(DISTINCT e."userId")::int AS count FROM "XpEvent" e JOIN "User" u ON u.id = e."userId"
          WHERE e."createdAt" >= ${since} AND u.status = 'ACTIVE'`;
        total = count;
      }
      return { period, metric: "xp", page, pageSize: PAGE, total, totalPages: Math.max(1, Math.ceil(total / PAGE)), items: await this.hydrate(rows, offset) };
    });
  }

  async game(slug: string, period: Period, page: number) {
    const game = await this.prisma.game.findFirst({ where: { slug, status: "ACTIVE" }, select: { id: true, title: true, scoreOrder: true } });
    if (!game) throw new NotFoundException("Game not found");
    return appCache.wrap(`lb:game:${slug}:${period}:${page}`, TTL, async () => {
      const offset = (page - 1) * PAGE;
      const since = periodStart(period) ?? new Date(0);
      const lower = game.scoreOrder === "LOWER_IS_BETTER";
      const rows = lower
        ? await this.prisma.$queryRaw<Row[]>`
            SELECT s."userId", MIN(s.score)::int AS value FROM "GameScore" s JOIN "User" u ON u.id = s."userId"
            WHERE s."gameId" = ${game.id} AND s."createdAt" >= ${since} AND u.status = 'ACTIVE'
            GROUP BY s."userId" ORDER BY value ASC, MIN(s."createdAt") ASC LIMIT ${PAGE} OFFSET ${offset}`
        : await this.prisma.$queryRaw<Row[]>`
            SELECT s."userId", MAX(s.score)::int AS value FROM "GameScore" s JOIN "User" u ON u.id = s."userId"
            WHERE s."gameId" = ${game.id} AND s."createdAt" >= ${since} AND u.status = 'ACTIVE'
            GROUP BY s."userId" ORDER BY value DESC, MIN(s."createdAt") ASC LIMIT ${PAGE} OFFSET ${offset}`;
      const [{ count }] = await this.prisma.$queryRaw<{ count: number }[]>`
        SELECT COUNT(DISTINCT s."userId")::int AS count FROM "GameScore" s JOIN "User" u ON u.id = s."userId"
        WHERE s."gameId" = ${game.id} AND s."createdAt" >= ${since} AND u.status = 'ACTIVE'`;
      return {
        period, metric: "score", game: { slug, title: game.title }, page, pageSize: PAGE, total: count,
        totalPages: Math.max(1, Math.ceil(count / PAGE)), items: await this.hydrate(rows, offset),
      };
    });
  }

  async friends(userId: string) {
    const friends = await this.prisma.friendship.findMany({ where: { userId }, select: { friendId: true } });
    const ids = [userId, ...friends.map((f) => f.friendId)];
    const stats = await this.prisma.userStats.findMany({ where: { userId: { in: ids } }, orderBy: { xp: "desc" }, select: { userId: true, xp: true } });
    return { metric: "xp", items: await this.hydrate(stats.map((s) => ({ userId: s.userId, value: s.xp })), 0) };
  }

  async rankOf(userId: string) {
    const me = await this.prisma.userStats.findUnique({ where: { userId } });
    if (!me || me.xp === 0) return { rank: null, of: await this.prisma.userStats.count({ where: { xp: { gt: 0 } } }) };
    const [ahead, of] = await Promise.all([
      this.prisma.userStats.count({ where: { xp: { gt: me.xp }, user: { status: "ACTIVE" } } }),
      this.prisma.userStats.count({ where: { xp: { gt: 0 }, user: { status: "ACTIVE" } } }),
    ]);
    return { rank: ahead + 1, of };
  }

  static parsePeriod(p?: string): Period {
    if (!p) return "all";
    if (p === "all" || p === "daily" || p === "weekly" || p === "monthly") return p;
    throw new BadRequestException("Invalid period");
  }
}
