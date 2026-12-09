import { CanActivate, ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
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
 * Sessions are checked against the DB on each request so logout / bans take effect immediately.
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
    const session = await this.prisma.authSession.findUnique({
      where: { id: payload.sid },
      select: { revokedAt: true, expiresAt: true, user: { select: { id: true, username: true, role: true, status: true, lastSeenAt: true } } },
    });
    if (!session || session.revokedAt || session.expiresAt < new Date() || session.user.id !== payload.sub) return undefined;
    if (session.user.status !== "ACTIVE") return undefined;

    // Cheap presence tracking: write at most every 5 minutes.
    const seen = session.user.lastSeenAt?.getTime() ?? 0;
    if (Date.now() - seen > 5 * 60_000) {
      void this.prisma.user.update({ where: { id: session.user.id }, data: { lastSeenAt: new Date() } }).catch(() => undefined);
    }
    return { id: session.user.id, username: session.user.username, role: session.user.role, sessionId: payload.sid };
  }
}
