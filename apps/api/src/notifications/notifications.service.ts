import { Injectable } from "@nestjs/common";
import { NotificationType, Prisma } from "@prisma/client";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";

@Injectable()
export class NotificationsService {
  constructor(private prisma: PrismaService, private realtime: RealtimeService) {}

  /** Creates an in-app notification unless the user disabled that type in their preferences. */
  async notify(userId: string, type: NotificationType, title: string, opts: { body?: string; link?: string; data?: Prisma.InputJsonValue } = {}) {
    const profile = await this.prisma.userProfile.findUnique({ where: { userId }, select: { notificationPrefs: true } });
    const prefs = (profile?.notificationPrefs ?? {}) as Record<string, boolean>;
    if (prefs[type] === false) return null;
    const n = await this.prisma.notification.create({ data: { userId, type, title, body: opts.body, link: opts.link, data: opts.data } });
    this.realtime.toUser(userId, "notification", n);
    return n;
  }

  async list(userId: string, cursor?: string) {
    const items = await this.prisma.notification.findMany({
      where: { userId }, orderBy: { createdAt: "desc" }, take: 30,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    const unread = await this.prisma.notification.count({ where: { userId, readAt: null } });
    return { items, unread, nextCursor: items.length === 30 ? items[items.length - 1].id : null };
  }

  unreadCount(userId: string) {
    return this.prisma.notification.count({ where: { userId, readAt: null } }).then((unread) => ({ unread }));
  }

  async markRead(userId: string, id: string) {
    await this.prisma.notification.updateMany({ where: { id, userId, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }

  async markAllRead(userId: string) {
    await this.prisma.notification.updateMany({ where: { userId, readAt: null }, data: { readAt: new Date() } });
    return { ok: true };
  }
}
