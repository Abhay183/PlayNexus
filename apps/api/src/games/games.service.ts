import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { appCache } from "../common/cache";
import { paginate } from "../common/types";
import { PrismaService } from "../prisma/prisma.service";
import type { ListGamesQuery, ReportDto, ReviewDto } from "./games.dto";
import { gameCardSelect, toGameCard } from "./games.mapper";

const ACTIVE = { status: "ACTIVE" } as const;
export const DISCOVERY_MIN_SAMPLES = 5;

@Injectable()
export class GamesService {
  constructor(private prisma: PrismaService) {}

  categories() {
    return appCache.wrap("categories", 60_000, async () => {
      const cats = await this.prisma.gameCategory.findMany({
        orderBy: { sortOrder: "asc" },
        select: { slug: true, name: true, description: true, icon: true, _count: { select: { games: { where: { game: ACTIVE } } } } },
      });
      return cats.map(({ _count, ...c }) => ({ ...c, gameCount: _count.games }));
    });
  }

  async category(slug: string) {
    const cat = (await this.categories()).find((c) => c.slug === slug);
    if (!cat) throw new NotFoundException("Category not found");
    return cat;
  }

  /** Play sessions per game in the last 7 days (real data). */
  private trendingCounts() {
    return appCache.wrap("trending-counts", 60_000, async () => {
      const since = new Date(Date.now() - 7 * 86_400_000);
      const rows = await this.prisma.gameSession.groupBy({ by: ["gameId"], where: { startedAt: { gte: since } }, _count: { _all: true } });
      return new Map(rows.map((r) => [r.gameId, r._count._all]));
    });
  }

