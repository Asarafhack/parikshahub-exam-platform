import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import {
  AuthenticatedRequest,
  DurableBroker,
  OutboxStore,
  UserRole,
  correlationMiddleware,
  errorHandler,
  globalBroker,
  globalClock,
  globalObjectStore,
  globalOutbox,
  hashPassword,
  requireAuth,
  requireRole,
  revokeAccessToken,
  revokeAllUserSessions,
  signAccessToken,
  signRefreshToken,
  validateBody,
  verifyPassword,
  verifyRefreshToken,
} from '@parikshahub/shared';
import { QUEUES } from '@parikshahub/event-contracts';
import { globalOtpService } from './otp.js';

export interface CandidateRecord {
  id: string;
  email: string;
  phone: string;
  passwordHash: string;
  role: UserRole;
  fullName: string;
  dob: string;
  category: string;
  photoKey: string | null;
  photoVersion: number;
  departmentCode?: string;
}

export interface ApplicationRecord {
  id: string;
  candidateId: string;
  status: 'DRAFT' | 'PENDING_PAYMENT' | 'SUBMITTED' | 'ALLOCATED' | 'CANCELLED';
  feeWaiverEligible: boolean;
  pref1DistrictId: string;
  pref2DistrictId: string;
  pref3DistrictId: string;
  requiresGroundFloor: boolean;
  requiresScribe: boolean;
  submittedAt: string | null;
  createdAt: string;
}

export interface ApplicationStatusHistoryRecord {
  id: string;
  applicationId: string;
  fromStatus: string | null;
  toStatus: string;
  reason: string;
  correlationId: string;
  createdAt: string;
}

export class ApplicationRepository {
  candidates = new Map<string, CandidateRecord>();
  candidatesByEmail = new Map<string, CandidateRecord>();
  applications = new Map<string, ApplicationRecord>();
  history: ApplicationStatusHistoryRecord[] = [];

  reset(): void {
    this.candidates.clear();
    this.candidatesByEmail.clear();
    this.applications.clear();
    this.history = [];
  }
}

export const applicationRepo = new ApplicationRepository();

const RegisterSchema = z.object({
  email: z.string().email(),
  phone: z.string().min(10).max(15),
  password: z.string().min(6).optional(),
  fullName: z.string().min(2),
  dob: z.string(),
  category: z.enum(['GENERAL', 'OBC', 'SC', 'ST', 'EWS']).default('GENERAL'),
  role: z
    .enum([
      'CANDIDATE',
      'SUPER_ADMIN',
      'ADMIN',
      'EXAM_CONTROLLER',
      'CENTRE_OPERATOR',
      'EVALUATOR',
      'FINANCE_OFFICER',
      'SUBJECT_EXPERT',
      'SCANNING_OPERATOR',
      'HELPDESK_OPERATOR',
      'SUPPORT_MANAGER',
      'SUPPORT_AGENT',
      'RECRUITING_DEPARTMENT',
    ])
    .default('CANDIDATE'),
  departmentCode: z.string().optional(),
});

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string(),
});

const SubmitApplicationSchema = z.object({
  pref1DistrictId: z.string().min(1),
  pref2DistrictId: z.string().min(1),
  pref3DistrictId: z.string().min(1),
  requiresGroundFloor: z.boolean().default(false),
  requiresScribe: z.boolean().default(false),
  feeWaiverEligible: z.boolean().default(false),
});

const UpdatePhotoSchema = z.object({
  photoBase64: z.string().min(4),
});

