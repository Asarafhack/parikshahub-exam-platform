import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import {
  AuthenticatedRequest,
  DurableBroker,
  OutboxStore,
  correlationMiddleware,
  errorHandler,
  globalBroker,
  globalClock,
  globalOutbox,
  requireAuth,
  requireRole,
  validateBody,
} from '@parikshahub/shared';
import { QUEUES } from '@parikshahub/event-contracts';

export interface ObjectionRecord {
  id: string;
  candidateId: string;
  shiftNumber: number;
  questionNo: number;
  claimedOption: string;
  rationale: string;
  paymentId: string;
  status: 'SUBMITTED' | 'UPHELD' | 'REJECTED';
  expertNotes: string | null;
  refundTriggered: boolean;
  createdAt: string;
  updatedAt: string;
}

export class ObjectionRepository {
  objections = new Map<string, ObjectionRecord>();

  reset(): void {
    this.objections.clear();
  }
}

export const objectionRepo = new ObjectionRepository();

const FileObjectionSchema = z.object({
  shiftNumber: z.number().int().min(1).max(3),
  questionNo: z.number().int().positive(),
  claimedOption: z.string().min(1),
  rationale: z.string().min(3),
  paymentId: z.string().min(1),
});

const ReviewObjectionSchema = z.object({
  decision: z.enum(['UPHELD', 'REJECTED']),
  expertNotes: z.string().optional(),
});

export function createObjectionApp(
  repo: ObjectionRepository = objectionRepo,
  outbox: OutboxStore = globalOutbox,
  broker: DurableBroker = globalBroker
) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'objection-service' });
  });

  app.post('/objections', requireAuth, validateBody(FileObjectionSchema), (req: AuthenticatedRequest, res) => {
    const body = req.body as z.infer<typeof FileObjectionSchema>;
    const now = globalClock.now().toISOString();
    const record: ObjectionRecord = {
      id: crypto.randomUUID(),
      candidateId: req.user!.sub,
      shiftNumber: body.shiftNumber,
      questionNo: body.questionNo,
      claimedOption: body.claimedOption,
      rationale: body.rationale,
      paymentId: body.paymentId,
      status: 'SUBMITTED',
      expertNotes: null,
      refundTriggered: false,
      createdAt: now,
      updatedAt: now,
    };
    repo.objections.set(record.id, record);
    res.status(201).json(record);
  });

  app.post('/objections/:id/review', requireAuth, requireRole('ADMIN', 'SUBJECT_EXPERT'), validateBody(ReviewObjectionSchema), async (req: AuthenticatedRequest, res) => {
    const obj = repo.objections.get(String(req.params.id));
    if (!obj) {
      res.status(404).json({ error: 'Objection not found' });
      return;
    }
    const { decision, expertNotes } = req.body as z.infer<typeof ReviewObjectionSchema>;
    obj.status = decision;
    obj.expertNotes = expertNotes ?? null;
    obj.updatedAt = globalClock.now().toISOString();

    if (decision === 'UPHELD' && !obj.refundTriggered) {
      obj.refundTriggered = true;
      outbox.record(
        'Objection',
        obj.id,
        QUEUES.OBJECTION_EVENTS,
        'ObjectionUpheld',
        {
          refundId: crypto.randomUUID(),
          paymentId: obj.paymentId,
          objectionId: obj.id,
          candidateId: obj.candidateId,
          amountPaise: 10000,
        },
        { eventVersion: 1, correlationId: req.correlationId }
      );
      await outbox.flush(broker);
    }

    res.json(obj);
  });

  app.get('/objections', requireAuth, (req: AuthenticatedRequest, res) => {
    const all = [...repo.objections.values()];
    if (req.user!.role === 'CANDIDATE') {
      res.json({ objections: all.filter((o) => o.candidateId === req.user!.sub) });
      return;
    }
    res.json({ objections: all });
  });

  app.use(errorHandler);
  return app;
}
