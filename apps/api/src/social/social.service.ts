import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { PrismaService } from "../prisma/prisma.service";
import { NotificationsService } from "../notifications/notifications.service";
import { RealtimeService } from "../realtime/realtime.service";
import { RoomsService } from "../multiplayer/rooms.service";
import type { ReportUserDto } from "./social.dto";

const MAX_FRIENDS = 500;
const MAX_PENDING_OUT = 50;
const userCard = { id: true, username: true, lastSeenAt: true, profile: { select: { displayName: true, avatarUrl: true, showOnlineStatus: true } }, stats: { select: { level: true } } } as const;
type CardRow = { id: string; username: string; lastSeenAt: Date | null; profile: { displayName: string; avatarUrl: string | null; showOnlineStatus: boolean } | null; stats: { level: number } | null };

@Injectable()
export class SocialService {
  constructor(private prisma: PrismaService, private notifications: NotificationsService, private realtime: RealtimeService, private rooms: RoomsService) {}

  /** Public card; online status only when the user allows it. */
  card(u: CardRow) {
    const visible = u.profile?.showOnlineStatus ?? true;
    return {
      id: u.id, username: u.username, displayName: u.profile?.displayName ?? u.username, avatarUrl: u.profile?.avatarUrl ?? null,
      level: u.stats?.level ?? 1, online: visible ? this.realtime.isOnline(u.id) : null, lastSeenAt: visible ? u.lastSeenAt : null,
    };
  }

  /** Resolves an active, non-self target, hiding users who blocked the viewer. */
  async target(meId: string, username: string) {
    const u = await this.prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" }, status: "ACTIVE" }, select: { id: true, username: true } });
    if (!u) throw new NotFoundException("Player not found");
    if (u.id === meId) throw new BadRequestException("You can't do that to yourself");
    const blockedBy = await this.prisma.block.findUnique({ where: { blockerId_blockedId: { blockerId: u.id, blockedId: meId } } });
    if (blockedBy) throw new NotFoundException("Player not found");
    return u;
  }

  async isBlockedEitherWay(a: string, b: string) {
    return !!(await this.prisma.block.findFirst({ where: { OR: [{ blockerId: a, blockedId: b }, { blockerId: b, blockedId: a }] } }));
  }

  areFriends(a: string, b: string) {
    return this.prisma.friendship.findUnique({ where: { userId_friendId: { userId: a, friendId: b } } }).then(Boolean);
  }

  /* ---------- friends ---------- */
  async sendRequest(me: { id: string; username: string }, username: string) {
    const t = await this.target(me.id, username);
    if (await this.isBlockedEitherWay(me.id, t.id)) throw new ForbiddenException("Unblock this player first");
    if (await this.areFriends(me.id, t.id)) throw new ConflictException("You're already friends");
    const incoming = await this.prisma.friendRequest.findFirst({ where: { fromId: t.id, toId: me.id, status: "PENDING" } });
    if (incoming) return this.respond(me, incoming.id, true); // they already asked: accept
    const [mine, pendingOut] = await Promise.all([
      this.prisma.friendship.count({ where: { userId: me.id } }),
      this.prisma.friendRequest.count({ where: { fromId: me.id, status: "PENDING" } }),
    ]);
    if (mine >= MAX_FRIENDS) throw new BadRequestException(`You can have up to ${MAX_FRIENDS} friends`);
    if (pendingOut >= MAX_PENDING_OUT) throw new BadRequestException("You have too many pending requests. Cancel some first.");
    const existing = await this.prisma.friendRequest.findUnique({ where: { fromId_toId: { fromId: me.id, toId: t.id } } });
    if (existing?.status === "PENDING") throw new ConflictException("Request already sent");
    // A declined request can be re-sent, but not more than once a day, to prevent pestering.
    if (existing?.status === "REJECTED" && existing.respondedAt && Date.now() - existing.respondedAt.getTime() < 86_400_000) {
      throw new BadRequestException("You can send another request tomorrow");
    }
    const req = existing
      ? await this.prisma.friendRequest.update({ where: { id: existing.id }, data: { status: "PENDING", createdAt: new Date(), respondedAt: null } })
      : await this.prisma.friendRequest.create({ data: { fromId: me.id, toId: t.id } });
    await this.notifications.notify(t.id, "FRIEND_REQUEST", `${me.username} sent you a friend request`, { link: "/friends?tab=requests", data: { requestId: req.id, from: me.username } });
    return { status: "requested", requestId: req.id };
  }

