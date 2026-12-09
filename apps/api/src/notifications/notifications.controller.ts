import { Controller, Get, HttpCode, Param, Post, Query } from "@nestjs/common";
import { CurrentUser, RequireAuth } from "../common/decorators";
import type { AuthUser } from "../common/types";
import { NotificationsService } from "./notifications.service";

@Controller("notifications")
@RequireAuth()
export class NotificationsController {
  constructor(private n: NotificationsService) {}

  @Get()
  list(@CurrentUser() u: AuthUser, @Query("cursor") cursor?: string) {
    return this.n.list(u.id, typeof cursor === "string" && cursor.length < 40 ? cursor : undefined);
  }

  @Get("unread-count")
  unread(@CurrentUser() u: AuthUser) { return this.n.unreadCount(u.id); }

  @Post("read-all")
  @HttpCode(200)
  readAll(@CurrentUser() u: AuthUser) { return this.n.markAllRead(u.id); }

  @Post(":id/read")
  @HttpCode(200)
  read(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.n.markRead(u.id, id); }
}
