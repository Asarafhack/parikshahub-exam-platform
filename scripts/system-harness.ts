import crypto from 'node:crypto';
import { globalBroker, globalClock, globalInbox, globalOutbox } from '@parikshahub/shared';
import { QUEUES } from '@parikshahub/event-contracts';
import { applicationRepo } from '../services/application/src/index.js';
import { paymentRepo } from '../services/payment/src/index.js';
import { allocationRepo } from '../services/allocation/src/index.js';
import { admitCardRepo } from '../services/admit-card/src/index.js';
import { scanningRepo } from '../services/scanning/src/index.js';
import { scoringRepo } from '../services/scoring/src/index.js';
import { objectionRepo } from '../services/objections/src/index.js';
import { resultRepo } from '../services/results/src/index.js';
import { notificationRepo } from '../services/notifications/src/index.js';
import { departmentRepo } from '../services/department/src/index.js';
import { configRepo } from '../services/configuration/src/index.js';
import { recruitmentRepo } from '../services/recruitment/src/index.js';
import { supportRepo } from '../services/support/src/index.js';
import { aiRepo } from '../services/ai-assistant/src/index.js';
import { globalRbacAudit } from '@parikshahub/shared';
import { paymentGatewaySim } from '../simulators/payment-gateway/src/index.js';
import { smsVendorSim } from '../simulators/sms-vendor/src/index.js';
import { whatsappVendorSim } from '../simulators/whatsapp-vendor/src/index.js';
import { scanningHubSim } from '../simulators/scanning-hub/src/index.js';
import { departmentEndpointSim } from '../simulators/department-endpoint/src/index.js';
import { registerAdmitCardWorker } from '../workers/admit-card-worker/src/worker.js';
import { registerScoringWorker } from '../workers/scoring-worker/src/worker.js';
import { registerNotificationWorker } from '../workers/notification-worker/src/worker.js';

export function resetSystem(): void {
  globalBroker.reset();
  globalInbox.reset();
  globalOutbox.reset();
  globalClock.setNow(Date.now());

  applicationRepo.reset();
  paymentRepo.reset();
  allocationRepo.reset();
  admitCardRepo.reset();
  scanningRepo.reset();
  scoringRepo.reset();
  objectionRepo.reset();
  resultRepo.reset();
  notificationRepo.reset();
  departmentRepo.reset();
  configRepo.reset();
  recruitmentRepo.reset();
  supportRepo.reset();
  aiRepo.reset();
  globalRbacAudit.reset();

  paymentGatewaySim.reset();
  smsVendorSim.reset();
  whatsappVendorSim.reset();
  scanningHubSim.reset();
  departmentEndpointSim.reset();
}

export function wireSystemWorkers(): () => void {
  const unsubAdmit = registerAdmitCardWorker(globalBroker, globalInbox);
  const unsubScoring = registerScoringWorker(globalBroker, globalInbox);
  const unsubNotif = registerNotificationWorker(globalBroker, globalInbox);

  // PaymentConfirmed -> Application status transitions to SUBMITTED
  const unsubPayment = globalBroker.subscribe<{
    paymentId: string;
    applicationId: string;
    purpose: string;
  }>(QUEUES.PAYMENT_EVENTS, async (msg) => {
    if (msg.eventType !== 'PaymentConfirmed') return;
    if (msg.payload.purpose !== 'EXAM_FEE') return;
    const appRec = applicationRepo.applications.get(msg.payload.applicationId);
    if (appRec && appRec.status === 'PENDING_PAYMENT') {
      const fromStatus = appRec.status;
      appRec.status = 'SUBMITTED';
      appRec.submittedAt = globalClock.now().toISOString();
      applicationRepo.history.push({
        id: crypto.randomUUID(),
        applicationId: appRec.id,
        fromStatus,
        toStatus: 'SUBMITTED',
        reason: `Payment confirmed (${msg.payload.paymentId})`,
        correlationId: msg.correlationId,
        createdAt: appRec.submittedAt,
      });
    }
  });

  // ObjectionUpheld -> Idempotent Refund in Payment Service
  const unsubObj = globalBroker.subscribe<{
    refundId: string;
    paymentId: string;
    objectionId: string;
    candidateId: string;
    amountPaise: number;
  }>(QUEUES.OBJECTION_EVENTS, async (msg) => {
    if (msg.eventType !== 'ObjectionUpheld') return;
    const { paymentId, objectionId, candidateId, amountPaise } = msg.payload;
    if (paymentRepo.refundsByObjection.has(objectionId)) return;
    const pay = paymentRepo.payments.get(paymentId);
    if (!pay || pay.status !== 'SUCCESS') return;
    const now = globalClock.now().toISOString();
    const refund = {
      id: msg.payload.refundId,
      paymentId,
      objectionId,
      candidateId,
      amountPaise,
      status: 'COMPLETED' as const,
      idempotencyKey: `refund:${objectionId}`,
      createdAt: now,
    };
    paymentRepo.refunds.set(refund.id, refund);
    paymentRepo.refundsByObjection.set(objectionId, refund);
    paymentRepo.transactions.push({
      id: crypto.randomUUID(),
      paymentId,
      type: 'REFUND',
      amountPaise,
      status: 'COMPLETED',
      gatewayRef: pay.gatewayRef,
      createdAt: now,
    });
  });

  return () => {
    unsubAdmit();
    unsubScoring();
    unsubNotif();
    unsubPayment();
    unsubObj();
  };
}
