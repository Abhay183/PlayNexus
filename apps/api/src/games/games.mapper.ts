import type { Prisma } from "@prisma/client";

export const gameCardSelect = {
  id: true, slug: true, title: true, shortDescription: true, thumbnailUrl: true, accentColor: true,
  multiplayer: true, singlePlayer: true, difficulty: true, playCount: true, ratingSum: true, ratingCount: true,
  createdAt: true, moduleKey: true, featured: true,
  categories: { select: { primary: true, category: { select: { slug: true, name: true } } } },
} satisfies Prisma.GameSelect;

export type GameCardRow = Prisma.GameGetPayload<{ select: typeof gameCardSelect }>;

export function toGameCard(g: GameCardRow) {
  const cats = [...g.categories].sort((a, b) => Number(b.primary) - Number(a.primary)).map((c) => c.category);
  return {
    id: g.id,
    slug: g.slug,
    title: g.title,
    shortDescription: g.shortDescription,
    thumbnailUrl: g.thumbnailUrl,
    accentColor: g.accentColor,
    multiplayer: g.multiplayer,
    singlePlayer: g.singlePlayer,
    difficulty: g.difficulty,
    moduleKey: g.moduleKey,
    featured: g.featured,
    playCount: g.playCount,
    // Real averages only; null when nobody has rated yet.
    rating: g.ratingCount > 0 ? Math.round((g.ratingSum / g.ratingCount) * 10) / 10 : null,
    ratingCount: g.ratingCount,
    createdAt: g.createdAt,
    category: cats[0] ?? null,
    categories: cats,
  };
}
