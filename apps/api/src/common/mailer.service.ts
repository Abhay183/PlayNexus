import { Global, Injectable, Logger, Module, type OnApplicationBootstrap } from "@nestjs/common";
import nodemailer, { type Transporter } from "nodemailer";
import { config } from "./config";
import type { Email } from "./email-templates";

/**
 * Transactional email over SMTP (SMTP_URL, or SMTP_HOST/PORT/USER/PASS). Without SMTP configured, messages are
 * logged in development and skipped in production. Sending never throws: a mail outage must not break sign-up
 * or password reset, so failures are logged (without credentials) and reported as `false`.
 */
@Injectable()
export class MailerService implements OnApplicationBootstrap {
  private readonly log = new Logger("Mailer");
  private transport: Transporter | null = MailerService.createTransport();

  private static createTransport(): Transporter | null {
    const s = config.smtp;
    if (!s) return null;
    const timeouts = { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 };
    if ("url" in s) return nodemailer.createTransport({ url: s.url, ...timeouts });
    return nodemailer.createTransport({ host: s.host, port: s.port, secure: s.secure, auth: s.user ? { user: s.user, pass: s.pass ?? "" } : undefined, ...timeouts });
  }

  get enabled() { return !!this.transport; }

  /** Checks the SMTP login once at startup so a wrong password shows up in the logs immediately, not at the first sign-up. */
  onApplicationBootstrap() {
    if (!this.transport) {
      this.log.log(config.isProd ? "SMTP not configured: emails are disabled" : "SMTP not configured: emails are printed to this console");
      return;
    }
    this.transport.verify().then(
      () => this.log.log("SMTP connection verified"),
      (e: unknown) => this.log.error(`SMTP check failed: ${describe(e)}`),
    );
  }

  async send(to: string, mail: Email): Promise<boolean> {
    if (!this.transport) {
      // Development without SMTP: print the message (links included) so flows can be tested locally.
      if (!config.isProd) { this.log.warn(`[dev email] to=${to} subject="${mail.subject}"\n${mail.text}`); return true; }
      this.log.warn(`Email not sent (SMTP not configured): ${mail.subject}`);
      return false;
    }
    try {
      await this.transport.sendMail({ to, from: config.mailFrom, subject: mail.subject, text: mail.text, html: mail.html });
      return true;
    } catch (e) {
      this.log.error(`Email "${mail.subject}" failed: ${describe(e)}`);
      return false;
    }
  }
}

/** Error summary safe for logs: nodemailer errors can echo the SMTP conversation, so keep only code + first line. */
function describe(e: unknown) {
  const err = e as { code?: string; responseCode?: number; message?: string };
  return [err.code, err.responseCode, String(err.message ?? e).split("\n")[0].slice(0, 200)].filter(Boolean).join(" ");
}

@Global()
@Module({ providers: [MailerService], exports: [MailerService] })
export class MailerModule {}
