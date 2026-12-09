import { Body, Controller, Get, HttpCode, Post, Req, Res } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { config } from "../common/config";
import { CurrentUser, RequireAuth } from "../common/decorators";
import type { AuthUser } from "../common/types";
import { ChangePasswordDto, ForgotPasswordDto, LoginDto, RegisterDto, ResetPasswordDto, VerifyEmailDto } from "./auth.dto";
import { AuthService } from "./auth.service";

const AUTH_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@Controller("auth")
export class AuthController {
  constructor(private auth: AuthService) {}

  private setCookie(res: Response, token: string, expires: Date) {
    res.cookie(config.sessionCookie, token, {
      httpOnly: true,
      secure: config.cookieSecure,
      sameSite: "lax",
      path: "/",
      expires,
    });
  }

  private meta(req: Request) {
    return { ip: req.ip, ua: req.headers["user-agent"] };
  }

  @Post("register")
  @Throttle(AUTH_LIMIT)
  async register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { token, expiresAt } = await this.auth.register(dto, this.meta(req));
    this.setCookie(res, token, expiresAt);
    return { ok: true };
  }

  @Post("login")
  @HttpCode(200)
  @Throttle(AUTH_LIMIT)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { token, expiresAt } = await this.auth.login(dto.identifier, dto.password, this.meta(req));
    this.setCookie(res, token, expiresAt);
    return { ok: true };
  }

  @Post("logout")
  @HttpCode(200)
  async logout(@CurrentUser() user: AuthUser | undefined, @Res({ passthrough: true }) res: Response) {
    if (user) await this.auth.logout(user.sessionId);
    res.clearCookie(config.sessionCookie, { path: "/" });
    return { ok: true };
  }

  @Get("me")
  async me(@CurrentUser() user: AuthUser | undefined) {
    // 200 with null (instead of 401) keeps the client's "am I logged in?" check quiet.
    return user ? this.auth.me(user.id) : null;
  }

  @Post("socket-token")
  @HttpCode(200)
  @RequireAuth()
  async socketToken(@CurrentUser() user: AuthUser) {
    return { token: await this.auth.socketToken(user.id, user.sessionId) };
  }

  @Post("verify-email")
  @HttpCode(200)
  @Throttle(AUTH_LIMIT)
  async verifyEmail(@Body() dto: VerifyEmailDto) {
    await this.auth.verifyEmail(dto.token);
    return { ok: true };
  }

  @Post("resend-verification")
  @HttpCode(200)
  @RequireAuth()
  @Throttle({ default: { limit: 3, ttl: 3600_000 } })
  async resend(@CurrentUser() user: AuthUser) {
    const me = await this.auth.me(user.id);
    if (!me.emailVerifiedAt) await this.auth.sendVerification(user.id, me.email);
    return { ok: true };
  }

  @Post("forgot-password")
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 3600_000 } })
  async forgot(@Body() dto: ForgotPasswordDto) {
    await this.auth.forgotPassword(dto.email);
    return { ok: true, message: "If an account exists for that email, a reset link has been sent." };
  }

  @Post("reset-password")
  @HttpCode(200)
  @Throttle(AUTH_LIMIT)
  async reset(@Body() dto: ResetPasswordDto) {
    await this.auth.resetPassword(dto.token, dto.password);
    return { ok: true };
  }

  @Post("change-password")
  @HttpCode(200)
  @RequireAuth()
  @Throttle(AUTH_LIMIT)
  async change(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto) {
    await this.auth.changePassword(user.id, user.sessionId, dto.currentPassword, dto.newPassword);
    return { ok: true };
  }
}
