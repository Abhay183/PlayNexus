import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { NotificationType } from "@prisma/client";
import { addDays, utcDay } from "../common/dates";
import { LeaderboardsService } from "../leaderboards/leaderboards.service";
import { MediaService } from "../media/media.service";
import { PrismaService } from "../prisma/prisma.service";
import { levelProgress } from "../progression/levels";
import { RealtimeService } from "../realtime/realtime.service";
import type { UpdateProfileDto } from "./users.dto";

@Injectable()
export class UsersService {
  constructor(private prisma: PrismaService, private lb: LeaderboardsService, private media: MediaService, private realtime: RealtimeService) {}

  async relationship(viewerId: string | undefined, targetId: string) {
    if (!viewerId || viewerId === targetId) return null;
    const [friend, outgoing, incoming, following, blocked, blockedBy] = await Promise.all([
      this.prisma.friendship.findUnique({ where: { userId_friendId: { userId: viewerId, friendId: targetId } } }),
      this.prisma.friendRequest.findFirst({ where: { fromId: viewerId, toId: targetId, status: "PENDING" } }),
      this.prisma.friendRequest.findFirst({ where: { fromId: targetId, toId: viewerId, status: "PENDING" } }),
      this.prisma.follow.findUnique({ where: { followerId_followingId: { followerId: viewerId, followingId: targetId } } }),
      this.prisma.block.findUnique({ where: { blockerId_blockedId: { blockerId: viewerId, blockedId: targetId } } }),
      this.prisma.block.findUnique({ where: { blockerId_blockedId: { blockerId: targetId, blockedId: viewerId } } }),
    ]);
    return {
      friend: !!friend, outgoingRequestId: outgoing?.id ?? null, incomingRequestId: incoming?.id ?? null,
      following: !!following, blocked: !!blocked, blockedBy: !!blockedBy,
    };
  }

  async publicProfile(username: string, viewerId?: string) {
    const user = await this.prisma.user.findFirst({
      where: { username: { equals: username, mode: "insensitive" }, status: { not: "BANNED" } },
      select: {
        id: true, username: true, createdAt: true, lastSeenAt: true, role: true,
        profile: true, stats: true,
        _count: { select: { followers: true, following: true, friendshipsA: true } },
      },
    });
    if (!user) throw new NotFoundException("Player not found");
    const rel = await this.relationship(viewerId, user.id);
    if (rel?.blockedBy) throw new NotFoundException("Player not found");
    const isSelf = viewerId === user.id;
    const canSeeDetails = isSelf || !user.profile?.isPrivate || rel?.friend;
    const stats = user.stats ?? { xp: 0, level: 1, gamesPlayed: 0, wins: 0, losses: 0, draws: 0, playtimeSec: 0, currentStreak: 0, longestStreak: 0 };

    const base = {
      id: user.id,
      username: user.username,
      displayName: user.profile?.displayName ?? user.username,
      avatarUrl: user.profile?.avatarUrl ?? null,
      bio: user.profile?.bio ?? null,
      country: user.profile?.country ?? null,
      role: user.role,
      joinedAt: user.createdAt,
      online: user.profile?.showOnlineStatus !== false && this.realtime.isOnline(user.id),
      isPrivate: !!user.profile?.isPrivate,
      level: levelProgress(stats.xp),
      counts: { followers: user._count.followers, following: user._count.following, friends: user._count.friendshipsA },
      relationship: rel,
      isSelf,
    };
    if (!canSeeDetails) return { ...base, restricted: true };

    const [achievements, bests, rank] = await Promise.all([
      this.prisma.userAchievement.findMany({ where: { userId: user.id }, orderBy: { unlockedAt: "desc" }, select: { unlockedAt: true, achievement: { select: { code: true, name: true, description: true, icon: true } } } }),
      this.prisma.gameScore.groupBy({ by: ["gameId"], where: { userId: user.id }, _max: { score: true }, orderBy: { _count: { gameId: "desc" } }, take: 6 }),
      this.lb.rankOf(user.id),
    ]);
    const games = await this.prisma.game.findMany({ where: { id: { in: bests.map((b) => b.gameId) } }, select: { id: true, slug: true, title: true, thumbnailUrl: true, accentColor: true } });
    const gmap = new Map(games.map((g) => [g.id, g]));
    return {
      ...base,
      restricted: false,
      stats: { gamesPlayed: stats.gamesPlayed, wins: stats.wins, losses: stats.losses, draws: stats.draws, playtimeSec: stats.playtimeSec, currentStreak: stats.currentStreak, longestStreak: stats.longestStreak },
      rank,
      achievements: achievements.map((a) => ({ ...a.achievement, unlockedAt: a.unlockedAt })),
      bests: bests.filter((b) => gmap.has(b.gameId)).map((b) => ({ game: gmap.get(b.gameId)!, best: b._max.score ?? 0 })),
    };
  }

