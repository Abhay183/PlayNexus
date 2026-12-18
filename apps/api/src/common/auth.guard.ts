import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { cacheSession, getCachedSession, getStaleSession, touchCachedSession, type CachedSession } from "./session-cache";
import { Reflector } from "@nestjs/core";
import { JwtService } from "@nestjs/jwt";
import type { Request } from "express";
import { PrismaService } from "../prisma/prisma.service";
import { config } from "./config";
import { AUTH_KEY, PERM_KEY } from "./decorators";
import { can, type Permission } from "./permissions";
import type { AuthUser } from "./types";

export interface SessionJwt { sub: string; sid: string; typ: "session" }

/**
 * Global guard. Resolves the session cookie into `req.user` for every request
 * (so public routes can personalise), then enforces @RequireAuth / @RequirePermission.
 * Sessions are read from the DB and remembered for 30 s (common/session-cache.ts); logout, bans and role
 * changes clear that memory, so they still take effect immediately.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector, private jwt: JwtService, private prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (context.getType() !== "http") return true;
    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    req.user = await this.resolve(req);

    const targets = [context.getHandler(), context.getClass()];
    const perm = this.reflector.getAllAndOverride<Permission | undefined>(PERM_KEY, targets);
    const needsAuth = this.reflector.getAllAndOverride<boolean | undefined>(AUTH_KEY, targets) || !!perm;

    if (needsAuth && !req.user) throw new UnauthorizedException("Please log in");
    if (perm && req.user && !can(req.user.role, perm)) throw new ForbiddenException("Insufficient permissions");
    return true;
  }

  private async resolve(req: Request): Promise<AuthUser | undefined> {
    const token = req.cookies?.[config.sessionCookie];
    if (!token) return undefined;
    let payload: SessionJwt;
    try {
      payload = await this.jwt.verifyAsync<SessionJwt>(token);
    } catch {
      return undefined;
    }
    if (payload.typ !== "session") return undefined;
    let session = getCachedSession(payload.sid);
    if (session === undefined) {
      // Recently used session: answer from memory and re-read it in the background (see SESSION_STALE_MS).
      const stale = getStaleSession(payload.sid);
      if (stale) { session = stale; this.refresh(payload.sid); }
      else session = await this.load(payload.sid);
    }
    if (!session || session.revoked || session.expiresAt < Date.now() || session.userId !== payload.sub) return undefined;
    if (session.status !== "ACTIVE") return undefined;

    // Cheap presence tracking: write at most every 5 minutes.
    const now = Date.now();
    if (now - session.lastSeenAt > 5 * 60_000) {
      touchCachedSession(payload.sid, now);
      session.lastSeenAt = now;
      void this.prisma.user.update({ where: { id: session.userId }, data: { lastSeenAt: new Date(now) } }).catch(() => undefined);
    }
    return { id: session.userId, username: session.username, role: session.role as AuthUser["role"], sessionId: payload.sid };
  }

  private async load(sid: string): Promise<CachedSession | null> {
    const row = await this.prisma.authSession.findUnique({
      where: { id: sid },
      select: { revokedAt: true, expiresAt: true, user: { select: { id: true, username: true, role: true, status: true, lastSeenAt: true } } },
    });
    const session = row
      ? { userId: row.user.id, username: row.user.username, role: row.user.role, status: row.user.status, revoked: !!row.revokedAt, expiresAt: row.expiresAt.getTime(), lastSeenAt: row.user.lastSeenAt?.getTime() ?? 0 }
      : null;
    cacheSession(sid, session);
    return session;
  }

  /** One background re-read per session at a time; a failed read leaves the stale entry to expire on its own. */
  private refreshing = new Set<string>();
  private refresh(sid: string) {
    if (this.refreshing.has(sid)) return;
    this.refreshing.add(sid);
    void this.load(sid).catch(() => undefined).finally(() => this.refreshing.delete(sid));
  }
}