  async respond(me: { id: string; username: string }, requestId: string, accept: boolean) {
    const req = await this.prisma.friendRequest.findUnique({ where: { id: requestId } });
    if (!req || req.toId !== me.id) throw new NotFoundException("Request not found");
    if (accept) {
      if (await this.isBlockedEitherWay(req.fromId, me.id)) throw new ForbiddenException("Unblock this player first");
      if ((await this.prisma.friendship.count({ where: { userId: me.id } })) >= MAX_FRIENDS) throw new BadRequestException(`You can have up to ${MAX_FRIENDS} friends`);
    }
    const now = new Date();
    const done = await this.prisma.$transaction(async (tx) => {
      // Atomic claim: only one concurrent response wins.
      const claimed = await tx.friendRequest.updateMany({ where: { id: requestId, toId: me.id, status: "PENDING" }, data: { status: accept ? "ACCEPTED" : "REJECTED", respondedAt: now } });
      if (!claimed.count) return false;
      if (accept) {
        await tx.friendship.createMany({ data: [{ userId: me.id, friendId: req.fromId }, { userId: req.fromId, friendId: me.id }], skipDuplicates: true });
        // Settle a crossed request in the other direction too.
        await tx.friendRequest.updateMany({ where: { fromId: me.id, toId: req.fromId, status: "PENDING" }, data: { status: "ACCEPTED", respondedAt: now } });
      }
      return true;
    });
    if (!done) throw new ConflictException("This request was already answered");
    if (accept) await this.notifications.notify(req.fromId, "FRIEND_ACCEPTED", `${me.username} accepted your friend request`, { link: `/u/${me.username}` });
    return { status: accept ? "friends" : "declined" };
  }

  async cancel(meId: string, requestId: string) {
    const r = await this.prisma.friendRequest.updateMany({ where: { id: requestId, fromId: meId, status: "PENDING" }, data: { status: "CANCELLED", respondedAt: new Date() } });
    if (!r.count) throw new NotFoundException("Request not found");
    return { ok: true };
  }

