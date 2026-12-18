import express from 'express';
import cors from 'cors';
import { verifyDepartmentSignature } from '@parikshahub/shared';

export class DepartmentEndpointSimulator {
  offlineDepartments = new Set<string>();
  receivedNotifications = new Map<string, { idempotencyKey: string; payload: unknown; signature: string; receivedAt: string }[]>();
  seenIdempotencyKeys = new Set<string>();

  reset(): void {
    this.offlineDepartments.clear();
    this.receivedNotifications.clear();
    this.seenIdempotencyKeys.clear();
  }

  setOffline(departmentCode: string, offline: boolean): void {
    if (offline) this.offlineDepartments.add(departmentCode);
    else this.offlineDepartments.delete(departmentCode);
  }

  receive(departmentCode: string, idempotencyKey: string, payload: unknown, signature: string): { status: number; body: unknown } {
    if (this.offlineDepartments.has(departmentCode)) {
      return { status: 503, body: { error: `Department ${departmentCode} endpoint is offline` } };
    }
    const serialized = JSON.stringify(payload);
    if (!verifyDepartmentSignature(serialized, signature)) {
      return { status: 401, body: { error: 'Invalid HMAC signature' } };
    }
    if (this.seenIdempotencyKeys.has(idempotencyKey)) {
      return { status: 200, body: { status: 'duplicate_ignored' } };
    }
    this.seenIdempotencyKeys.add(idempotencyKey);
    const list = this.receivedNotifications.get(departmentCode) ?? [];
    list.push({ idempotencyKey, payload, signature, receivedAt: new Date().toISOString() });
    this.receivedNotifications.set(departmentCode, list);
    return { status: 200, body: { status: 'accepted' } };
  }
}

export const departmentEndpointSim = new DepartmentEndpointSimulator();

export function createDepartmentEndpointSimApp(sim: DepartmentEndpointSimulator = departmentEndpointSim) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.get('/health', (_req, res) => res.json({ status: 'ok', simulator: 'department-endpoint' }));
  app.post('/faults/offline', (req, res) => {
    const { departmentCode, offline } = req.body as { departmentCode: string; offline: boolean };
    sim.setOffline(departmentCode, offline);
    res.json({ offlineDepartments: [...sim.offlineDepartments] });
  });
  app.post('/webhook/:departmentCode', (req, res) => {
    const dept = String(req.params.departmentCode);
    const sig = String(req.headers['x-pariksha-signature'] ?? '');
    const key = String(req.headers['x-idempotency-key'] ?? '');
    const out = sim.receive(dept, key, req.body, sig);
    res.status(out.status).json(out.body);
  });
  return app;
}
