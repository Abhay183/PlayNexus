import { Body, Controller, Get, Param, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { IsBoolean, IsOptional, Matches } from "class-validator";
import { CurrentUser, RequireAuth } from "../common/decorators";
import type { AuthUser } from "../common/types";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { RoomsService } from "./rooms.service";

class CreateRoomDto {
  @Matches(/^[a-z0-9-]{1,80}$/) gameSlug: string;
  @IsOptional() @IsBoolean() isPrivate?: boolean;
}

@Controller()
export class MultiplayerController {
  constructor(private rooms: RoomsService, private prisma: PrismaService, private realtime: RealtimeService) {}

  @Get("multiplayer/games")
  games() { return this.rooms.multiplayerGames(); }

  @Get("multiplayer/stats")
  stats() { return { playersOnline: this.realtime.onlineCount(), ...this.rooms.stats() }; }

  @Get("multiplayer/rooms")
  list(@Query("game") game?: string) {
    return this.rooms.publicRooms(typeof game === "string" && /^[a-z0-9-]{1,80}$/.test(game) ? game : undefined);
  }

  @Post("multiplayer/rooms")
  @RequireAuth()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  create(@CurrentUser() u: AuthUser, @Body() dto: CreateRoomDto) { return this.rooms.createRoom(u.id, dto.gameSlug, !!dto.isPrivate); }

  @Get("multiplayer/rooms/:code")
  room(@Param("code") code: string) { return this.rooms.roomSummary(String(code).toUpperCase().slice(0, 6)); }

  @Get("me/matches")
  @RequireAuth()
  async matches(@CurrentUser() u: AuthUser, @Query("page") page?: string) {
    const p = Math.max(1, Math.min(500, Number(page) || 1));
    const where = { userId: u.id, match: { status: "COMPLETED" as const } };
    const [total, rows] = await Promise.all([
      this.prisma.matchParticipant.count({ where }),
      this.prisma.matchParticipant.findMany({
        where, orderBy: { match: { startedAt: "desc" } }, skip: (p - 1) * 20, take: 20,
        select: {
          result: true,
          match: {
            select: {
              id: true, startedAt: true, endedAt: true, resultReason: true,
              game: { select: { slug: true, title: true, thumbnailUrl: true } },
              participants: { where: { userId: { not: u.id } }, select: { user: { select: { username: true, profile: { select: { displayName: true, avatarUrl: true } } } } } },
            },
          },
        },
      }),
    ]);
    return {
      total, page: p, pageSize: 20, totalPages: Math.max(1, Math.ceil(total / 20)),
      items: rows.map((r) => ({ id: r.match.id, result: r.result, reason: r.match.resultReason, startedAt: r.match.startedAt, endedAt: r.match.endedAt, game: r.match.game, opponents: r.match.participants.map((o) => o.user) })),
    };
  }
}