  async unfriend(meId: string, username: string) {
    const u = await this.prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } }, select: { id: true } });
    if (!u) throw new NotFoundException("Player not found");
    await this.prisma.friendship.deleteMany({ where: { OR: [{ userId: meId, friendId: u.id }, { userId: u.id, friendId: meId }] } });
    return { ok: true };
  }

  async friends(meId: string) {
    const rows = await this.prisma.friendship.findMany({ where: { userId: meId }, orderBy: { createdAt: "desc" }, select: { createdAt: true, friend: { select: userCard } } });
    const list = rows.map((r) => ({ ...this.card(r.friend), since: r.createdAt }));
    return list.sort((a, b) => Number(!!b.online) - Number(!!a.online));
  }

  async requests(meId: string) {
    const [incoming, outgoing] = await Promise.all([
      this.prisma.friendRequest.findMany({ where: { toId: meId, status: "PENDING" }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true, from: { select: userCard } } }),
      this.prisma.friendRequest.findMany({ where: { fromId: meId, status: "PENDING" }, orderBy: { createdAt: "desc" }, select: { id: true, createdAt: true, to: { select: userCard } } }),
    ]);
    return {
      incoming: incoming.map((r) => ({ id: r.id, createdAt: r.createdAt, user: this.card(r.from) })),
      outgoing: outgoing.map((r) => ({ id: r.id, createdAt: r.createdAt, user: this.card(r.to) })),
    };
  }

  /* ---------- follow ---------- */
  async follow(meId: string, username: string) {
    const t = await this.target(meId, username);
    if (await this.isBlockedEitherWay(meId, t.id)) throw new ForbiddenException("Unblock this player first");
    await this.prisma.follow.upsert({ where: { followerId_followingId: { followerId: meId, followingId: t.id } }, create: { followerId: meId, followingId: t.id }, update: {} });
    return { following: true };
  }

  async unfollow(meId: string, username: string) {
    const u = await this.prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } }, select: { id: true } });
    if (u) await this.prisma.follow.deleteMany({ where: { followerId: meId, followingId: u.id } });
    return { following: false };
  }

  async follows(meId: string, kind: "followers" | "following") {
    const rows = kind === "following"
      ? (await this.prisma.follow.findMany({ where: { followerId: meId }, orderBy: { createdAt: "desc" }, take: 200, select: { following: { select: userCard } } })).map((r) => r.following)
      : (await this.prisma.follow.findMany({ where: { followingId: meId }, orderBy: { createdAt: "desc" }, take: 200, select: { follower: { select: userCard } } })).map((r) => r.follower);
    return rows.map((u) => this.card(u));
  }

  /* ---------- block ---------- */
  async block(meId: string, username: string) {
    const u = await this.prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } }, select: { id: true, role: true } });
    if (!u) throw new NotFoundException("Player not found");
    if (u.id === meId) throw new BadRequestException("You can't block yourself");
    const pair = (a: string, b: string) => [{ AND: [{ fromId: a }, { toId: b }] }, { AND: [{ fromId: b }, { toId: a }] }];
    // Blocking severs every social tie in both directions.
    await this.prisma.$transaction([
      this.prisma.block.upsert({ where: { blockerId_blockedId: { blockerId: meId, blockedId: u.id } }, create: { blockerId: meId, blockedId: u.id }, update: {} }),
      this.prisma.friendship.deleteMany({ where: { OR: [{ userId: meId, friendId: u.id }, { userId: u.id, friendId: meId }] } }),
      this.prisma.friendRequest.updateMany({ where: { status: "PENDING", OR: pair(meId, u.id) }, data: { status: "CANCELLED", respondedAt: new Date() } }),
      this.prisma.follow.deleteMany({ where: { OR: [{ followerId: meId, followingId: u.id }, { followerId: u.id, followingId: meId }] } }),
    ]);
    return { blocked: true };
  }

  async unblock(meId: string, username: string) {
    const u = await this.prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } }, select: { id: true } });
    if (u) await this.prisma.block.deleteMany({ where: { blockerId: meId, blockedId: u.id } });
    return { blocked: false };
  }

  async blocks(meId: string) {
    const rows = await this.prisma.block.findMany({ where: { blockerId: meId }, orderBy: { createdAt: "desc" }, select: { createdAt: true, blocked: { select: userCard } } });
    return rows.map((r) => ({ ...this.card(r.blocked), online: null, lastSeenAt: null, blockedAt: r.createdAt }));
  }

  /* ---------- report ---------- */
  async report(meId: string, username: string, dto: ReportUserDto) {
    const u = await this.prisma.user.findFirst({ where: { username: { equals: username, mode: "insensitive" } }, select: { id: true } });
    if (!u) throw new NotFoundException("Player not found");
    if (u.id === meId) throw new BadRequestException("You can't report yourself");
    const recent = await this.prisma.userReport.count({ where: { reporterId: meId, targetUserId: u.id, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
    if (recent) throw new BadRequestException("You already reported this player today");
    await this.prisma.userReport.create({ data: { reporterId: meId, targetUserId: u.id, reason: dto.reason, details: dto.details?.trim() || null } });
    return { ok: true };
  }

  /* ---------- multiplayer invites ---------- */
  async invite(me: { id: string; username: string }, code: string, username: string) {
    const t = await this.target(me.id, username);
    if (!(await this.areFriends(me.id, t.id))) throw new ForbiddenException("You can only invite friends");
    const room = this.rooms.inviteTarget(code, me.id);
    // Don't stack duplicate invites to the same room.
    const dup = await this.prisma.notification.findFirst({ where: { userId: t.id, type: "GAME_INVITE", readAt: null, link: `/multiplayer/room/${room.code}` } });
    if (dup) return { ok: true, alreadyInvited: true };
    await this.notifications.notify(t.id, "GAME_INVITE", `${me.username} invited you to play ${room.title}`, { link: `/multiplayer/room/${room.code}`, data: { code: room.code, from: me.username } });
    return { ok: true };
  }
}
