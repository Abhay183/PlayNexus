import { BadRequestException, Body, Controller, Delete, Get, Param, Post, Query } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { CurrentUser, RequireAuth } from "../common/decorators";
import { parseId, parseUsername } from "../common/ids";
import type { AuthUser } from "../common/types";
import { InviteDto, ReportUserDto, SendMessageDto } from "./social.dto";
import { MessagesService } from "./messages.service";
import { SocialService } from "./social.service";

@Controller()
@RequireAuth()
export class SocialController {
  constructor(private social: SocialService, private messages: MessagesService) {}

  /* friends */
  @Get("me/friends") friends(@CurrentUser() u: AuthUser) { return this.social.friends(u.id); }
  @Get("me/friend-requests") requests(@CurrentUser() u: AuthUser) { return this.social.requests(u.id); }
  @Post("users/:username/friend-request") @Throttle({ default: { limit: 30, ttl: 3600_000 } })
  request(@CurrentUser() u: AuthUser, @Param("username") n: string) { return this.social.sendRequest(u, parseUsername(n)); }
  @Post("friend-requests/:id/accept") accept(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.social.respond(u, parseId(id), true); }
  @Post("friend-requests/:id/decline") decline(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.social.respond(u, parseId(id), false); }
  @Delete("friend-requests/:id") cancel(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.social.cancel(u.id, parseId(id)); }
  @Delete("me/friends/:username") unfriend(@CurrentUser() u: AuthUser, @Param("username") n: string) { return this.social.unfriend(u.id, parseUsername(n)); }

  /* follow */
  @Get("me/following") following(@CurrentUser() u: AuthUser) { return this.social.follows(u.id, "following"); }
  @Get("me/followers") followers(@CurrentUser() u: AuthUser) { return this.social.follows(u.id, "followers"); }
  @Post("users/:username/follow") follow(@CurrentUser() u: AuthUser, @Param("username") n: string) { return this.social.follow(u.id, parseUsername(n)); }
  @Delete("users/:username/follow") unfollow(@CurrentUser() u: AuthUser, @Param("username") n: string) { return this.social.unfollow(u.id, parseUsername(n)); }

  /* block & report */
  @Get("me/blocks") blocks(@CurrentUser() u: AuthUser) { return this.social.blocks(u.id); }
  @Post("users/:username/block") block(@CurrentUser() u: AuthUser, @Param("username") n: string) { return this.social.block(u.id, parseUsername(n)); }
  @Delete("users/:username/block") unblock(@CurrentUser() u: AuthUser, @Param("username") n: string) { return this.social.unblock(u.id, parseUsername(n)); }
  @Post("users/:username/report") @Throttle({ default: { limit: 10, ttl: 3600_000 } })
  report(@CurrentUser() u: AuthUser, @Param("username") n: string, @Body() dto: ReportUserDto) { return this.social.report(u.id, parseUsername(n), dto); }

  /* invites */
  @Post("multiplayer/rooms/:code/invite") @Throttle({ default: { limit: 30, ttl: 600_000 } })
  invite(@CurrentUser() u: AuthUser, @Param("code") code: string, @Body() dto: InviteDto) {
    if (!/^[A-Za-z0-9]{4,8}$/.test(code)) throw new BadRequestException("Invalid room code");
    return this.social.invite(u, code, parseUsername(dto.username));
  }

  /* messages */
  @Get("me/conversations") conversations(@CurrentUser() u: AuthUser) { return this.messages.conversations(u.id); }
  @Get("me/conversations/unread") unread(@CurrentUser() u: AuthUser) { return this.messages.unreadTotal(u.id); }
  @Post("users/:username/conversation") open(@CurrentUser() u: AuthUser, @Param("username") n: string) { return this.messages.openDirect(u.id, parseUsername(n)); }
  @Get("conversations/:id/messages")
  thread(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("before") before?: string) { return this.messages.thread(u.id, parseId(id), before ? parseId(before) : undefined); }
  @Post("conversations/:id/messages") @Throttle({ default: { limit: 20, ttl: 30_000 } })
  send(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() dto: SendMessageDto) { return this.messages.send(u, parseId(id), dto.body); }
  @Post("conversations/:id/read") read(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.messages.markRead(u.id, parseId(id)); }
}
