import { ForbiddenException } from "@nestjs/common";
import type { PrismaService } from "../prisma/prisma.service";
import { config } from "./config";

/** Code the web app checks to show "confirm your email" instead of a generic error. */
export const EMAIL_UNVERIFIED = "Confirm your email address to play online – check your inbox for the link.";

/**
 * Online play (rooms, quick match, tournaments) needs a confirmed email when EMAIL_VERIFICATION_REQUIRED is on
 * (the default once SMTP is configured). Solo games, browsing and profiles stay open to unverified accounts.
 */
export async function assertCanPlayOnline(prisma: PrismaService, userId: string) {
  if (!config.emailVerificationRequired) return;
  const u = await prisma.user.findUnique({ where: { id: userId }, select: { emailVerifiedAt: true } });
  if (!u?.emailVerifiedAt) throw new ForbiddenException(EMAIL_UNVERIFIED);
}