  async search(q: string, viewerId?: string) {
    if (q.length < 2) return [];
    const users = await this.prisma.user.findMany({
      where: {
        status: "ACTIVE",
        id: viewerId ? { not: viewerId } : undefined,
        // Hide players who blocked the viewer (or whom the viewer blocked).
        ...(viewerId ? { blocking: { none: { blockedId: viewerId } }, blockedBy: { none: { blockerId: viewerId } } } : {}),
        OR: [{ username: { contains: q, mode: "insensitive" } }, { profile: { displayName: { contains: q, mode: "insensitive" } } }],
      },
      take: 10,
      select: { id: true, username: true, profile: { select: { displayName: true, avatarUrl: true } }, stats: { select: { level: true } } },
    });
    return users.map((u) => ({ id: u.id, username: u.username, displayName: u.profile?.displayName ?? u.username, avatarUrl: u.profile?.avatarUrl ?? null, level: u.stats?.level ?? 1 }));
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    if (dto.notificationPrefs) {
      const allowed = new Set<string>(Object.values(NotificationType));
      for (const [k, v] of Object.entries(dto.notificationPrefs)) {
        if (!allowed.has(k) || typeof v !== "boolean") throw new BadRequestException(`Invalid notification preference ${k}`);
      }
    }
    const { country, ...rest } = dto;
    await this.prisma.userProfile.update({ where: { userId }, data: { ...rest, ...(country !== undefined ? { country: country || null } : {}) } });
    return { ok: true };
  }

  async changeUsername(userId: string, username: string) {
    const taken = await this.prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" }, id: { not: userId } } });
    if (taken) throw new ConflictException("Username is taken");
    await this.prisma.user.update({ where: { id: userId }, data: { username } });
    return { ok: true, username };
  }

  async setAvatar(userId: string, file: Express.Multer.File | undefined) {
    const stored = await this.media.store(file, "avatar", userId);
    const prev = await this.prisma.userProfile.findUnique({ where: { userId }, select: { avatarUrl: true } });
    await this.prisma.userProfile.update({ where: { userId }, data: { avatarUrl: stored.url } });
    const prevId = prev?.avatarUrl?.match(/\/api\/media\/([a-z0-9]+)$/)?.[1];
    if (prevId) await this.media.remove(prevId);
    return { avatarUrl: stored.url };
  }

  async removeAvatar(userId: string) {
    const prev = await this.prisma.userProfile.findUnique({ where: { userId }, select: { avatarUrl: true } });
    await this.prisma.userProfile.update({ where: { userId }, data: { avatarUrl: null } });
    const prevId = prev?.avatarUrl?.match(/\/api\/media\/([a-z0-9]+)$/)?.[1];
    if (prevId) await this.media.remove(prevId);
    return { ok: true };
  }

  /** Everything the player dashboard needs, from stored data only. */
  async dashboard(userId: string) {
    const today = utcDay();
    const weekStart = addDays(today, -6);
    const [stats, rank, favorites, achievements, totalAchievements, sessions, xpEvents] = await Promise.all([
      this.prisma.userStats.upsert({ where: { userId }, create: { userId }, update: {} }),
      this.lb.rankOf(userId),
      this.prisma.gameFavorite.count({ where: { userId } }),
      this.prisma.userAchievement.findMany({ where: { userId }, orderBy: { unlockedAt: "desc" }, take: 6, select: { unlockedAt: true, achievement: { select: { code: true, name: true, icon: true, description: true } } } }),
      this.prisma.achievement.count(),
      this.prisma.gameSession.findMany({ where: { userId, status: "COMPLETED", startedAt: { gte: weekStart } }, select: { startedAt: true, durationSec: true, won: true } }),
      this.prisma.xpEvent.findMany({ where: { userId, createdAt: { gte: weekStart } }, select: { createdAt: true, amount: true } }),
    ]);
    const weekly = Array.from({ length: 7 }, (_, i) => {
      const day = addDays(weekStart, i);
      const next = addDays(day, 1);
      const inDay = <T extends { startedAt?: Date; createdAt?: Date }>(d: T) => {
        const t = (d.startedAt ?? d.createdAt)!;
        return t >= day && t < next;
      };
      const daySessions = sessions.filter(inDay);
      return {
        date: day.toISOString().slice(0, 10),
        games: daySessions.length,
        playtimeSec: daySessions.reduce((a, s) => a + (s.durationSec ?? 0), 0),
        wins: daySessions.filter((s) => s.won).length,
        xp: xpEvents.filter(inDay).reduce((a, e) => a + e.amount, 0),
      };
    });
    const decided = stats.wins + stats.losses;
    return {
      level: levelProgress(stats.xp),
      stats: {
        gamesPlayed: stats.gamesPlayed, playtimeSec: stats.playtimeSec, wins: stats.wins, losses: stats.losses, draws: stats.draws,
        winRate: decided > 0 ? Math.round((stats.wins / decided) * 1000) / 10 : null,
        currentStreak: stats.currentStreak, longestStreak: stats.longestStreak,
      },
      rank,
      favorites,
      achievements: { recent: achievements.map((a) => ({ ...a.achievement, unlockedAt: a.unlockedAt })), unlocked: await this.prisma.userAchievement.count({ where: { userId } }), total: totalAchievements },
      weekly,
    };
  }
}