  async list(q: ListGamesQuery) {
    const page = q.page ?? 1;
    const pageSize = q.pageSize ?? 24;
    const where: Prisma.GameWhereInput = { ...ACTIVE };
    if (q.q) {
      where.OR = [
        { title: { contains: q.q, mode: "insensitive" } },
        { shortDescription: { contains: q.q, mode: "insensitive" } },
        { description: { contains: q.q, mode: "insensitive" } },
      ];
    }
    if (q.category) where.categories = { some: { category: { slug: q.category } } };
    if (q.multiplayer !== undefined) where.multiplayer = q.multiplayer;
    if (q.difficulty) where.difficulty = q.difficulty;

    const sort = q.sort ?? "popular";
    if (sort === "trending") {
      // Small catalogue (hundreds of games) – sort in memory by recent sessions.
      const [rows, counts] = await Promise.all([this.prisma.game.findMany({ where, select: gameCardSelect }), this.trendingCounts()]);
      rows.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0) || b.playCount - a.playCount);
      const slice = rows.slice((page - 1) * pageSize, page * pageSize);
      return paginate(slice.map((g) => ({ ...toGameCard(g), recentPlays: counts.get(g.id) ?? 0 })), rows.length, page, pageSize);
    }

    const orderBy: Prisma.GameOrderByWithRelationInput[] =
      sort === "newest" ? [{ createdAt: "desc" }]
      : sort === "az" ? [{ title: "asc" }]
      : sort === "rating" ? [{ ratingCount: "desc" }, { ratingSum: "desc" }]
      : [{ playCount: "desc" }, { createdAt: "desc" }];

    const [total, rows] = await Promise.all([
      this.prisma.game.count({ where }),
      this.prisma.game.findMany({ where, orderBy, skip: (page - 1) * pageSize, take: pageSize, select: gameCardSelect }),
    ]);
    let items = rows.map(toGameCard);
    if (sort === "rating") {
      // Order by true average among the page; unrated games last.
      items = items.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
    }
    return paginate(items, total, page, pageSize);
  }

  home() {
    return appCache.wrap("home", 30_000, async () => {
      const all = await this.prisma.game.findMany({ where: ACTIVE, select: gameCardSelect });
      const counts = await this.trendingCounts();
      const cards = all.map(toGameCard);
      const inCat = (slug: string) => cards.filter((c) => c.categories.some((k) => k.slug === slug));
      const byPlays = [...cards].sort((a, b) => b.playCount - a.playCount);
      return {
        featured: cards.filter((c) => c.featured),
        trending: [...cards]
          .filter((c) => (counts.get(c.id) ?? 0) > 0)
          .sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))
          .slice(0, 12),
        mostPlayed: byPlays.filter((c) => c.playCount > 0).slice(0, 12),
        recentlyAdded: [...cards].sort((a, b) => +b.createdAt - +a.createdAt).slice(0, 12),
        topRated: cards.filter((c) => c.rating !== null).sort((a, b) => (b.rating ?? 0) - (a.rating ?? 0)).slice(0, 12),
        multiplayer: cards.filter((c) => c.multiplayer),
        racing: inCat("racing"),
        action: [...new Map([...inCat("action"), ...inCat("shooting")].map((c) => [c.id, c])).values()],
        sports: inCat("sports"),
        puzzle: [...new Map([...inCat("logic"), ...inCat("brain"), ...inCat("educational"), ...inCat("word"), ...inCat("puzzle")].map((c) => [c.id, c])).values()],
        totalGames: cards.length,
      };
    });
  }

  /**
   * Public, read-only metadata for rules-based discovery and Nexus Worlds (GET /games/discovery).
   * Aggregates only – no per-user data. Session medians are reported only when there are at least
   * DISCOVERY_MIN_SAMPLES completed sessions, so thin data is never presented as a "typical" length.
   */
  discovery() {
    return appCache.wrap("discovery", 60_000, async () => {
      const [rows, sessions, tops] = await Promise.all([
        this.prisma.game.findMany({
          where: ACTIVE,
          select: { ...gameCardSelect, supportsTouch: true, supportsKeyboard: true, minSessionSec: true, engine: true, controls: true, scoreOrder: true },
        }),
        this.prisma.$queryRaw<{ gameId: string; n: number; med: number | null }[]>`
          SELECT "gameId", COUNT(*)::int AS n, percentile_cont(0.5) WITHIN GROUP (ORDER BY "durationSec")::float AS med
          FROM "GameSession"
          WHERE status = 'COMPLETED' AND "durationSec" IS NOT NULL AND "durationSec" > 0
          GROUP BY "gameId"`,
        // Best score per game among active accounts – same population as the per-game leaderboard.
        this.prisma.$queryRaw<{ gameId: string; score: number; username: string; displayName: string | null }[]>`
          SELECT DISTINCT ON (s."gameId") s."gameId", s.score::int AS score, u.username, p."displayName"
          FROM "GameScore" s
          JOIN "User" u ON u.id = s."userId"
          JOIN "Game" g ON g.id = s."gameId"
          LEFT JOIN "UserProfile" p ON p."userId" = u.id
          WHERE u.status = 'ACTIVE' AND g.status = 'ACTIVE'
          ORDER BY s."gameId", CASE WHEN g."scoreOrder" = 'LOWER_IS_BETTER' THEN s.score ELSE -s.score END ASC, s."createdAt" ASC`,
      ]);
      const sessionBy = new Map(sessions.map((r) => [r.gameId, r]));
      const topBy = new Map(tops.map((r) => [r.gameId, r]));
      const pointerRe = /\b(mouse|click|tap|drag|touch|swipe|pointer)\b/i;
      const games = rows.map((g) => {
        const s = sessionBy.get(g.id);
        const t = topBy.get(g.id);
        const controls = Array.isArray(g.controls) ? (g.controls as { keys?: unknown }[]) : [];
        return {
          ...toGameCard(g),
          supportsTouch: g.supportsTouch,
          supportsKeyboard: g.supportsKeyboard,
          // True when the game's published controls mention mouse/tap/drag input.
          pointerControls: controls.some((c) => typeof c?.keys === "string" && pointerRe.test(c.keys)),
          minSessionSec: g.minSessionSec,
          engine: g.engine,
          sessionSamples: s?.n ?? 0,
          medianSessionSec: s && s.n >= DISCOVERY_MIN_SAMPLES && s.med !== null ? Math.round(s.med) : null,
          topScore: t && (g.scoreOrder === "LOWER_IS_BETTER" || t.score > 0)
            ? { score: t.score, username: t.username, displayName: t.displayName ?? t.username, lowerIsBetter: g.scoreOrder === "LOWER_IS_BETTER" }
            : null,
        };
      });
      return { generatedAt: new Date(), minSessionSamples: DISCOVERY_MIN_SAMPLES, games };
    });
  }

  private async findActive(slug: string) {
    const g = await this.prisma.game.findFirst({ where: { slug, ...ACTIVE }, select: { id: true, title: true } });
    if (!g) throw new NotFoundException("Game not found");
    return g;
  }

  /**
   * Game page data. The shared part (everything except `viewer`) is the same for everyone, so it is cached
   * for a minute; only the signed-in viewer's own two values are read per request.
   */
  async detail(slug: string, userId?: string) {
    const pub = await this.publicDetail(slug);
    return { ...pub, viewer: userId ? await this.viewerFor(pub.id, userId) : null };
  }

  /** The signed-in viewer's favourite flag and personal best for a game (null when signed out). */
  async viewer(slug: string, userId?: string) {
    if (!userId) return null;
    const pub = await this.publicDetail(slug);
    return this.viewerFor(pub.id, userId);
  }

  private async viewerFor(gameId: string, userId: string) {
    const [favorite, myBest] = await Promise.all([
      this.prisma.gameFavorite.findUnique({ where: { userId_gameId: { userId, gameId } }, select: { userId: true } }),
      this.prisma.gameScore.aggregate({ where: { userId, gameId }, _max: { score: true } }),
    ]);
    return { favorite: !!favorite, personalBest: myBest._max.score ?? null };
  }

  private publicDetail(slug: string) {
    return appCache.wrap(`game:${slug}`, 60_000, async () => {
      const g = await this.prisma.game.findFirst({
        where: { slug, ...ACTIVE },
        select: {
          ...gameCardSelect, description: true, instructions: true, controls: true, supportsTouch: true, supportsKeyboard: true,
          engine: true, scoreOrder: true,
        },
      });
      if (!g) throw new NotFoundException("Game not found");
      const [uniquePlayers, best, favoritesCount] = await Promise.all([
        // COUNT(DISTINCT) in the database instead of loading every distinct userId row into memory.
        this.prisma.$queryRaw<{ n: number }[]>`SELECT COUNT(DISTINCT "userId")::int AS n FROM "GameSession" WHERE "gameId" = ${g.id} AND "userId" IS NOT NULL`.then((r) => r[0]?.n ?? 0),
        this.prisma.gameScore.findFirst({ where: { gameId: g.id }, orderBy: { score: g.scoreOrder === "LOWER_IS_BETTER" ? "asc" : "desc" }, select: { score: true, user: { select: { username: true } } } }),
        this.prisma.gameFavorite.count({ where: { gameId: g.id } }),
      ]);
      return {
        ...toGameCard(g),
        description: g.description,
        instructions: g.instructions,
        controls: g.controls,
        supportsTouch: g.supportsTouch,
        supportsKeyboard: g.supportsKeyboard,
        engine: g.engine,
        stats: { plays: g.playCount, uniquePlayers, favorites: favoritesCount, topScore: best ? { score: best.score, username: best.user.username } : null },
      };
    });
  }

  async similar(slug: string) {
    const g = await this.prisma.game.findFirst({ where: { slug }, select: { id: true, categories: { select: { categoryId: true } } } });
    if (!g) throw new NotFoundException("Game not found");
    const catIds = new Set(g.categories.map((c) => c.categoryId));
    const rows = await this.prisma.game.findMany({
      where: { ...ACTIVE, id: { not: g.id }, categories: { some: { categoryId: { in: [...catIds] } } } },
      select: { ...gameCardSelect, categories: { select: { primary: true, categoryId: true, category: { select: { slug: true, name: true } } } } },
      take: 48,
    });
    // Rank by number of shared categories, then popularity.
    return rows
      .map((r) => ({ r, overlap: r.categories.filter((c) => catIds.has(c.categoryId)).length }))
      .sort((a, b) => b.overlap - a.overlap || b.r.playCount - a.r.playCount)
      .slice(0, 8)
      .map(({ r }) => toGameCard(r));
  }

  async recommended(userId?: string) {
    if (userId) {
      const recent = await this.prisma.gameSession.findMany({
        where: { userId }, orderBy: { startedAt: "desc" }, take: 50,
        select: { gameId: true, game: { select: { categories: { select: { categoryId: true } } } } },
      });
      if (recent.length) {
        const weight = new Map<string, number>();
        recent.forEach((s) => s.game.categories.forEach((c) => weight.set(c.categoryId, (weight.get(c.categoryId) ?? 0) + 1)));
        const played = new Set(recent.map((r) => r.gameId));
        const rows = await this.prisma.game.findMany({
          where: { ...ACTIVE, categories: { some: { categoryId: { in: [...weight.keys()] } } } },
          select: { ...gameCardSelect, categories: { select: { primary: true, categoryId: true, category: { select: { slug: true, name: true } } } } },
        });
        const scored = rows
          .map((r) => ({ r, s: r.categories.reduce((acc, c) => acc + (weight.get(c.categoryId) ?? 0), 0) - (played.has(r.id) ? 1000 : 0) }))
          .sort((a, b) => b.s - a.s || b.r.playCount - a.r.playCount)
          .slice(0, 12);
        return { personalised: true, items: scored.map(({ r }) => toGameCard(r)) };
      }
    }
    const popular = await this.prisma.game.findMany({ where: ACTIVE, orderBy: { playCount: "desc" }, take: 12, select: gameCardSelect });
    return { personalised: false, items: popular.map(toGameCard) };
  }

  async setFavorite(userId: string, slug: string, on: boolean) {
    const g = await this.findActive(slug);
    if (on) {
      await this.prisma.gameFavorite.upsert({ where: { userId_gameId: { userId, gameId: g.id } }, create: { userId, gameId: g.id }, update: {} });
    } else {
      await this.prisma.gameFavorite.deleteMany({ where: { userId, gameId: g.id } });
    }
    appCache.invalidate(`game:${slug}`); // favourites count on the game page
    return { favorite: on };
  }

  async favorites(userId: string) {
    const rows = await this.prisma.gameFavorite.findMany({
      where: { userId, game: ACTIVE }, orderBy: { createdAt: "desc" }, select: { game: { select: gameCardSelect } },
    });
    return rows.map((r) => toGameCard(r.game));
  }

  async reviews(slug: string, page = 1) {
    const g = await this.findActive(slug);
    const where = { gameId: g.id, hidden: false };
    const [total, items] = await Promise.all([
      this.prisma.gameReview.count({ where }),
      this.prisma.gameReview.findMany({
        where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 10, take: 10,
        select: { id: true, rating: true, body: true, createdAt: true, user: { select: { username: true, profile: { select: { avatarUrl: true, displayName: true } } } } },
      }),
    ]);
    return paginate(items, total, page, 10);
  }

  async upsertReview(userId: string, slug: string, dto: ReviewDto) {
    const g = await this.findActive(slug);
    const played = await this.prisma.gameSession.count({ where: { userId, gameId: g.id, status: "COMPLETED" } });
    if (!played) throw new ForbiddenException("Play the game at least once before reviewing it");
    const body = dto.body?.trim() || null;
    await this.prisma.$transaction(async (tx) => {
      const prev = await tx.gameReview.findUnique({ where: { userId_gameId: { userId, gameId: g.id } } });
      await tx.gameReview.upsert({
        where: { userId_gameId: { userId, gameId: g.id } },
        create: { userId, gameId: g.id, rating: dto.rating, body },
        update: { rating: dto.rating, body },
      });
      await tx.game.update({
        where: { id: g.id },
        data: prev
          ? { ratingSum: { increment: dto.rating - prev.rating } }
          : { ratingSum: { increment: dto.rating }, ratingCount: { increment: 1 } },
      });
    });
    appCache.invalidate("home");
    appCache.invalidate(`game:${slug}`);
    return { ok: true };
  }

  async deleteReview(userId: string, slug: string) {
    const g = await this.findActive(slug);
    await this.prisma.$transaction(async (tx) => {
      const prev = await tx.gameReview.findUnique({ where: { userId_gameId: { userId, gameId: g.id } } });
      if (!prev) return;
      await tx.gameReview.delete({ where: { id: prev.id } });
      await tx.game.update({ where: { id: g.id }, data: { ratingSum: { decrement: prev.rating }, ratingCount: { decrement: 1 } } });
    });
    appCache.invalidate("home");
    appCache.invalidate(`game:${slug}`);
    return { ok: true };
  }

  async report(userId: string, slug: string, dto: ReportDto) {
    const g = await this.findActive(slug);
    const recent = await this.prisma.userReport.count({ where: { reporterId: userId, targetGameId: g.id, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
    if (recent) throw new BadRequestException("You already reported this game today");
    await this.prisma.userReport.create({ data: { reporterId: userId, targetGameId: g.id, reason: dto.reason, details: dto.details?.trim() || null } });
    return { ok: true };
  }
}
