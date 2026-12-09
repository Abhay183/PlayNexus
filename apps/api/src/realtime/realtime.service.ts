import { Global, Injectable, Module } from "@nestjs/common";
import type { Server } from "socket.io";

/** Lets any service push events to connected users. Socket server is attached by the gateway on init. */
@Injectable()
export class RealtimeService {
  private server: Server | null = null;
  private online = new Map<string, number>(); // userId -> open socket count

  attach(server: Server) { this.server = server; }

  toUser(userId: string, event: string, payload: unknown) {
    this.server?.to(`user:${userId}`).emit(event, payload);
  }

  markOnline(userId: string) { this.online.set(userId, (this.online.get(userId) ?? 0) + 1); }
  markOffline(userId: string) {
    const n = (this.online.get(userId) ?? 1) - 1;
    if (n <= 0) this.online.delete(userId); else this.online.set(userId, n);
    return n <= 0;
  }
  isOnline(userId: string) { return this.online.has(userId); }
  onlineCount() { return this.online.size; }
}

@Global()
@Module({ providers: [RealtimeService], exports: [RealtimeService] })
export class RealtimeModule {}
