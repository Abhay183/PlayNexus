import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { forgetUser } from "../common/session-cache";
import { Prisma, type Role } from "@prisma/client";
import { AuditService } from "../common/audit.service";
import { appCache } from "../common/cache";
import { addDays, utcDay } from "../common/dates";
import { ROLE_RANK } from "../common/permissions";
import type { AuthUser } from "../common/types";
import { MediaService } from "../media/media.service";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import type { AnnouncementDto, AnnouncementPatchDto, ReportUpdateDto, UpdateCategoryDto, UpdateGameDto } from "./admin.dto";

@Injectable()
export class AdminService {
  constructor(private prisma: PrismaService, private audit: AuditService, private media: MediaService, private realtime: RealtimeService) {}

  /** All numbers come from stored records. */
  async overview() {
    const today = utcDay();
    const since30 = addDays(today, -29);
    const [users, activeUsers24h, games, activeGames, sessions, sessionsToday, matches, matchesToday, openReports, tournamentEntries] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { lastSeenAt: { gte: new Date(Date.now() - 86_400_000) } } }),
      this.prisma.game.count(),
      this.prisma.game.count({ where: { status: "ACTIVE" } }),
      this.prisma.gameSession.count(),
      this.prisma.gameSession.count({ where: { startedAt: { gte: today } } }),
      this.prisma.multiplayerMatch.count({ where: { status: "COMPLETED" } }),
      this.prisma.multiplayerMatch.count({ where: { startedAt: { gte: today } } }),
      this.prisma.userReport.count({ where: { status: { in: ["OPEN", "REVIEWING"] } } }),
      this.prisma.tournamentParticipant.count(),
    ]);
    const [signups, dau, mau, avgDuration, topGames, categories] = await Promise.all([
      this.prisma.$queryRaw<{ day: Date; n: number }[]>`
        SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::int AS n FROM "User" WHERE "createdAt" >= ${since30} GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<{ day: Date; n: number }[]>`
        SELECT date_trunc('day', "startedAt") AS day, COUNT(DISTINCT "userId")::int AS n FROM "GameSession"
        WHERE "startedAt" >= ${since30} AND "userId" IS NOT NULL GROUP BY 1 ORDER BY 1`,
      this.prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(DISTINCT "userId")::int AS n FROM "GameSession" WHERE "startedAt" >= ${since30} AND "userId" IS NOT NULL`,
      this.prisma.gameSession.aggregate({ where: { status: "COMPLETED", startedAt: { gte: since30 } }, _avg: { durationSec: true } }),
      this.prisma.$queryRaw<{ slug: string; title: string; plays: number; players: number }[]>`
        SELECT g.slug, g.title, COUNT(s.id)::int AS plays, COUNT(DISTINCT s."userId")::int AS players
        FROM "GameSession" s JOIN "Game" g ON g.id = s."gameId" WHERE s."startedAt" >= ${since30}
        GROUP BY g.id ORDER BY plays DESC LIMIT 10`,
      this.prisma.$queryRaw<{ name: string; plays: number }[]>`
        SELECT c.name, COUNT(s.id)::int AS plays FROM "GameSession" s
        JOIN "GameOnCategory" gc ON gc."gameId" = s."gameId" AND gc."primary" = true
        JOIN "GameCategory" c ON c.id = gc."categoryId"
        WHERE s."startedAt" >= ${since30} GROUP BY c.id ORDER BY plays DESC LIMIT 8`,
    ]);
    // Retention: of users who played 8–14 days ago, how many played in the last 7 days.
    const [ret] = await this.prisma.$queryRaw<{ cohort: number; retained: number }[]>`
      WITH cohort AS (SELECT DISTINCT "userId" FROM "GameSession" WHERE "userId" IS NOT NULL AND "startedAt" >= ${addDays(today, -13)} AND "startedAt" < ${addDays(today, -6)}),
           recent AS (SELECT DISTINCT "userId" FROM "GameSession" WHERE "userId" IS NOT NULL AND "startedAt" >= ${addDays(today, -6)})
      SELECT (SELECT COUNT(*) FROM cohort)::int AS cohort, (SELECT COUNT(*) FROM cohort c JOIN recent r USING ("userId"))::int AS retained`;

    const series = (rows: { day: Date; n: number }[]) => {
      const map = new Map(rows.map((r) => [new Date(r.day).toISOString().slice(0, 10), r.n]));
      return Array.from({ length: 30 }, (_, i) => {
        const d = addDays(since30, i).toISOString().slice(0, 10);
        return { date: d, value: map.get(d) ?? 0 };
      });
    };
    return {
      totals: {
        users, activeUsers24h, games, activeGames, sessions, sessionsToday, multiplayerMatches: matches, matchesToday, openReports,
        tournamentEntries, onlineNow: this.realtime.onlineCount(), mau: mau[0]?.n ?? 0, avgSessionSec: Math.round(avgDuration._avg.durationSec ?? 0),
      },
      retention: { cohort: ret.cohort, retained: ret.retained, rate: ret.cohort ? Math.round((ret.retained / ret.cohort) * 1000) / 10 : null },
      signups: series(signups),
      dau: series(dau),
      topGames,
      categories,
    };
  }

  /* ---------- games ---------- */
  async games() {
    const rows = await this.prisma.game.findMany({
      orderBy: { title: "asc" },
      select: {
        id: true, slug: true, title: true, shortDescription: true, description: true, instructions: true, status: true, featured: true, difficulty: true,
        accentColor: true, thumbnailUrl: true, moduleKey: true, multiplayer: true, playCount: true, ratingSum: true, ratingCount: true,
        maxScore: true, maxScorePerSecond: true, minSessionSec: true, createdAt: true,
        categories: { select: { primary: true, category: { select: { slug: true, name: true } } } },
        _count: { select: { sessions: { where: { status: "REJECTED" } } } },
      },
    });
    return rows.map(({ _count, ...g }) => ({ ...g, rejectedSessions: _count.sessions }));
  }

  async updateGame(actor: AuthUser, id: string, dto: UpdateGameDto, ip?: string) {
    const game = await this.prisma.game.findUnique({ where: { id } });
    if (!game) throw new NotFoundException("Game not found");
    const { categorySlugs, ...data } = dto;
    await this.prisma.$transaction(async (tx) => {
      await tx.game.update({ where: { id }, data });
      if (categorySlugs) {
        if (!categorySlugs.length) throw new BadRequestException("A game needs at least one category");
        const cats = await tx.gameCategory.findMany({ where: { slug: { in: categorySlugs } } });
        if (cats.length !== new Set(categorySlugs).size) throw new BadRequestException("Unknown category");
        await tx.gameOnCategory.deleteMany({ where: { gameId: id } });
        await tx.gameOnCategory.createMany({ data: categorySlugs.map((slug, i) => ({ gameId: id, categoryId: cats.find((c) => c.slug === slug)!.id, primary: i === 0 })) });
      }
    });
    appCache.invalidate("home"); appCache.invalidate("categories"); appCache.invalidate("trending"); appCache.invalidate("game:");
    await this.audit.record(actor.id, "game.update", "Game", id, dto as unknown as Prisma.InputJsonValue, ip);
    return { ok: true };
  }

  async setThumbnail(actor: AuthUser, id: string, file: Express.Multer.File | undefined) {
    const game = await this.prisma.game.findUnique({ where: { id } });
    if (!game) throw new NotFoundException("Game not found");
    const stored = await this.media.store(file, "thumbnail", actor.id);
    await this.prisma.$transaction([
      this.prisma.game.update({ where: { id }, data: { thumbnailUrl: stored.url } }),
      this.prisma.gameAsset.create({ data: { gameId: id, kind: "thumbnail", url: stored.url } }),
    ]);
    appCache.invalidate("home"); appCache.invalidate("game:");
    await this.audit.record(actor.id, "game.thumbnail", "Game", id, { url: stored.url });
    return { thumbnailUrl: stored.url };
  }

  async resetThumbnail(actor: AuthUser, id: string) {
    const game = await this.prisma.game.findUnique({ where: { id } });
    if (!game) throw new NotFoundException("Game not found");
    await this.prisma.game.update({ where: { id }, data: { thumbnailUrl: `/games/${game.moduleKey}/thumb.svg` } });
    appCache.invalidate("home"); appCache.invalidate("game:");
    await this.audit.record(actor.id, "game.thumbnail_reset", "Game", id);
    return { ok: true };
  }

  async updateCategory(actor: AuthUser, slug: string, dto: UpdateCategoryDto) {
    const c = await this.prisma.gameCategory.findUnique({ where: { slug } });
    if (!c) throw new NotFoundException("Category not found");
    await this.prisma.gameCategory.update({ where: { slug }, data: dto });
    appCache.invalidate("categories");
    await this.audit.record(actor.id, "category.update", "GameCategory", c.id, dto as unknown as Prisma.InputJsonValue);
    return { ok: true };
  }

  /* ---------- users ---------- */
  async users(q: string, page: number, status?: string, role?: string) {
    const where: Prisma.UserWhereInput = {};
    if (q) where.OR = [{ username: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }];
    if (status && ["ACTIVE", "SUSPENDED", "BANNED"].includes(status)) where.status = status as Prisma.UserWhereInput["status"];
    if (role && ["USER", "SUPPORT", "MODERATOR", "ADMIN", "SUPER_ADMIN"].includes(role)) where.role = role as Role;
    const [total, items] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 25, take: 25,
        select: {
          id: true, email: true, username: true, role: true, status: true, createdAt: true, lastSeenAt: true, emailVerifiedAt: true,
          stats: { select: { xp: true, level: true, gamesPlayed: true } }, _count: { select: { reportsAgainst: true } },
        },
      }),
    ]);
    return { items, total, page, pageSize: 25, totalPages: Math.max(1, Math.ceil(total / 25)) };
  }

  private async target(actor: AuthUser, id: string) {
    if (actor.id === id) throw new ForbiddenException("You can't change your own account here");
    const user = await this.prisma.user.findUnique({ where: { id }, select: { id: true, role: true, username: true } });
    if (!user) throw new NotFoundException("User not found");
    if (ROLE_RANK[user.role] >= ROLE_RANK[actor.role]) throw new ForbiddenException("You can't modify a user with an equal or higher role");
    return user;
  }

  async setStatus(actor: AuthUser, id: string, status: "ACTIVE" | "SUSPENDED" | "BANNED", reason: string | undefined, ip?: string) {
    const user = await this.target(actor, id);
    await this.prisma.user.update({ where: { id }, data: { status } });
    forgetUser(id);
    if (status !== "ACTIVE") {
      await this.prisma.authSession.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      this.realtime.toUser(id, "account:status", { status });
    }
    appCache.invalidate("lb:");
    await this.audit.record(actor.id, `user.${status.toLowerCase()}`, "User", id, { username: user.username, reason: reason ?? null }, ip);
    return { ok: true };
  }

  async setRole(actor: AuthUser, id: string, role: Role, ip?: string) {
    const user = await this.target(actor, id);
    if (ROLE_RANK[role] >= ROLE_RANK[actor.role]) throw new ForbiddenException("You can't grant a role equal to or above your own");
    await this.prisma.user.update({ where: { id }, data: { role } });
    forgetUser(id);
    await this.audit.record(actor.id, "user.role", "User", id, { username: user.username, from: user.role, to: role }, ip);
    return { ok: true };
  }

  /* ---------- reports ---------- */
  async reports(status: string | undefined, page: number) {
    const where: Prisma.UserReportWhereInput = status && ["OPEN", "REVIEWING", "RESOLVED", "DISMISSED"].includes(status) ? { status: status as Prisma.UserReportWhereInput["status"] } : {};
    const [total, items] = await Promise.all([
      this.prisma.userReport.count({ where }),
      this.prisma.userReport.findMany({
        where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 25, take: 25,
        include: {
          reporter: { select: { username: true } },
          targetUser: { select: { id: true, username: true, status: true } },
          targetGame: { select: { slug: true, title: true } },
          resolvedBy: { select: { username: true } },
        },
      }),
    ]);
    return { items, total, page, pageSize: 25, totalPages: Math.max(1, Math.ceil(total / 25)) };
  }

  async updateReport(actor: AuthUser, id: string, dto: ReportUpdateDto) {
    const r = await this.prisma.userReport.findUnique({ where: { id } });
    if (!r) throw new NotFoundException("Report not found");
    const closing = dto.status === "RESOLVED" || dto.status === "DISMISSED";
    await this.prisma.userReport.update({
      where: { id },
      data: { status: dto.status, resolution: dto.resolution ?? r.resolution, resolvedById: closing ? actor.id : null, resolvedAt: closing ? new Date() : null },
    });
    await this.audit.record(actor.id, "report.update", "UserReport", id, { status: dto.status });
    return { ok: true };
  }

  /* ---------- content ---------- */
  announcements() { return this.prisma.announcement.findMany({ orderBy: { createdAt: "desc" } }); }

  async createAnnouncement(actor: AuthUser, dto: AnnouncementDto) {
    const a = await this.prisma.announcement.create({ data: { title: dto.title, body: dto.body, active: dto.active ?? true } });
    appCache.invalidate("announcements");
    await this.audit.record(actor.id, "announcement.create", "Announcement", a.id);
    return a;
  }

  async updateAnnouncement(actor: AuthUser, id: string, dto: AnnouncementPatchDto) {
    await this.prisma.announcement.update({ where: { id }, data: dto });
    appCache.invalidate("announcements");
    await this.audit.record(actor.id, "announcement.update", "Announcement", id, dto as unknown as Prisma.InputJsonValue);
    return { ok: true };
  }

  async deleteAnnouncement(actor: AuthUser, id: string) {
    await this.prisma.announcement.delete({ where: { id } });
    appCache.invalidate("announcements");
    await this.audit.record(actor.id, "announcement.delete", "Announcement", id);
    return { ok: true };
  }

  async auditLog(page: number, action?: string) {
    const where: Prisma.AuditLogWhereInput = action ? { action: { startsWith: action.slice(0, 40) } } : {};
    const [total, items] = await Promise.all([
      this.prisma.auditLog.count({ where }),
      this.prisma.auditLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 50, take: 50, include: { actor: { select: { username: true } } } }),
    ]);
    return { items, total, page, pageSize: 50, totalPages: Math.max(1, Math.ceil(total / 50)) };
  }
}
