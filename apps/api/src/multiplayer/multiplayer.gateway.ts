import { Logger, UseFilters } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import {
  BaseWsExceptionFilter, ConnectedSocket, MessageBody, OnGatewayConnection, OnGatewayDisconnect, OnGatewayInit,
  SubscribeMessage, WebSocketGateway, WebSocketServer,
} from "@nestjs/websockets";
import type { Server, Socket } from "socket.io";
import { config } from "../common/config";
import { PrismaService } from "../prisma/prisma.service";
import { RealtimeService } from "../realtime/realtime.service";
import { RoomsService } from "./rooms.service";

interface SocketData { userId: string; username: string }
type AuthedSocket = Socket & { data: SocketData };

const CODE_RE = /^[A-Z0-9]{6}$/;
const SLUG_RE = /^[a-z0-9-]{1,80}$/;

/** Simple per-socket token bucket so a client can't flood the server with events. */
function allow(socket: AuthedSocket, max = 20, perMs = 5_000) {
  const now = Date.now();
  const d = socket.data as SocketData & { bucket?: { n: number; t: number } };
  if (!d.bucket || now - d.bucket.t > perMs) d.bucket = { n: 0, t: now };
  return ++d.bucket.n <= max;
}

/** Converts thrown HTTP exceptions into ack errors. */
async function handle<T>(fn: () => Promise<T>): Promise<{ ok: true; data?: T } | { ok: false; error: string }> {
  try {
    const data = await fn();
    return { ok: true, data };
  } catch (e) {
    const msg = e && typeof e === "object" && "message" in e ? String((e as Error).message) : "Something went wrong";
    return { ok: false, error: msg };
  }
}

@WebSocketGateway({ cors: { origin: config.webOrigins, credentials: true }, maxHttpBufferSize: 16_384 })
@UseFilters(new BaseWsExceptionFilter())
export class MultiplayerGateway implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect {
  private readonly log = new Logger("Gateway");
  @WebSocketServer() server: Server;

  constructor(private jwt: JwtService, private prisma: PrismaService, private realtime: RealtimeService, private rooms: RoomsService) {}

  afterInit(server: Server) {
    this.realtime.attach(server);
    this.rooms.attach(server);
    // Authenticate during the handshake with the short-lived token from POST /auth/socket-token.
    server.use(async (socket, next) => {
      try {
        const token = socket.handshake.auth?.token;
        if (typeof token !== "string") return next(new Error("unauthorized"));
        const p = await this.jwt.verifyAsync<{ sub: string; sid: string; typ: string }>(token);
        if (p.typ !== "socket") return next(new Error("unauthorized"));
        const s = await this.prisma.authSession.findUnique({ where: { id: p.sid }, select: { revokedAt: true, expiresAt: true, user: { select: { id: true, username: true, status: true } } } });
        if (!s || s.revokedAt || s.expiresAt < new Date() || s.user.id !== p.sub || s.user.status !== "ACTIVE") return next(new Error("unauthorized"));
        socket.data = { userId: s.user.id, username: s.user.username } satisfies SocketData;
        next();
      } catch {
        next(new Error("unauthorized"));
      }
    });
  }

  handleConnection(socket: AuthedSocket) {
    if (!socket.data?.userId) return socket.disconnect(true);
    void socket.join(`user:${socket.data.userId}`);
    this.realtime.markOnline(socket.data.userId);
  }

  async handleDisconnect(socket: AuthedSocket) {
    const userId = socket.data?.userId;
    if (!userId) return;
    this.realtime.markOffline(userId);
    // Rooms the user is still connected to through another tab/socket.
    const others = await this.server.in(`user:${userId}`).fetchSockets();
    const still = new Set<string>();
    for (const s of others) for (const room of s.rooms) if (room.startsWith("room:")) still.add(room.slice(5));
    this.rooms.disconnected(userId, still);
  }

  @SubscribeMessage("room:join")
  join(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: { code?: unknown }) {
    if (!allow(s)) return { ok: false, error: "Slow down" };
    const code = String(body?.code ?? "").toUpperCase();
    if (!CODE_RE.test(code)) return { ok: false, error: "Invalid room code" };
    return handle(() => this.rooms.join(code, s.data.userId, s.id));
  }

  @SubscribeMessage("room:leave")
  leave(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: { code?: unknown }) {
    const code = String(body?.code ?? "");
    if (!CODE_RE.test(code)) return { ok: false, error: "Invalid room code" };
    return handle(() => this.rooms.leave(code, s.data.userId, s.id));
  }

  @SubscribeMessage("game:move")
  move(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: { code?: unknown; move?: unknown }) {
    if (!allow(s)) return { ok: false, error: "Slow down" };
    const code = String(body?.code ?? "");
    if (!CODE_RE.test(code)) return { ok: false, error: "Invalid room code" };
    return handle(() => this.rooms.move(code, s.data.userId, body.move));
  }

  @SubscribeMessage("game:resign")
  resign(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: { code?: unknown }) {
    const code = String(body?.code ?? "");
    if (!CODE_RE.test(code)) return { ok: false, error: "Invalid room code" };
    return handle(() => this.rooms.resign(code, s.data.userId));
  }

  @SubscribeMessage("game:rematch")
  rematch(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: { code?: unknown }) {
    if (!allow(s)) return { ok: false, error: "Slow down" };
    const code = String(body?.code ?? "");
    if (!CODE_RE.test(code)) return { ok: false, error: "Invalid room code" };
    return handle(() => this.rooms.rematch(code, s.data.userId));
  }

  @SubscribeMessage("queue:join")
  async queueJoin(@ConnectedSocket() s: AuthedSocket, @MessageBody() body: { gameSlug?: unknown }) {
    if (!allow(s, 5)) return { ok: false, error: "Slow down" };
    const slug = String(body?.gameSlug ?? "");
    if (!SLUG_RE.test(slug)) return { ok: false, error: "Invalid game" };
    return handle(async () => {
      const code = await this.rooms.enqueue(s.data.userId, slug);
      if (code) {
        // Tell both players (all their tabs) where to go.
        const room = this.rooms.roomSummary(code);
        this.server.to(`user:${s.data.userId}`).emit("queue:matched", { code });
        const host = await this.prisma.gameRoom.findUnique({ where: { code }, select: { hostId: true } });
        if (host) this.server.to(`user:${host.hostId}`).emit("queue:matched", { code });
        return { matched: true, code: room.code };
      }
      return { matched: false };
    });
  }

  @SubscribeMessage("queue:leave")
  queueLeave(@ConnectedSocket() s: AuthedSocket) {
    this.rooms.leaveQueues(s.data.userId);
    return { ok: true };
  }
}
