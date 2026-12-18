import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import type { Request, Response, NextFunction } from 'express';

export type UserRole =
  | 'CANDIDATE'
  | 'SUPER_ADMIN'
  | 'ADMIN'
  | 'EXAM_CONTROLLER'
  | 'CENTRE_OPERATOR'
  | 'EVALUATOR'
  | 'FINANCE_OFFICER'
  | 'SUBJECT_EXPERT'
  | 'SCANNING_OPERATOR'
  | 'HELPDESK_OPERATOR'
  | 'SUPPORT_MANAGER'
  | 'SUPPORT_AGENT'
  | 'RECRUITING_DEPARTMENT';

export const revokedTokens = new Set<string>();
const revokedBeforeByUser = new Map<string, number>();
const REVOCATION_FILE = path.resolve(process.cwd(), 'data', 'revoked-sessions.json');

function loadRevocations(): void {
  try {
    if (fs.existsSync(REVOCATION_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(REVOCATION_FILE, 'utf-8')) as {
        tokens?: string[];
        revokedBefore?: Record<string, number>;
      };
      for (const t of parsed.tokens ?? []) revokedTokens.add(t);
      for (const [uid, ts] of Object.entries(parsed.revokedBefore ?? {})) {
        revokedBeforeByUser.set(uid, ts);
      }
    }
  } catch {
    // Ignore corrupt cache on startup
  }
}

function persistRevocations(): void {
  if (process.env.NODE_ENV === 'test' || process.env.VITEST) return;
  try {
    fs.mkdirSync(path.dirname(REVOCATION_FILE), { recursive: true });
    fs.writeFileSync(
      REVOCATION_FILE,
      JSON.stringify({
        tokens: [...revokedTokens],
        revokedBefore: Object.fromEntries(revokedBeforeByUser.entries()),
      })
    );
  } catch {
    // Best-effort persistence
  }
}

loadRevocations();

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function revokeAccessToken(token: string): void {
  revokedTokens.add(hashToken(token));
  persistRevocations();
}

export function revokeAllUserSessions(userId: string): void {
  revokedBeforeByUser.set(userId, Math.floor(Date.now() / 1000) + 1);
  persistRevocations();
}

export function clearRevocationsForTest(): void {
  revokedTokens.clear();
  revokedBeforeByUser.clear();
}

export interface AuthClaims {
  sub: string;
  email: string;
  role: UserRole;
  departmentCode?: string;
}

const JWT_SECRET = process.env.JWT_SECRET ?? 'parikshahub-dev-jwt-secret-change-in-prod-32chars';
const JWT_REFRESH_SECRET = process.env.JWT_REFRESH_SECRET ?? 'parikshahub-dev-refresh-secret-change-in-prod';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function signAccessToken(claims: AuthClaims): string {
  return jwt.sign(claims, JWT_SECRET, { expiresIn: '2h' });
}

export function signRefreshToken(claims: AuthClaims): string {
  return jwt.sign(claims, JWT_REFRESH_SECRET, { expiresIn: '7d' });
}

export function verifyAccessToken(token: string): AuthClaims {
  return jwt.verify(token, JWT_SECRET) as AuthClaims;
}

export function verifyRefreshToken(token: string): AuthClaims {
  return jwt.verify(token, JWT_REFRESH_SECRET) as AuthClaims;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthClaims;
  correlationId?: string;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid authorization header' });
    return;
  }
  const token = header.slice(7);
  if (revokedTokens.has(hashToken(token))) {
    res.status(401).json({ error: 'Session has been revoked' });
    return;
  }
  try {
    const claims = verifyAccessToken(token) as AuthClaims & { iat?: number };
    const cutoff = revokedBeforeByUser.get(claims.sub);
    if (cutoff && (claims.iat ?? 0) < cutoff) {
      res.status(401).json({ error: 'All sessions revoked; please sign in again' });
      return;
    }
    req.user = claims;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }
    next();
  };
}

export function signDepartmentPayload(payload: string, secret?: string): string {
  const key = secret ?? process.env.DEPARTMENT_HMAC_SECRET ?? 'parikshahub-dept-hmac-secret-key';
  return crypto.createHmac('sha256', key).update(payload).digest('hex');
}

export function verifyDepartmentSignature(payload: string, signature: string, secret?: string): boolean {
  const expected = signDepartmentPayload(payload, secret);
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(signature, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
