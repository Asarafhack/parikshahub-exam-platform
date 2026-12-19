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
  signDepartmentPayload,
  validateBody,
  verifyDepartmentSignature,
} from '@parikshahub/shared';
import { QUEUES } from '@parikshahub/event-contracts';
import { configRepo } from '../../configuration/src/index.js';

export interface PaymentRecord {
  id: string;
  applicationId: string;
  candidateId: string;
  purpose: 'EXAM_FEE' | 'OBJECTION_FEE';
  amountPaise: number;
  status: 'INITIATED' | 'SUCCESS' | 'FAILED' | 'REFUNDED';
  idempotencyKey: string;
  gatewayRef: string;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentTransactionRecord {
  id: string;
  paymentId: string;
  type: 'CHARGE' | 'REFUND' | 'RECONCILIATION';
  amountPaise: number;
  status: string;
  gatewayRef: string;
  createdAt: string;
}

export interface RefundRecord {
  id: string;
  paymentId: string;
  objectionId: string;
  candidateId: string;
  amountPaise: number;
  status: 'COMPLETED' | 'PENDING' | 'FAILED';
  idempotencyKey: string;
  createdAt: string;
}

export class PaymentRepository {
  payments = new Map<string, PaymentRecord>();
  paymentsByAppPurpose = new Map<string, PaymentRecord>();
  paymentsByIdempotency = new Map<string, PaymentRecord>();
  paymentsByGatewayRef = new Map<string, PaymentRecord>();
  webhookEventsProcessed = new Set<string>();
  transactions: PaymentTransactionRecord[] = [];
  refunds = new Map<string, RefundRecord>();
  refundsByObjection = new Map<string, RefundRecord>();

