import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { RealtimeService } from "../realtime/realtime.service";
import { SocialService } from "./social.service";

const PAGE = 40;

@Injectable()
export class MessagesService {
  constructor(private prisma: PrismaService, private social: SocialService, private realtime: RealtimeService, private notifications: NotificationsService) {}

  /** Whether `fromId` may start or continue a direct conversation with `toId`, per the recipient's privacy setting. */
  async canMessage(fromId: string, toId: string): Promise<{ ok: true } | { ok: false; reason: string }> {
    if (await this.social.isBlockedEitherWay(fromId, toId)) return { ok: false, reason: "You can't message this player" };
    const to = await this.prisma.user.findUnique({ where: { id: toId }, select: { status: true, profile: { select: { allowMessagesFrom: true } } } });
    if (!to || to.status !== "ACTIVE") return { ok: false, reason: "This player can't receive messages" };
    const rule = to.profile?.allowMessagesFrom ?? "friends";
    if (rule === "none") return { ok: false, reason: "This player has turned off messages" };
    if (rule === "friends" && !(await this.social.areFriends(fromId, toId))) return { ok: false, reason: "This player only accepts messages from friends" };
    return { ok: true };
  }

  async openDirect(meId: string, username: string) {
    const t = await this.social.target(meId, username);
    const key = [meId, t.id].sort().join(":");
    const existing = await this.prisma.conversation.findUnique({ where: { directKey: key }, select: { id: true } });
    if (existing) return { id: existing.id };
    const can = await this.canMessage(meId, t.id);
    if (!can.ok) throw new ForbiddenException(can.reason);
    const c = await this.prisma.conversation.upsert({
      where: { directKey: key }, update: {},
      create: { directKey: key, members: { create: [{ userId: meId, lastReadAt: new Date() }, { userId: t.id }] } },
      select: { id: true },
    });
    return { id: c.id };
  }

  private async membership(meId: string, conversationId: string) {
    const m = await this.prisma.conversationMember.findUnique({ where: { conversationId_userId: { conversationId, userId: meId } } });
    if (!m) throw new NotFoundException("Conversation not found");
    return m;
  }

  async conversations(meId: string) {
    const rows = await this.prisma.conversationMember.findMany({
      where: { userId: meId },
      select: {
        lastReadAt: true,
        conversation: {
          select: {
            id: true, updatedAt: true,
            members: { where: { userId: { not: meId } }, select: { user: { select: { id: true, username: true, lastSeenAt: true, status: true, profile: { select: { displayName: true, avatarUrl: true, showOnlineStatus: true } }, stats: { select: { level: true } } } } } },
            messages: { orderBy: { createdAt: "desc" }, take: 1, select: { body: true, createdAt: true, senderId: true } },
          },
        },
      },
    });
    const withLast = rows.filter((r) => r.conversation.messages.length > 0);
    const unread = await Promise.all(withLast.map((r) => this.prisma.message.count({
      where: { conversationId: r.conversation.id, senderId: { not: meId }, ...(r.lastReadAt ? { createdAt: { gt: r.lastReadAt } } : {}) },
    })));
    return withLast
      .map((r, i) => {
        const other = r.conversation.members[0]?.user;
        const last = r.conversation.messages[0];
        return {
          id: r.conversation.id,
          other: other ? this.social.card(other) : null,
          last: { body: last.body.slice(0, 120), at: last.createdAt, mine: last.senderId === meId },
          unread: unread[i],
        };
      })
      .sort((a, b) => +new Date(b.last.at) - +new Date(a.last.at));
  }

  async unreadTotal(meId: string) {
    const list = await this.conversations(meId);
    return { unread: list.reduce((n, c) => n + c.unread, 0) };
  }

  async thread(meId: string, conversationId: string, before?: string) {
    await this.membership(meId, conversationId);
    const cursor = before ? await this.prisma.message.findFirst({ where: { id: before, conversationId }, select: { createdAt: true } }) : null;
    const items = await this.prisma.message.findMany({
      where: { conversationId, ...(cursor ? { createdAt: { lt: cursor.createdAt } } : {}) },
      orderBy: { createdAt: "desc" }, take: PAGE,
      select: { id: true, body: true, createdAt: true, senderId: true },
    });
    const other = await this.prisma.conversationMember.findFirst({
      where: { conversationId, userId: { not: meId } },
      select: { user: { select: { id: true, username: true, lastSeenAt: true, profile: { select: { displayName: true, avatarUrl: true, showOnlineStatus: true } }, stats: { select: { level: true } } } } },
    });
    const can = other ? await this.canMessage(meId, other.user.id) : { ok: false as const, reason: "The other player left" };
    return {
      id: conversationId,
      other: other ? this.social.card(other.user) : null,
      canSend: can.ok, cannotSendReason: can.ok ? null : can.reason,
      items: items.reverse(), hasMore: items.length === PAGE,
    };
  }

  async send(me: { id: string; username: string }, conversationId: string, body: string) {
    await this.membership(me.id, conversationId);
    const others = await this.prisma.conversationMember.findMany({ where: { conversationId, userId: { not: me.id } }, select: { userId: true } });
    for (const o of others) {
      const can = await this.canMessage(me.id, o.userId);
      if (!can.ok) throw new ForbiddenException(can.reason);
    }
    const now = new Date();
    const [msg] = await this.prisma.$transaction([
      this.prisma.message.create({ data: { conversationId, senderId: me.id, body }, select: { id: true, body: true, createdAt: true, senderId: true } }),
      this.prisma.conversation.update({ where: { id: conversationId }, data: { updatedAt: now } }),
      this.prisma.conversationMember.update({ where: { conversationId_userId: { conversationId, userId: me.id } }, data: { lastReadAt: now } }),
    ]);
    for (const o of others) {
      this.realtime.toUser(o.userId, "message:new", { conversationId, message: msg });
      // One unread notification per conversation, not one per message.
      const pending = await this.prisma.notification.findFirst({ where: { userId: o.userId, type: "MESSAGE", readAt: null, link: `/messages?c=${conversationId}` } });
      if (!pending) await this.notifications.notify(o.userId, "MESSAGE", `New message from ${me.username}`, { body: body.slice(0, 140), link: `/messages?c=${conversationId}` });
    }
    this.realtime.toUser(me.id, "message:new", { conversationId, message: msg });
    return msg;
  }

  async markRead(meId: string, conversationId: string) {
    await this.membership(meId, conversationId);
    await this.prisma.conversationMember.update({ where: { conversationId_userId: { conversationId, userId: meId } }, data: { lastReadAt: new Date() } });
    await this.prisma.notification.updateMany({ where: { userId: meId, type: "MESSAGE", readAt: null, link: `/messages?c=${conversationId}` }, data: { readAt: new Date() } });
    return { ok: true };
  }
}
