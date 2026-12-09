import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import * as argon2 from "argon2";
import { createHash, randomBytes } from "crypto";
import { config } from "../common/config";
import { MailerService } from "../common/mailer.service";
import { AuditService } from "../common/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import type { RegisterDto } from "./auth.dto";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
// A real argon2 hash used to equalise timing when the user does not exist.
let dummyHash: Promise<string> | null = null;

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private jwt: JwtService, private mailer: MailerService, private audit: AuditService) {}

  async register(dto: RegisterDto, meta: { ip?: string; ua?: string }) {
    const exists = await this.prisma.user.findFirst({
      where: { OR: [{ email: dto.email }, { username: { equals: dto.username, mode: "insensitive" } }] },
      select: { email: true },
    });
    if (exists) throw new ConflictException(exists.email === dto.email ? "Email is already registered" : "Username is taken");

    const passwordHash = await argon2.hash(dto.password, { type: argon2.argon2id });
    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        username: dto.username,
        passwordHash,
        profile: { create: { displayName: dto.username } },
        stats: { create: {} },
      },
    });
    await this.sendVerification(user.id, user.email);
    await this.audit.record(user.id, "user.register", "User", user.id, undefined, meta.ip);
    return this.createSession(user.id, meta);
  }

  async login(identifier: string, password: string, meta: { ip?: string; ua?: string }) {
    const id = identifier.toLowerCase();
    const user = await this.prisma.user.findFirst({
      where: { OR: [{ email: id }, { username: { equals: identifier, mode: "insensitive" } }] },
    });
    if (!user) {
      dummyHash ??= argon2.hash("timing-equaliser-password");
      await argon2.verify(await dummyHash, password).catch(() => false);
      throw new UnauthorizedException("Invalid credentials");
    }
    const ok = await argon2.verify(user.passwordHash, password).catch(() => false);
    if (!ok) {
      await this.audit.record(user.id, "auth.login_failed", "User", user.id, undefined, meta.ip);
      throw new UnauthorizedException("Invalid credentials");
    }
    if (user.status === "BANNED") throw new ForbiddenException("This account has been banned");
    if (user.status === "SUSPENDED") throw new ForbiddenException("This account is suspended");
    return this.createSession(user.id, meta);
  }

  private async createSession(userId: string, meta: { ip?: string; ua?: string }) {
    const expiresAt = new Date(Date.now() + config.sessionDays * 86_400_000);
    const session = await this.prisma.authSession.create({
      data: { userId, expiresAt, ip: meta.ip?.slice(0, 64), userAgent: meta.ua?.slice(0, 300) },
    });
    const token = await this.jwt.signAsync({ sub: userId, sid: session.id, typ: "session" }, { expiresIn: `${config.sessionDays}d` });
    return { token, expiresAt };
  }

  async logout(sessionId: string) {
    await this.prisma.authSession.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true, email: true, username: true, role: true, emailVerifiedAt: true, createdAt: true,
        profile: { select: { displayName: true, avatarUrl: true, bio: true, country: true, isPrivate: true, showOnlineStatus: true, allowMessagesFrom: true, notificationPrefs: true } },
        stats: { select: { xp: true, level: true, currentStreak: true } },
      },
    });
    return user;
  }

  /** Short-lived token the browser uses to authenticate its Socket.IO connection. */
  async socketToken(userId: string, sessionId: string) {
    return this.jwt.signAsync({ sub: userId, sid: sessionId, typ: "socket" }, { expiresIn: "2m" });
  }

  private async issueToken(userId: string, purpose: "reset" | "verify", ttlMs: number) {
    const raw = randomBytes(32).toString("base64url");
    await this.prisma.passwordResetToken.updateMany({ where: { userId, purpose, usedAt: null }, data: { usedAt: new Date() } });
    await this.prisma.passwordResetToken.create({ data: { userId, purpose, tokenHash: sha256(raw), expiresAt: new Date(Date.now() + ttlMs) } });
    return raw;
  }

  private async consumeToken(raw: string, purpose: "reset" | "verify") {
    const t = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(raw) } });
    if (!t || t.purpose !== purpose || t.usedAt || t.expiresAt < new Date()) throw new BadRequestException("This link is invalid or has expired");
    await this.prisma.passwordResetToken.update({ where: { id: t.id }, data: { usedAt: new Date() } });
    return t.userId;
  }

  async sendVerification(userId: string, email: string) {
    const raw = await this.issueToken(userId, "verify", 48 * 3600_000);
    const link = `${config.webOrigins[0]}/verify-email?token=${raw}`;
    await this.mailer.send(email, "Verify your PlayNexus email", `Welcome to PlayNexus!\n\nConfirm your email address:\n${link}\n\nThis link expires in 48 hours.`);
  }

  async verifyEmail(raw: string) {
    const userId = await this.consumeToken(raw, "verify");
    await this.prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
  }

  /** Always resolves the same way so the endpoint cannot be used to enumerate accounts. */
  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status === "BANNED") return;
    const raw = await this.issueToken(user.id, "reset", 3600_000);
    const link = `${config.webOrigins[0]}/reset-password?token=${raw}`;
    await this.mailer.send(email, "Reset your PlayNexus password", `Someone requested a password reset for your PlayNexus account.\n\nReset it here (valid for 1 hour):\n${link}\n\nIf this wasn't you, ignore this email.`);
  }

  async resetPassword(raw: string, password: string) {
    const userId = await this.consumeToken(raw, "reset");
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      // Log out everywhere after a reset.
      this.prisma.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.record(userId, "auth.password_reset", "User", userId);
  }

  async changePassword(userId: string, sessionId: string, current: string, next: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await argon2.verify(user.passwordHash, current).catch(() => false))) throw new BadRequestException("Current password is incorrect");
    const passwordHash = await argon2.hash(next, { type: argon2.argon2id });
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.authSession.updateMany({ where: { userId, revokedAt: null, id: { not: sessionId } }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.record(userId, "auth.password_changed", "User", userId);
  }
}