  reset(): void {
    this.payments.clear();
    this.paymentsByAppPurpose.clear();
    this.paymentsByIdempotency.clear();
    this.paymentsByGatewayRef.clear();
    this.webhookEventsProcessed.clear();
    this.transactions = [];
    this.refunds.clear();
    this.refundsByObjection.clear();
  }
}

export const paymentRepo = new PaymentRepository();

const InitiatePaymentSchema = z.object({
  applicationId: z.string().min(1),
  purpose: z.enum(['EXAM_FEE', 'OBJECTION_FEE']).default('EXAM_FEE'),
  idempotencyKey: z.string().min(4),
});

const CallbackSchema = z.object({
  eventKey: z.string().min(1),
  gatewayRef: z.string().min(1),
  status: z.enum(['SUCCESS', 'FAILED']),
  amountPaise: z.number().int().positive().optional(),
});

const ReconcileSchema = z.object({
  gatewayRef: z.string().min(1),
  queriedStatus: z.enum(['SUCCESS', 'FAILED', 'PENDING']),
});

const RefundSchema = z.object({
  paymentId: z.string().min(1),
  objectionId: z.string().min(1),
  candidateId: z.string().min(1),
  amountPaise: z.number().int().positive().default(10000),
});

export function createPaymentApp(
  repo: PaymentRepository = paymentRepo,
  outbox: OutboxStore = globalOutbox,
  broker: DurableBroker = globalBroker
) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'payment-service' });
  });

  // Idempotent payment initiation (Invariant 1)
  app.post('/payments/initiate', requireAuth, validateBody(InitiatePaymentSchema), async (req: AuthenticatedRequest, res) => {
    const body = req.body as z.infer<typeof InitiatePaymentSchema>;
    const candidateId = req.user!.sub;

    const existingByKey = repo.paymentsByIdempotency.get(body.idempotencyKey);
    if (existingByKey) {
      res.status(200).json({ payment: existingByKey, deduplicated: true });
      return;
    }

    const appPurposeKey = `${body.applicationId}:${body.purpose}`;
    const existingByPurpose = repo.paymentsByAppPurpose.get(appPurposeKey);
    if (existingByPurpose && existingByPurpose.status === 'SUCCESS') {
      res.status(409).json({ error: 'Fee already paid for this application/purpose', payment: existingByPurpose });
      return;
    }
    if (existingByPurpose) {
      res.status(200).json({ payment: existingByPurpose, deduplicated: true });
      return;
    }

    const configuredExamFee = Number(configRepo.configs.get('financial.exam_fee_paise')?.value ?? 50000);
    const configuredObjFee = Number(configRepo.configs.get('financial.objection_fee_paise')?.value ?? 10000);
    const amountPaise = body.purpose === 'EXAM_FEE' ? configuredExamFee : configuredObjFee;
    const now = globalClock.now().toISOString();
    const payment: PaymentRecord = {
      id: crypto.randomUUID(),
      applicationId: body.applicationId,
      candidateId,
      purpose: body.purpose,
      amountPaise,
      status: 'INITIATED',
      idempotencyKey: body.idempotencyKey,
      gatewayRef: `GW-${crypto.randomBytes(6).toString('hex').toUpperCase()}`,
      createdAt: now,
      updatedAt: now,
    };

    repo.payments.set(payment.id, payment);
    repo.paymentsByAppPurpose.set(appPurposeKey, payment);
    repo.paymentsByIdempotency.set(payment.idempotencyKey, payment);
    repo.paymentsByGatewayRef.set(payment.gatewayRef, payment);

    // Optional Razorpay Test Order when RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET are configured
    const rzpKey = process.env.RAZORPAY_KEY_ID;
    const rzpSecret = process.env.RAZORPAY_KEY_SECRET;
    if (rzpKey && rzpSecret && !process.env.VITEST) {
      try {
        const auth = Buffer.from(`${rzpKey}:${rzpSecret}`).toString('base64');
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ amount: amountPaise, currency: 'INR', receipt: payment.gatewayRef }),
        });
        if (rzpRes.ok) {
          const order = (await rzpRes.json()) as { id: string };
          res.status(201).json({ payment, deduplicated: false, razorpayOrderId: order.id, razorpayKeyId: rzpKey });
          return;
        }
      } catch {
        // Fallback to simulator flow if Razorpay unreachable
      }
    }

    res.status(201).json({ payment, deduplicated: false });
  });

  // Idempotent gateway webhook callback (handles duplicate & late callbacks - Scenario 1)
  app.post('/payments/callback', validateBody(CallbackSchema), async (req: AuthenticatedRequest, res) => {
    const body = req.body as z.infer<typeof CallbackSchema>;
    const sig = req.headers['x-gateway-signature'] as string | undefined;
    if (sig !== undefined) {
      const expectedPayload = JSON.stringify({
        eventKey: body.eventKey,
        gatewayRef: body.gatewayRef,
        status: body.status,
      });
      if (!verifyDepartmentSignature(expectedPayload, sig)) {
        res.status(401).json({ error: 'Invalid payment gateway signature' });
        return;
      }
    }

    if (repo.webhookEventsProcessed.has(body.eventKey)) {
      const existing = repo.paymentsByGatewayRef.get(body.gatewayRef);
      res.status(200).json({ status: 'duplicate_ignored', payment: existing ?? null });
      return;
    }

    const payment = repo.paymentsByGatewayRef.get(body.gatewayRef);
    if (!payment) {
      res.status(404).json({ error: 'Unknown gatewayRef' });
      return;
    }

    repo.webhookEventsProcessed.add(body.eventKey);
    const now = globalClock.now().toISOString();

    // Never downgrade or re-charge an already SUCCESS payment
    if (payment.status === 'SUCCESS' || payment.status === 'REFUNDED') {
      res.status(200).json({ status: 'already_settled', payment });
      return;
    }

    payment.status = body.status;
    payment.updatedAt = now;
    repo.transactions.push({
      id: crypto.randomUUID(),
      paymentId: payment.id,
      type: 'CHARGE',
      amountPaise: payment.amountPaise,
      status: body.status,
      gatewayRef: body.gatewayRef,
      createdAt: now,
    });

    if (body.status === 'SUCCESS') {
      outbox.record(
        'Payment',
        payment.id,
        QUEUES.PAYMENT_EVENTS,
        'PaymentConfirmed',
        {
          paymentId: payment.id,
          applicationId: payment.applicationId,
          candidateId: payment.candidateId,
          purpose: payment.purpose,
          amountPaise: payment.amountPaise,
          gatewayRef: payment.gatewayRef,
        },
        { eventVersion: 1, correlationId: req.correlationId }
      );
      await outbox.flush(broker);
    }

    res.json({ status: 'processed', payment });
  });

  // Reconciliation when callback and status query disagree
  app.post('/payments/reconcile', validateBody(ReconcileSchema), async (req: AuthenticatedRequest, res) => {
    const { gatewayRef, queriedStatus } = req.body as z.infer<typeof ReconcileSchema>;
    const payment = repo.paymentsByGatewayRef.get(gatewayRef);
    if (!payment) {
      res.status(404).json({ error: 'Payment not found' });
      return;
    }
    if (payment.status === 'SUCCESS' || payment.status === 'REFUNDED') {
      res.json({ reconciled: false, reason: 'Already settled', payment });
      return;
    }
    if (queriedStatus === 'SUCCESS') {
      const now = globalClock.now().toISOString();
      payment.status = 'SUCCESS';
      payment.updatedAt = now;
      repo.transactions.push({
        id: crypto.randomUUID(),
        paymentId: payment.id,
        type: 'RECONCILIATION',
        amountPaise: payment.amountPaise,
        status: 'SUCCESS',
        gatewayRef,
        createdAt: now,
      });
      outbox.record(
        'Payment',
        payment.id,
        QUEUES.PAYMENT_EVENTS,
        'PaymentConfirmed',
        {
          paymentId: payment.id,
          applicationId: payment.applicationId,
          candidateId: payment.candidateId,
          purpose: payment.purpose,
          amountPaise: payment.amountPaise,
          gatewayRef,
        },
        { eventVersion: 1, correlationId: req.correlationId }
      );
      await outbox.flush(broker);
      res.json({ reconciled: true, payment });
      return;
    }
    res.json({ reconciled: false, reason: `Status query returned ${queriedStatus}`, payment });
  });

  // Idempotent refund for upheld objections (Invariant 1, Scenario 9)
  app.post('/payments/refund', validateBody(RefundSchema), async (req: AuthenticatedRequest, res) => {
    const body = req.body as z.infer<typeof RefundSchema>;
    const existing = repo.refundsByObjection.get(body.objectionId);
    if (existing) {
      res.status(200).json({ refund: existing, deduplicated: true });
      return;
    }

    const payment = repo.payments.get(body.paymentId);
    if (!payment || payment.status !== 'SUCCESS') {
      res.status(400).json({ error: 'Eligible settled payment not found for refund' });
      return;
    }

    const now = globalClock.now().toISOString();
    const refund: RefundRecord = {
      id: crypto.randomUUID(),
      paymentId: body.paymentId,
      objectionId: body.objectionId,
      candidateId: body.candidateId,
      amountPaise: body.amountPaise,
      status: 'COMPLETED',
      idempotencyKey: `refund:${body.objectionId}`,
      createdAt: now,
    };
    repo.refunds.set(refund.id, refund);
    repo.refundsByObjection.set(body.objectionId, refund);
    repo.transactions.push({
      id: crypto.randomUUID(),
      paymentId: payment.id,
      type: 'REFUND',
      amountPaise: body.amountPaise,
      status: 'COMPLETED',
      gatewayRef: payment.gatewayRef,
      createdAt: now,
    });

    outbox.record(
      'Refund',
      refund.id,
      QUEUES.PAYMENT_EVENTS,
      'RefundCompleted',
      refund,
      { eventVersion: 1, correlationId: req.correlationId }
    );
    await outbox.flush(broker);
    res.status(201).json({ refund, deduplicated: false });
  });

  app.get('/payments/:id', requireAuth, (req: AuthenticatedRequest, res) => {
    const payment = repo.payments.get(String(req.params.id));
    if (!payment) {
      res.status(404).json({ error: 'Payment not found' });
      return;
    }
    if (req.user!.role === 'CANDIDATE' && payment.candidateId !== req.user!.sub) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const txns = repo.transactions.filter((t) => t.paymentId === payment.id);
    res.json({ payment, transactions: txns });
  });

  app.get('/payments', requireAuth, requireRole('ADMIN', 'FINANCE_OFFICER'), (_req, res) => {
    res.json({
      payments: [...repo.payments.values()],
      refunds: [...repo.refunds.values()],
      transactions: repo.transactions,
    });
  });

  app.use(errorHandler);
  return app;
}
