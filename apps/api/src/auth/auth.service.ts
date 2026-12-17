import { BadRequestException, ConflictException, ForbiddenException, Injectable, UnauthorizedException } from "@nestjs/common";
import { forgetSession, forgetUser } from "../common/session-cache";
import { JwtService } from "@nestjs/jwt";
import * as argon2 from "argon2";
import { createHash, randomBytes } from "crypto";
import { config } from "../common/config";
import { MailerService } from "../common/mailer.service";
import * as mail from "../common/email-templates";
import { AuditService } from "../common/audit.service";
import { PrismaService } from "../prisma/prisma.service";
import type { RegisterDto } from "./auth.dto";
import { usernameBase, type GoogleProfile } from "./google";

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
/** Not an argon2 hash, so password login can never match it. Google-only users can set a password via "Forgot password". */
export const NO_PASSWORD = "!no-password";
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
    // Awaited so serverless hosts (Vercel) don't freeze the function before the mail is out; the mailer never throws.
    await this.sendVerification(user.id, user.email, user.username).catch(() => false);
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

  /**
   * Sign in with a verified Google identity:
   *  1. a user already linked to this Google account → signed in;
   *  2. a user with the same email → linked, then signed in. If that account's email was never verified,
   *     whoever created it may not own the address, so its password is cleared and its sessions revoked
   *     (blocks "pre-registering" someone else's email and keeping access after they link Google);
   *  3. otherwise a new account is created with a unique username derived from the Google name.
   */
  async loginWithGoogle(g: GoogleProfile, meta: { ip?: string; ua?: string }) {
    let user = await this.prisma.user.findUnique({ where: { googleSub: g.sub } });
    if (!user) {
      const byEmail = await this.prisma.user.findUnique({ where: { email: g.email } });
      if (byEmail) {
        if (byEmail.googleSub && byEmail.googleSub !== g.sub) throw new ConflictException("This email is linked to a different Google account");
        const unverified = !byEmail.emailVerifiedAt;
        const [updated] = await this.prisma.$transaction([
          this.prisma.user.update({
            where: { id: byEmail.id },
            data: { googleSub: g.sub, emailVerifiedAt: byEmail.emailVerifiedAt ?? new Date(), ...(unverified ? { passwordHash: NO_PASSWORD } : {}) },
          }),
          ...(unverified ? [this.prisma.authSession.updateMany({ where: { userId: byEmail.id, revokedAt: null }, data: { revokedAt: new Date() } })] : []),
        ]);
        user = updated;
        if (unverified) forgetUser(byEmail.id);
        await this.audit.record(user.id, "auth.google_linked", "User", user.id, unverified ? { passwordCleared: true } : undefined, meta.ip);
      } else {
        const username = await this.freeUsername(usernameBase(g));
        user = await this.prisma.user.create({
          data: {
            email: g.email, username, passwordHash: NO_PASSWORD, googleSub: g.sub, emailVerifiedAt: new Date(),
            profile: { create: { displayName: g.name ?? username } },
            stats: { create: {} },
          },
        });
        await this.audit.record(user.id, "user.register", "User", user.id, { via: "google" }, meta.ip);
      }
    }
    if (user.status === "BANNED") throw new ForbiddenException("This account has been banned");
    if (user.status === "SUSPENDED") throw new ForbiddenException("This account is suspended");
    return this.createSession(user.id, meta);
  }

  /** `base`, else `base` + 2–4 random digits, whichever is free (case-insensitive, like registration). */
  private async freeUsername(base: string) {
    for (let i = 0; i < 8; i++) {
      const candidate = i === 0 ? base : `${base.slice(0, 16)}${Math.floor(10 ** Math.min(1 + i, 3) + Math.random() * 9 * 10 ** Math.min(1 + i, 3))}`;
      const taken = await this.prisma.user.findFirst({ where: { username: { equals: candidate, mode: "insensitive" } }, select: { id: true } });
      if (!taken) return candidate;
    }
    return `player_${randomBytes(5).toString("hex")}`;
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
    forgetSession(sessionId);
  }

  async me(userId: string) {
    const user = await this.prisma.user.findUniqueOrThrow({
      where: { id: userId },
      select: {
        id: true, email: true, username: true, role: true, emailVerifiedAt: true, createdAt: true, passwordHash: true, googleSub: true,
        profile: { select: { displayName: true, avatarUrl: true, bio: true, country: true, isPrivate: true, showOnlineStatus: true, allowMessagesFrom: true, notificationPrefs: true } },
        stats: { select: { xp: true, level: true, currentStreak: true } },
      },
    });
    // Never send the hash or the Google id to the browser; only whether each sign-in method is set up.
    const { passwordHash, googleSub, ...rest } = user;
    return { ...rest, hasPassword: passwordHash !== NO_PASSWORD, googleLinked: !!googleSub, verificationRequired: config.emailVerificationRequired };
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
    // Conditional update so two simultaneous clicks can't both use the same one-time link.
    const used = await this.prisma.passwordResetToken.updateMany({ where: { id: t.id, usedAt: null }, data: { usedAt: new Date() } });
    if (used.count !== 1) throw new BadRequestException("This link is invalid or has expired");
    return t.userId;
  }

  /** Issues a fresh 48-hour link (older unused ones stop working) and emails it. Resolves false if the mail could not be sent. */
  async sendVerification(userId: string, email: string, username: string) {
    const origin = config.webOrigins[0];
    const raw = await this.issueToken(userId, "verify", 48 * 3600_000);
    return this.mailer.send(email, mail.verifyEmail(username, `${origin}/verify-email?token=${raw}`, origin));
  }

  /**
   * Confirms the address behind a verification link. Opening a link again (double click, a mail app pre-opening
   * links to scan them, another tab) is not an error once the account is confirmed: it reports `alreadyVerified`.
   */
  async verifyEmail(raw: string): Promise<{ alreadyVerified: boolean; username: string }> {
    const t = await this.prisma.passwordResetToken.findUnique({ where: { tokenHash: sha256(raw) }, select: { purpose: true, usedAt: true, user: { select: { username: true, emailVerifiedAt: true } } } });
    if (t?.purpose === "verify" && t.usedAt && t.user.emailVerifiedAt) return { alreadyVerified: true, username: t.user.username };
    const userId = await this.consumeToken(raw, "verify");
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { email: true, username: true, emailVerifiedAt: true } });
    if (user.emailVerifiedAt) return { alreadyVerified: true, username: user.username };
    await this.prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
    await this.audit.record(userId, "auth.email_verified", "User", userId);
    await this.mailer.send(user.email, mail.welcome(user.username, config.webOrigins[0]));
    return { alreadyVerified: false, username: user.username };
  }

  /** Always resolves the same way so the endpoint cannot be used to enumerate accounts. */
  async forgotPassword(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status === "BANNED") return;
    const raw = await this.issueToken(user.id, "reset", 3600_000);
    const origin = config.webOrigins[0];
    // Awaited (serverless hosts may stop the function once the response is sent). The endpoint is rate limited.
    await this.mailer.send(email, mail.resetPassword(`${origin}/reset-password?token=${raw}`, origin));
  }

  async resetPassword(raw: string, password: string) {
    const userId = await this.consumeToken(raw, "reset");
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      // Log out everywhere after a reset.
      this.prisma.authSession.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    forgetUser(userId);
    await this.audit.record(userId, "auth.password_reset", "User", userId);
    await this.notifyPasswordChanged(userId);
  }

  async changePassword(userId: string, sessionId: string, current: string, next: string) {
    const user = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!(await argon2.verify(user.passwordHash, current).catch(() => false))) throw new BadRequestException("Current password is incorrect");
    const passwordHash = await argon2.hash(next, { type: argon2.argon2id });
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id: userId }, data: { passwordHash } }),
      this.prisma.authSession.updateMany({ where: { userId, revokedAt: null, id: { not: sessionId } }, data: { revokedAt: new Date() } }),
    ]);
    forgetUser(userId);
    await this.audit.record(userId, "auth.password_changed", "User", userId);
    await this.notifyPasswordChanged(userId);
  }

  private async notifyPasswordChanged(userId: string) {
    const u = await this.prisma.user.findUnique({ where: { id: userId }, select: { email: true, username: true } }).catch(() => null);
    if (u) await this.mailer.send(u.email, mail.passwordChanged(u.username, config.webOrigins[0]));
  }
}
