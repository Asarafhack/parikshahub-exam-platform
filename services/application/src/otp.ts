import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { globalClock } from '@parikshahub/shared';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

export interface EmailTransport {
  name: string;
  sendMail(msg: EmailMessage): Promise<{ accepted: boolean }>;
}

/**
 * Safe development email transport (does not require paid SMTP credentials locally).
 * In production, configure SMTP_HOST / SMTP_USER / SMTP_PASS with Nodemailer.
 */
export class DevMockEmailTransport implements EmailTransport {
  name = 'dev-mock-smtp-transport';
  sentCount = 0;
  lastRecipient: string | null = null;

  async sendMail(msg: EmailMessage): Promise<{ accepted: boolean }> {
    this.sentCount += 1;
    this.lastRecipient = msg.to;
    return { accepted: true };
  }
}

export class SmtpEmailTransport implements EmailTransport {
  name = 'nodemailer-smtp-transport';
  private transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT ?? 587),
    secure: process.env.SMTP_SECURE === 'true',
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 5000,
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });

  async sendMail(msg: EmailMessage): Promise<{ accepted: boolean }> {
    const info = await this.transporter.sendMail({
      from: process.env.MAIL_FROM ?? 'no-reply@parikshahub.example',
      to: msg.to,
      subject: msg.subject,
      text: msg.text,
    });
    return { accepted: (info.accepted?.length ?? 0) > 0 };
  }
}

export class BrevoApiEmailTransport implements EmailTransport {
  name = 'brevo-https-api-transport';

  async sendMail(msg: EmailMessage): Promise<{ accepted: boolean }> {
    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) throw new Error('BREVO_API_KEY not configured');
    const res = await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': apiKey,
        'Content-Type': 'application/json',
        accept: 'application/json',
      },
      body: JSON.stringify({
        sender: { email: process.env.MAIL_FROM ?? 'epic786games@gmail.com', name: 'ParikshaHub' },
        to: [{ email: msg.to }],
        subject: msg.subject,
        textContent: msg.text,
      }),
    });
    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Brevo API error (${res.status}): ${errText}`);
    }
    return { accepted: true };
  }
}

function createDefaultEmailTransport(): EmailTransport {
  if (!process.env.VITEST && process.env.BREVO_API_KEY) {
    return new BrevoApiEmailTransport();
  }
  if (!process.env.VITEST && process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
    return new SmtpEmailTransport();
  }
  return new DevMockEmailTransport();
}

export interface OtpRecord {
  email: string;
  otpHash: string;
  expiresAtMs: number;
  attempts: number;
  consumed: boolean;
  issuedAtMs: number;
}

export class OtpService {
  private records = new Map<string, OtpRecord>();
  private rateBuckets = new Map<string, { count: number; resetAtMs: number }>();
  private readonly maxAttempts = 5;
  private readonly ttlMs = 5 * 60 * 1000;
  private readonly cooldownMs = 30 * 1000;
  private readonly otpSecret = process.env.OTP_SECRET ?? process.env.JWT_SECRET ?? 'parikshahub-dev-otp-secret';
  lastIssuedForTestOnly: string | null = null; // Never exposed in HTTP responses or logs

  constructor(public transport: EmailTransport = createDefaultEmailTransport()) {}

  private hashOtp(email: string, otp: string): string {
    return crypto.createHmac('sha256', this.otpSecret).update(`${email.toLowerCase()}:${otp}`).digest('hex');
  }

  checkRateLimit(key: string, maxPerWindow = 10, windowMs = 15 * 60 * 1000): boolean {
    const now = globalClock.timestampMs();
    const bucket = this.rateBuckets.get(key);
    if (!bucket || now > bucket.resetAtMs) {
      this.rateBuckets.set(key, { count: 1, resetAtMs: now + windowMs });
      return true;
    }
    if (bucket.count >= maxPerWindow) return false;
    bucket.count += 1;
    return true;
  }

  async requestOtp(rawEmail: string): Promise<{ sent: boolean; cooldownRemainingSec?: number }> {
    const email = rawEmail.trim().toLowerCase();
    const now = globalClock.timestampMs();
    const existing = this.records.get(email);
    if (existing && !existing.consumed && now - existing.issuedAtMs < this.cooldownMs) {
      return { sent: false, cooldownRemainingSec: Math.ceil((this.cooldownMs - (now - existing.issuedAtMs)) / 1000) };
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    this.lastIssuedForTestOnly = process.env.NODE_ENV === 'production' ? null : otp;

    this.records.set(email, {
      email,
      otpHash: this.hashOtp(email, otp),
      expiresAtMs: now + this.ttlMs,
      attempts: 0,
      consumed: false,
      issuedAtMs: now,
    });

    await this.transport.sendMail({
      to: email,
      subject: 'ParikshaHub One-Time Login Code',
      text: `Your ParikshaHub verification code is ${otp}. It expires in 5 minutes. Do not share this code.`,
    });

    return { sent: true };
  }

  verifyOtp(rawEmail: string, otp: string): { valid: boolean; reason?: string } {
    const email = rawEmail.trim().toLowerCase();
    const rec = this.records.get(email);
    if (!rec) return { valid: false, reason: 'Invalid or expired OTP' };
    if (rec.consumed) return { valid: false, reason: 'OTP already used' };
    if (globalClock.timestampMs() > rec.expiresAtMs) return { valid: false, reason: 'OTP expired' };
    if (rec.attempts >= this.maxAttempts) return { valid: false, reason: 'Maximum verification attempts exceeded' };

    rec.attempts += 1;
    const candidateHash = this.hashOtp(email, otp.trim());
    const a = Buffer.from(rec.otpHash, 'hex');
    const b = Buffer.from(candidateHash, 'hex');
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      return { valid: false, reason: 'Invalid or expired OTP' };
    }

    rec.consumed = true;
    return { valid: true };
  }

  reset(): void {
    this.records.clear();
    this.rateBuckets.clear();
    this.lastIssuedForTestOnly = null;
  }
}

export const globalOtpService = new OtpService();