export function createApplicationApp(
  repo: ApplicationRepository = applicationRepo,
  outbox: OutboxStore = globalOutbox,
  broker: DurableBroker = globalBroker
) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'application-service' });
  });

  app.post('/auth/register', validateBody(RegisterSchema), (req: AuthenticatedRequest, res) => {
    const body = req.body as z.infer<typeof RegisterSchema>;
    if (repo.candidatesByEmail.has(body.email)) {
      res.status(409).json({ error: 'Email already registered' });
      return;
    }
    const id = crypto.randomUUID();
    const record: CandidateRecord = {
      id,
      email: body.email,
      phone: body.phone,
      passwordHash: hashPassword(body.password ?? crypto.randomBytes(24).toString('hex')),
      role: body.role,
      fullName: body.fullName,
      dob: body.dob,
      category: body.category,
      photoKey: null,
      photoVersion: 1,
      departmentCode: body.departmentCode,
    };
    repo.candidates.set(id, record);
    repo.candidatesByEmail.set(record.email, record);

    const claims = { sub: id, email: record.email, role: record.role, departmentCode: record.departmentCode };
    res.status(201).json({
      user: { id, email: record.email, role: record.role, fullName: record.fullName },
      accessToken: signAccessToken(claims),
      refreshToken: signRefreshToken(claims),
    });
  });

  app.post('/auth/login', validateBody(LoginSchema), (req, res) => {
    const { email, password } = req.body as z.infer<typeof LoginSchema>;
    const user = repo.candidatesByEmail.get(email);
    if (!user || !verifyPassword(password, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid credentials' });
      return;
    }
    const claims = { sub: user.id, email: user.email, role: user.role, departmentCode: user.departmentCode };
    res.json({
      user: { id: user.id, email: user.email, role: user.role, fullName: user.fullName },
      accessToken: signAccessToken(claims),
      refreshToken: signRefreshToken(claims),
    });
  });

  app.post('/auth/refresh', (req, res) => {
    const { refreshToken } = req.body as { refreshToken?: string };
    if (!refreshToken) {
      res.status(400).json({ error: 'refreshToken required' });
      return;
    }
    try {
      const claims = verifyRefreshToken(refreshToken);
      res.json({
        accessToken: signAccessToken({
          sub: claims.sub,
          email: claims.email,
          role: claims.role,
          departmentCode: claims.departmentCode,
        }),
      });
    } catch {
      res.status(401).json({ error: 'Invalid refresh token' });
    }
  });

  // Passwordless Email OTP (generic response prevents account enumeration; OTP never returned)
  app.post('/auth/otp/request', async (req, res) => {
    const parsed = z.object({ email: z.string().email() }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email is required' });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const clientIp = req.ip ?? 'unknown';
    if (!globalOtpService.checkRateLimit(`ip:${clientIp}`, 20) || !globalOtpService.checkRateLimit(`email:${email}`, 5)) {
      res.status(429).json({ error: 'Too many OTP requests; please try again later' });
      return;
    }
    const user = repo.candidatesByEmail.get(email);
    if (user) {
      try {
        await globalOtpService.requestOtp(email);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'SMTP delivery failed';
        console.error(`[OTP] Email delivery failed for ${email}: ${msg}`);
        res.status(503).json({ error: 'Email delivery failed. Verify SMTP credentials and Brevo Authorised IPs.' });
        return;
      }
    }
    res.json({ message: 'If an eligible account exists for this email, a verification code has been sent.' });
  });

  app.post('/auth/otp/verify', (req, res) => {
    const parsed = z.object({ email: z.string().email(), otp: z.string().min(6).max(6) }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Valid email and 6-digit OTP required' });
      return;
    }
    const email = parsed.data.email.trim().toLowerCase();
    const check = globalOtpService.verifyOtp(email, parsed.data.otp);
    if (!check.valid) {
      res.status(401).json({ error: check.reason ?? 'Invalid OTP' });
      return;
    }
    const user = repo.candidatesByEmail.get(email);
    if (!user) {
      res.status(401).json({ error: 'Invalid OTP' });
      return;
    }
    const claims = { sub: user.id, email: user.email, role: user.role, departmentCode: user.departmentCode };
    res.json({
      user: { id: user.id, email: user.email, role: user.role, fullName: user.fullName },
      accessToken: signAccessToken(claims),
      refreshToken: signRefreshToken(claims),
    });
  });

  app.post('/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    const token = req.headers.authorization?.slice(7);
    if (token) revokeAccessToken(token);
    res.json({ loggedOut: true });
  });

  app.post('/auth/logout-all', requireAuth, (req: AuthenticatedRequest, res) => {
    revokeAllUserSessions(req.user!.sub);
    res.json({ loggedOutAllSessions: true });
  });

  app.put('/candidates/:id/profile', requireAuth, (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.id);
    if (req.user!.role === 'CANDIDATE' && req.user!.sub !== targetId) {
      res.status(403).json({ error: 'Forbidden: cannot edit another candidate profile' });
      return;
    }
    const candidate = repo.candidates.get(targetId);
    if (!candidate) {
      res.status(404).json({ error: 'Candidate not found' });
      return;
    }
    const parsed = z.object({
      fullName: z.string().min(2).optional(),
      phone: z.string().min(10).max(15).optional(),
    }).safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid profile update payload' });
      return;
    }
    if (parsed.data.fullName) candidate.fullName = parsed.data.fullName;
    if (parsed.data.phone) candidate.phone = parsed.data.phone;
    const { passwordHash: _omit, ...safe } = candidate;
    res.json(safe);
  });

  // Invariant 10: Object-level authorization ensures candidates only see their own profile
  app.get('/candidates/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.id);
    if (req.user!.role === 'CANDIDATE' && req.user!.sub !== targetId) {
      res.status(403).json({ error: 'Forbidden: cannot access another candidate profile' });
      return;
    }
    const candidate = repo.candidates.get(targetId);
    if (!candidate) {
      res.status(404).json({ error: 'Candidate not found' });
      return;
    }
    const { passwordHash: _omit, ...safe } = candidate;
    res.json(safe);
  });

  app.post('/applications', requireAuth, validateBody(SubmitApplicationSchema), async (req: AuthenticatedRequest, res) => {
    const body = req.body as z.infer<typeof SubmitApplicationSchema>;
    const candidateId = req.user!.sub;
    const nowIso = globalClock.now().toISOString();

    const existing = [...repo.applications.values()].find(
      (a) => a.candidateId === candidateId && a.status !== 'CANCELLED'
    );
    if (existing) {
      res.status(409).json({ error: 'Active application already exists for candidate', application: existing });
      return;
    }

    const appId = crypto.randomUUID();
    const status = body.feeWaiverEligible ? 'SUBMITTED' : 'PENDING_PAYMENT';
    const record: ApplicationRecord = {
      id: appId,
      candidateId,
      status,
      feeWaiverEligible: body.feeWaiverEligible,
      pref1DistrictId: body.pref1DistrictId,
      pref2DistrictId: body.pref2DistrictId,
      pref3DistrictId: body.pref3DistrictId,
      requiresGroundFloor: body.requiresGroundFloor,
      requiresScribe: body.requiresScribe,
      submittedAt: body.feeWaiverEligible ? nowIso : null,
      createdAt: nowIso,
    };
    repo.applications.set(appId, record);
    repo.history.push({
      id: crypto.randomUUID(),
      applicationId: appId,
      fromStatus: null,
      toStatus: status,
      reason: body.feeWaiverEligible ? 'Fee waiver applied' : 'Awaiting fee payment',
      correlationId: req.correlationId!,
      createdAt: nowIso,
    });

    if (status === 'SUBMITTED') {
      outbox.record(
        'Application',
        appId,
        QUEUES.APPLICATION_EVENTS,
        'ApplicationSubmitted',
        {
          applicationId: appId,
          candidateId,
          submittedAt: nowIso,
          districtPreferences: [body.pref1DistrictId, body.pref2DistrictId, body.pref3DistrictId],
          requiresGroundFloor: body.requiresGroundFloor,
          requiresScribe: body.requiresScribe,
        },
        { eventVersion: 2, correlationId: req.correlationId }
      );
      await outbox.flush(broker);
    }

    res.status(201).json(record);
  });

  app.get('/applications/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const record = repo.applications.get(String(req.params.id));
    if (!record) {
      res.status(404).json({ error: 'Application not found' });
      return;
    }
    if (req.user!.role === 'CANDIDATE' && record.candidateId !== req.user!.sub) {
      res.status(403).json({ error: 'Forbidden: cannot view another candidate application' });
      return;
    }
    const history = repo.history.filter((h) => h.applicationId === record.id);
    res.json({ application: record, history });
  });

  app.get('/applications', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER', 'HELPDESK_OPERATOR'), (_req, res) => {
    res.json({ applications: [...repo.applications.values()] });
  });

  // Scenario 5: Candidate updates photo -> priority admit card regeneration
  app.put('/candidates/:id/photo', requireAuth, validateBody(UpdatePhotoSchema), async (req: AuthenticatedRequest, res) => {
    const targetId = String(req.params.id);
    if (req.user!.role === 'CANDIDATE' && req.user!.sub !== targetId) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const candidate = repo.candidates.get(targetId);
    if (!candidate) {
      res.status(404).json({ error: 'Candidate not found' });
      return;
    }
    const { photoBase64 } = req.body as z.infer<typeof UpdatePhotoSchema>;
    const buf = Buffer.from(photoBase64, 'base64');
    const photoVersion = candidate.photoVersion + 1;
    const key = `photos/${targetId}/v${photoVersion}.jpg`;
    await globalObjectStore.putObject(key, buf, 'image/jpeg');
    candidate.photoKey = key;
    candidate.photoVersion = photoVersion;

    const appRecord = [...repo.applications.values()].find((a) => a.candidateId === targetId && a.status !== 'CANCELLED');
    if (appRecord) {
      outbox.record(
        'Candidate',
        targetId,
        QUEUES.APPLICATION_EVENTS,
        'CandidatePhotoUpdated',
        {
          candidateId: targetId,
          applicationId: appRecord.id,
          photoVersion,
          photoKey: key,
        },
        { eventVersion: 1, correlationId: req.correlationId, priority: 10 }
      );
      await outbox.flush(broker);
    }

    res.json({ candidateId: targetId, photoVersion, photoKey: key });
  });

  app.use(errorHandler);
  return app;
}
