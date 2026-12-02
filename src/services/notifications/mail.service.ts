import { Injectable } from '@nestjs/common';
import nodemailer, { type Transporter, type SendMailOptions } from 'nodemailer';
@Injectable()
export class MailService {
  private readonly transport: Transporter | undefined;
  readonly reason: string;
  readonly publicUrl: string;
  constructor() {
    const env = process.env;
    this.publicUrl = env.APP_PUBLIC_URL ?? '';
    if (env.NOTIFICATIONS_ENABLED !== 'true') {
      this.reason = 'NOTIFICATIONS_ENABLED is false';
      return;
    }
    const missing = [
      'SMTP_HOST',
      'SMTP_PORT',
      'SMTP_USER',
      'SMTP_PASSWORD',
      'MAIL_FROM',
      'APP_PUBLIC_URL',
    ].filter((key) => !env[key]);
    const port = Number(env.SMTP_PORT);
    let validUrl = false;
    try {
      const url = new URL(this.publicUrl);
      validUrl =
        ['http:', 'https:'].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash;
    } catch {
      /* Invalid configuration disables delivery. */
    }
    if (
      missing.length ||
      !validUrl ||
      !Number.isInteger(port) ||
      port < 1 ||
      port > 65535 ||
      (env.SMTP_SECURE !== undefined && !['true', 'false'].includes(env.SMTP_SECURE))
    ) {
      this.reason = missing.length
        ? `missing configuration: ${missing.join(', ')}`
        : 'invalid SMTP or public URL configuration';
      return;
    }
    this.reason = 'enabled';
    this.transport = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port,
      secure: env.SMTP_SECURE === 'true',
      requireTLS: env.SMTP_SECURE !== 'true',
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD },
      logger: false,
      debug: false,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
    });
  }
  get isEnabled() {
    return this.transport !== undefined;
  }
  async send(message: SendMailOptions): Promise<void> {
    if (!this.transport) throw new Error('Email transport disabled');
    await this.transport.sendMail({
      ...message,
      from: process.env.MAIL_FROM,
      disableFileAccess: true,
      disableUrlAccess: true,
    });
  }
}
