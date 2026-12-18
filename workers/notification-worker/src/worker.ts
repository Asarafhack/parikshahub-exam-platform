import { DurableBroker, InboxStore, Logger, globalBroker, globalInbox } from '@parikshahub/shared';
import { QUEUES } from '@parikshahub/event-contracts';
import { notificationRepo, recordNotificationAttempt } from '../../../services/notifications/src/index.js';
import { createDepartmentDelivery, departmentRepo } from '../../../services/department/src/index.js';
import { smsVendorSim } from '../../../simulators/sms-vendor/src/index.js';
import { whatsappVendorSim } from '../../../simulators/whatsapp-vendor/src/index.js';
import { departmentEndpointSim } from '../../../simulators/department-endpoint/src/index.js';

const logger = new Logger('notification-worker');

export function registerNotificationWorker(
  broker: DurableBroker = globalBroker,
  inbox: InboxStore = globalInbox
): () => void {
  const unsubNotif = broker.subscribe<{
    candidateId: string;
    revisionNumber?: number;
    rank?: number;
    normalisedScore?: number;
    newCentreId?: string;
  }>(QUEUES.NOTIFICATION_JOBS, async (msg) => {
    const { candidateId } = msg.payload;
    const eventKey = msg.eventType === 'ResultNotification'
      ? `ResultNotification:rev${msg.payload.revisionNumber ?? 1}`
      : msg.eventType;

    if (inbox.hasProcessed('notification-worker', `${candidateId}:${eventKey}`)) return;

    const text =
      msg.eventType === 'ResultNotification'
        ? `Result Rev ${msg.payload.revisionNumber}: Score ${msg.payload.normalisedScore}, Rank ${msg.payload.rank}`
        : `Centre reallocated to ${msg.payload.newCentreId}`;

    // Try SMS first
    const smsRes = smsVendorSim.send(candidateId, text);
    recordNotificationAttempt(
      {
        candidateId,
        eventType: eventKey,
        channel: 'SMS',
        status: smsRes.actuallyDelivered ? 'DELIVERED' : 'DROPPED_SILENTLY',
        message: text,
      },
      notificationRepo
    );

    // Fallback to WhatsApp if SMS was silently dropped (Scenario 13)
    if (!smsRes.actuallyDelivered) {
      whatsappVendorSim.send(candidateId, text);
      recordNotificationAttempt(
        {
          candidateId,
          eventType: eventKey,
          channel: 'WHATSAPP',
          status: 'DELIVERED',
          message: text,
        },
        notificationRepo
      );
    }

    inbox.markProcessed('notification-worker', `${candidateId}:${eventKey}`);
  });

  const unsubDept = broker.subscribe<{
    departmentCode: string;
    revisionNumber: number;
    reason: string;
    selectedCandidates: unknown[];
  }>(QUEUES.DEPARTMENT_DELIVERY, async (msg) => {
    const { departmentCode, revisionNumber } = msg.payload;
    const delivery = createDepartmentDelivery(departmentCode, revisionNumber, msg.payload, departmentRepo);
    if (delivery.status === 'DELIVERED') return;

    delivery.attempts += 1;
    delivery.lastAttemptAt = new Date().toISOString();
    const res = departmentEndpointSim.receive(
      departmentCode,
      delivery.idempotencyKey,
      msg.payload,
      delivery.signature
    );

    if (res.status >= 200 && res.status < 300) {
      delivery.status = 'DELIVERED';
      logger.info(`Delivered revision ${revisionNumber} to ${departmentCode}`, msg.correlationId);
    } else {
      delivery.status = 'FAILED';
      throw new Error(`Department ${departmentCode} returned ${res.status}`);
    }
  });

  return () => {
    unsubNotif();
    unsubDept();
  };
}
