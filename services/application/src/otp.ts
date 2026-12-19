import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { globalClock } from '@parikshahub/shared';

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
}

function buildOtpEmailHtml(otp: string): string {
  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
      <tr>
        <td style="background:#0f2a5c;padding:20px 24px;color:#ffffff;">
          <div style="font-size:18px;font-weight:700;letter-spacing:0.2px;">ParikshaHub</div>
          <div style="font-size:12px;color:#cbd5e1;margin-top:2px;">Saptagiri State Recruitment Board</div>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <h2 style="margin:0 0 8px;font-size:18px;color:#0f172a;">One-Time Verification Code</h2>
          <p style="margin:0 0 18px;font-size:14px;line-height:1.5;color:#475569;">
            Use the 6-digit verification code below to verify your email and sign in to ParikshaHub.
          </p>
          <div style="background:#f8fafc;border:1px solid #cbd5e1;border-radius:10px;padding:16px;text-align:center;margin:0 0 18px;">
            <span style="font-family:'Courier New',monospace;font-size:30px;font-weight:700;letter-spacing:8px;color:#1d4ed8;">${otp}</span>
          </div>
          <p style="margin:0 0 10px;font-size:13px;color:#475569;">
            This code expires in <strong>5 minutes</strong>.
          </p>
          <p style="margin:0;font-size:12px;color:#991b1b;background:#fef2f2;border:1px solid #fecaca;border-radius:6px;padding:10px 12px;">
            Security notice: Never share this code with anyone. Board officials will never ask for your OTP.
          </p>
        </td>
      </tr>
      <tr>
        <td style="background:#f8fafc;padding:14px 24px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
          Saptagiri State Recruitment Board &middot; Automated Security Notification
        </td>
      </tr>
    </table>
  </body>
</html>`;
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
      ...(msg.html ? { html: msg.html } : {}),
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
        ...(msg.html ? { htmlContent: msg.html } : {}),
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
      html: buildOtpEmailHtml(otp),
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
