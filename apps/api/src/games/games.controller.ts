import { Body, Controller, Delete, Get, Param, Post, Put, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser, RequireAuth } from "../common/decorators";
import { PublicCache } from "../common/http-cache";
import type { AuthUser } from "../common/types";
import { ListGamesQuery, ReportDto, ReviewDto } from "./games.dto";
import { GamesService } from "./games.service";
import { SlugPipe } from "./slug.pipe";

@Controller()
export class GamesController {
  constructor(private games: GamesService) {}

  // Public catalogue reads (no per-user data) are CDN-cacheable. games/:slug, recommended and reviews are not:
  // the first two vary by session, and reviews must show a player's own review right after posting.
  @Get("categories") @PublicCache(300)
  categories() { return this.games.categories(); }

  @Get("categories/:slug") @PublicCache(300)
  category(@Param("slug", SlugPipe) slug: string) { return this.games.category(slug); }

  @Get("games") @PublicCache(60)
  list(@Query() q: ListGamesQuery) { return this.games.list(q); }

  @Get("games/home") @PublicCache(30)
  home() { return this.games.home(); }

  /** Public aggregate metadata for discovery/worlds (no per-user data; cached 60s). */
  @Get("games/discovery") @PublicCache(60)
  discovery() { return this.games.discovery(); }

  @Get("games/recommended")
  recommended(@CurrentUser() user?: AuthUser) { return this.games.recommended(user?.id); }

  @Get("games/:slug")
  detail(@Param("slug", SlugPipe) slug: string, @CurrentUser() user?: AuthUser) { return this.games.detail(slug, user?.id); }

  /** The signed-in viewer's favourite flag and personal best; null when signed out. Never cached (per user). */
  @Get("games/:slug/viewer")
  viewer(@Param("slug", SlugPipe) slug: string, @CurrentUser() user?: AuthUser) { return this.games.viewer(slug, user?.id); }

  @Get("games/:slug/similar") @PublicCache(120)
  similar(@Param("slug", SlugPipe) slug: string) { return this.games.similar(slug); }

  @Get("games/:slug/reviews")
  reviews(@Param("slug", SlugPipe) slug: string, @Query("page") page?: string) {
    return this.games.reviews(slug, Math.max(1, Math.min(500, Number(page) || 1)));
  }

  @Put("games/:slug/review")
  @RequireAuth()
  review(@CurrentUser() user: AuthUser, @Param("slug", SlugPipe) slug: string, @Body() dto: ReviewDto) {
    return this.games.upsertReview(user.id, slug, dto);
  }

  @Delete("games/:slug/review")
  @RequireAuth()
  deleteReview(@CurrentUser() user: AuthUser, @Param("slug", SlugPipe) slug: string) {
    return this.games.deleteReview(user.id, slug);
  }

  @Post("games/:slug/favorite")
  @RequireAuth()
  favorite(@CurrentUser() user: AuthUser, @Param("slug", SlugPipe) slug: string) { return this.games.setFavorite(user.id, slug, true); }

  @Delete("games/:slug/favorite")
  @RequireAuth()
  unfavorite(@CurrentUser() user: AuthUser, @Param("slug", SlugPipe) slug: string) { return this.games.setFavorite(user.id, slug, false); }

  @Post("games/:slug/report")
  @RequireAuth()
  @Throttle({ default: { limit: 5, ttl: 3600_000 } })
  report(@CurrentUser() user: AuthUser, @Param("slug", SlugPipe) slug: string, @Body() dto: ReportDto) {
    return this.games.report(user.id, slug, dto);
  }

  @Get("me/favorites")
  @RequireAuth()
  favorites(@CurrentUser() user: AuthUser) { return this.games.favorites(user.id); }
}
