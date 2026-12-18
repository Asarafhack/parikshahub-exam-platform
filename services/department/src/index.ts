import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import {
  correlationMiddleware,
  errorHandler,
  globalClock,
  requireAuth,
  requireRole,
  signDepartmentPayload,
} from '@parikshahub/shared';

export interface DepartmentDeliveryRecord {
  id: string;
  departmentCode: string;
  revisionNumber: number;
  idempotencyKey: string;
  signature: string;
  payload: unknown;
  status: 'PENDING' | 'DELIVERED' | 'FAILED';
  attempts: number;
  lastAttemptAt: string | null;
  createdAt: string;
}

export class DepartmentRepository {
  deliveries = new Map<string, DepartmentDeliveryRecord>(); // key: idempotencyKey

  reset(): void {
    this.deliveries.clear();
  }
}

export const departmentRepo = new DepartmentRepository();

export function createDepartmentDelivery(
  departmentCode: string,
  revisionNumber: number,
  payload: unknown,
  repo: DepartmentRepository = departmentRepo
): DepartmentDeliveryRecord {
  const idempotencyKey = `${departmentCode}:rev:${revisionNumber}`;
  const existing = repo.deliveries.get(idempotencyKey);
  if (existing) return existing;

  const serialized = JSON.stringify(payload);
  const signature = signDepartmentPayload(serialized);
  const rec: DepartmentDeliveryRecord = {
    id: crypto.randomUUID(),
    departmentCode,
    revisionNumber,
    idempotencyKey,
    signature,
    payload,
    status: 'PENDING',
    attempts: 0,
    lastAttemptAt: null,
    createdAt: globalClock.now().toISOString(),
  };
  repo.deliveries.set(idempotencyKey, rec);
  return rec;
}

export function createDepartmentApp(repo: DepartmentRepository = departmentRepo) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'department-service' });
  });

  app.get('/departments/deliveries', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER', 'RECRUITING_DEPARTMENT'), (_req, res) => {
    res.json({ deliveries: [...repo.deliveries.values()] });
  });

  app.use(errorHandler);
  return app;
}
