import type { MetadataRoute } from "next";
import { publicGet, TAGS } from "@/lib/server-api";
import { siteUrl } from "@/lib/format";
import type { Category, GameCard, Paginated } from "@/lib/types";

export const revalidate = 3600;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl();
  const statics = ["", "/games", "/trending", "/new", "/categories", "/leaderboards", "/challenges", "/multiplayer", "/about", "/help", "/contact", "/privacy", "/terms"];
  const [cats, firstPage] = await Promise.all([publicGet<Category[]>("/categories", 3600, [TAGS.categories]), publicGet<Paginated<GameCard>>("/games?pageSize=48&sort=newest", 3600, [TAGS.games])]);
  const games: GameCard[] = [...(firstPage?.items ?? [])];
  for (let p = 2; firstPage && p <= firstPage.totalPages; p++) {
    const next = await publicGet<Paginated<GameCard>>(`/games?pageSize=48&sort=newest&page=${p}`, 3600, [TAGS.games]);
    if (next) games.push(...next.items);
  }
  return [
    ...statics.map((path) => ({ url: `${base}${path}`, changeFrequency: "daily" as const, priority: path === "" ? 1 : 0.7 })),
    ...(cats ?? []).filter((c) => c.gameCount > 0).map((c) => ({ url: `${base}/categories/${c.slug}`, changeFrequency: "weekly" as const, priority: 0.6 })),
    ...games.map((g) => ({ url: `${base}/games/${g.slug}`, lastModified: new Date(g.createdAt), changeFrequency: "weekly" as const, priority: 0.8 })),
  ];
}
