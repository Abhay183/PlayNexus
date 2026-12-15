import { Body, Controller, Get, HttpCode, Logger, NotFoundException, Post, Query, Req, Res, ServiceUnavailableException } from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { Throttle } from "@nestjs/throttler";
import type { Request, Response } from "express";
import { config } from "../common/config";
import { CurrentUser, RequireAuth } from "../common/decorators";
import type { AuthUser } from "../common/types";
import { ChangePasswordDto, ForgotPasswordDto, LoginDto, RegisterDto, ResetPasswordDto, VerifyEmailDto } from "./auth.dto";
import { AuthService } from "./auth.service";
import { authUrl, exchangeCode, randomToken, safeNext } from "./google";

interface OAuthState { typ: "oauth"; state: string; verifier: string; next: string }
const OAUTH_PATH = "/api/auth/google";

const AUTH_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@Controller("auth")
export class AuthController {
  private readonly log = new Logger("GoogleAuth");
  constructor(private auth: AuthService, private jwt: JwtService) {}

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

  /** Which sign-in providers are configured, so the web can show or hide their buttons. */
  @Get("providers")
  providers() {
    // email: whether verification/reset emails go out (in development they are printed to the API console instead).
    return { google: !!config.google, email: !!config.smtp || !config.isProd };
  }

  /** Step 1: send the browser to Google. State + PKCE verifier live in a signed, short-lived cookie. */
  @Get("google")
  @Throttle(AUTH_LIMIT)
  async google(@Query("next") next: string | undefined, @Res() res: Response) {
    const g = config.google;
    if (!g) throw new NotFoundException();
    const st: OAuthState = { typ: "oauth", state: randomToken(), verifier: randomToken(), next: safeNext(next) };
    const token = await this.jwt.signAsync(st, { expiresIn: "10m" });
    res.cookie(config.oauthCookie, token, { httpOnly: true, secure: config.cookieSecure, sameSite: "lax", path: OAUTH_PATH, maxAge: 10 * 60_000 });
    res.redirect(302, authUrl(g, st.state, st.verifier));
  }

  /** Step 2: Google sends the browser back here (through the web domain's /api proxy). */
  @Get("google/callback")
  @Throttle(AUTH_LIMIT)
  async googleCallback(@Query("code") code: string | undefined, @Query("state") state: string | undefined, @Query("error") error: string | undefined, @Req() req: Request, @Res() res: Response) {
    const g = config.google;
    if (!g) throw new NotFoundException();
    const fail = (reason: string) => res.redirect(302, `/login?error=${encodeURIComponent(reason)}`);
    const raw = req.cookies?.[config.oauthCookie] as string | undefined;
    res.clearCookie(config.oauthCookie, { path: OAUTH_PATH });
    if (error) return fail(error === "access_denied" ? "google_cancelled" : "google_failed");
    let st: OAuthState | null = null;
    try { st = raw ? await this.jwt.verifyAsync<OAuthState>(raw) : null; } catch { st = null; }
    if (!st || st.typ !== "oauth" || !code || !state || state !== st.state) return fail("google_expired");
    try {
      const profile = await exchangeCode(g, code, st.verifier);
      const { token, expiresAt } = await this.auth.loginWithGoogle(profile, this.meta(req));
      this.setCookie(res, token, expiresAt);
      return res.redirect(302, st.next);
    } catch (e) {
      const status = (e as { status?: number }).status;
      if (status === 403) return fail("account_blocked");
      if (status === 409) return fail("google_conflict");
      this.log.warn(`Google sign-in failed: ${(e as Error).message}`);
      return fail("google_failed");
    }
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
    return { ok: true, ...(await this.auth.verifyEmail(dto.token)) };
  }

  @Post("resend-verification")
  @HttpCode(200)
  @RequireAuth()
  @Throttle({ default: { limit: 3, ttl: 3600_000 } })
  async resend(@CurrentUser() user: AuthUser) {
    const me = await this.auth.me(user.id);
    if (me.emailVerifiedAt) return { ok: true, alreadyVerified: true };
    const sent = await this.auth.sendVerification(user.id, me.email, me.username);
    if (!sent) throw new ServiceUnavailableException("We couldn't send the email right now. Please try again in a few minutes.");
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
