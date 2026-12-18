import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import {
  correlationMiddleware,
  errorHandler,
  globalClock,
  requireAuth,
  requireRole,
} from '@parikshahub/shared';

export interface NotificationRecord {
  id: string;
  candidateId: string;
  eventType: string;
  channel: 'SMS' | 'WHATSAPP';
  idempotencyKey: string;
  status: 'QUEUED' | 'SENT' | 'DELIVERED' | 'DROPPED_SILENTLY' | 'FAILED';
  attempts: number;
  message: string;
  createdAt: string;
  updatedAt: string;
}

export class NotificationRepository {
  notifications: NotificationRecord[] = [];
  byIdempotencyKey = new Map<string, NotificationRecord>();

  reset(): void {
    this.notifications = [];
    this.byIdempotencyKey.clear();
  }
}

export const notificationRepo = new NotificationRepository();

export function recordNotificationAttempt(
  input: {
    candidateId: string;
    eventType: string;
    channel: 'SMS' | 'WHATSAPP';
    status: NotificationRecord['status'];
    message: string;
  },
  repo: NotificationRepository = notificationRepo
): { record: NotificationRecord; deduplicated: boolean } {
  const idempotencyKey = `${input.candidateId}:${input.eventType}:${input.channel}`;
  const existing = repo.byIdempotencyKey.get(idempotencyKey);
  if (existing) {
    // Invariant 9: Never send duplicate notification on the same channel
    return { record: existing, deduplicated: true };
  }

  const now = globalClock.now().toISOString();
  const record: NotificationRecord = {
    id: crypto.randomUUID(),
    candidateId: input.candidateId,
    eventType: input.eventType,
    channel: input.channel,
    idempotencyKey,
    status: input.status,
    attempts: 1,
    message: input.message,
    createdAt: now,
    updatedAt: now,
  };
  repo.notifications.push(record);
  repo.byIdempotencyKey.set(idempotencyKey, record);
  return { record, deduplicated: false };
}

export function createNotificationApp(repo: NotificationRepository = notificationRepo) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'notification-service' });
  });

  app.get('/notifications/stats', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER', 'HELPDESK_OPERATOR'), (_req, res) => {
    const byChannel = { SMS: 0, WHATSAPP: 0 };
    const byStatus: Record<string, number> = {};
    for (const n of repo.notifications) {
      byChannel[n.channel] += 1;
      byStatus[n.status] = (byStatus[n.status] ?? 0) + 1;
    }
    res.json({ total: repo.notifications.length, byChannel, byStatus });
  });

  app.get('/notifications/candidate/:candidateId', requireAuth, (req, res) => {
    const cid = String(req.params.candidateId);
    res.json({ notifications: repo.notifications.filter((n) => n.candidateId === cid) });
  });

  app.use(errorHandler);
  return app;
}
