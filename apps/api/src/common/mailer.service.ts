import { Global, Injectable, Logger, Module } from "@nestjs/common";
import nodemailer, { type Transporter } from "nodemailer";
import { config } from "./config";

/**
 * Optional email. Uses SMTP_URL if configured (any free SMTP account works);
 * otherwise logs the message so local development needs no email provider.
 */
@Injectable()
export class MailerService {
  private readonly log = new Logger("Mailer");
  private transport: Transporter | null = config.smtpUrl ? nodemailer.createTransport(config.smtpUrl) : null;

  get enabled() { return !!this.transport; }

  async send(to: string, subject: string, text: string) {
    if (!this.transport) {
      if (!config.isProd) this.log.warn(`[dev email] to=${to} subject="${subject}"\n${text}`);
      else this.log.warn(`Email not sent (SMTP_URL not configured): ${subject}`);
      return;
    }
    await this.transport.sendMail({ to, subject, text, from: "PlayNexus <no-reply@playnexus.local>" });
  }
}

@Global()
@Module({ providers: [MailerService], exports: [MailerService] })
export class MailerModule {}
