import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import {
  AuthenticatedRequest,
  correlationMiddleware,
  errorHandler,
  globalClock,
  globalRbacAudit,
  requireAuth,
  requirePermission,
  validateBody,
} from '@parikshahub/shared';

export interface RecruitmentRecord {
  id: string;
  code: string;
  title: string;
  vacancies: number;
  departmentsCount: number;
  minAge: number;
  maxAge: number;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  openDate: string;
  closeDate: string;
  createdAt: string;
}

export class RecruitmentRepository {
  recruitments = new Map<string, RecruitmentRecord>();

  constructor() {
    this.seedDefaults();
  }

  seedDefaults(): void {
    const rec: RecruitmentRecord = {
      id: 'rec-2026-01',
      code: 'SSRB-2026-COMB',
      title: 'Saptagiri State Combined Graduate Recruitment 2026',
      vacancies: 3200,
      departmentsCount: 40,
      minAge: 21,
      maxAge: 35,
      status: 'PUBLISHED',
      openDate: '2026-11-01T00:00:00Z',
      closeDate: '2026-12-31T23:59:59Z',
      createdAt: new Date().toISOString(),
    };
    this.recruitments.set(rec.id, rec);
  }

  reset(): void {
    this.recruitments.clear();
    this.seedDefaults();
  }
}

export const recruitmentRepo = new RecruitmentRepository();

const CreateRecruitmentSchema = z.object({
  code: z.string().min(3),
  title: z.string().min(5),
  vacancies: z.number().int().positive(),
  departmentsCount: z.number().int().positive().default(40),
  minAge: z.number().int().min(18).default(21),
  maxAge: z.number().int().max(60).default(35),
  openDate: z.string(),
  closeDate: z.string(),
});

export function createRecruitmentApp(repo: RecruitmentRepository = recruitmentRepo) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'recruitment-service' });
  });

  // Public portal endpoint
  app.get('/recruitments/public', (_req, res) => {
    const published = [...repo.recruitments.values()].filter((r) => r.status === 'PUBLISHED');
    res.json({ recruitments: published });
  });

  app.get('/recruitments', requireAuth, requirePermission('recruitment:manage'), (_req, res) => {
    res.json({ recruitments: [...repo.recruitments.values()] });
  });

  app.post('/recruitments', requireAuth, requirePermission('recruitment:manage'), validateBody(CreateRecruitmentSchema), (req: AuthenticatedRequest, res) => {
    const body = req.body as z.infer<typeof CreateRecruitmentSchema>;
    const rec: RecruitmentRecord = {
      id: crypto.randomUUID(),
      ...body,
      status: 'DRAFT',
      createdAt: globalClock.now().toISOString(),
    };
    repo.recruitments.set(rec.id, rec);
    globalRbacAudit.logAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      action: 'RECRUITMENT_CREATED',
      resourceType: 'Recruitment',
      resourceId: rec.id,
      details: { code: rec.code, vacancies: rec.vacancies },
      correlationId: req.correlationId,
    });
    res.status(201).json(rec);
  });

  app.post('/recruitments/:id/publish', requireAuth, requirePermission('recruitment:manage'), (req: AuthenticatedRequest, res) => {
    const rec = repo.recruitments.get(String(req.params.id));
    if (!rec) {
      res.status(404).json({ error: 'Recruitment not found' });
      return;
    }
    rec.status = 'PUBLISHED';
    res.json(rec);
  });

  app.use(errorHandler);
  return app;
}
