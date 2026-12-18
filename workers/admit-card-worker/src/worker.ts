import { DurableBroker, InboxStore, Logger, globalBroker, globalInbox } from '@parikshahub/shared';
import { QUEUES } from '@parikshahub/event-contracts';
import { generateAdmitCardVersion, admitCardRepo } from '../../../services/admit-card/src/index.js';
import { allocationRepo } from '../../../services/allocation/src/index.js';

const logger = new Logger('admit-card-worker');

export function registerAdmitCardWorker(
  broker: DurableBroker = globalBroker,
  inbox: InboxStore = globalInbox
): () => void {
  const unsubJobs = broker.subscribe<{
    applicationId: string;
    candidateId: string;
    centreId: string;
    shiftNumber: number;
    photoVersion: number;
    reason: string;
  }>(QUEUES.ADMIT_CARD_JOBS, async (msg) => {
    if (inbox.hasProcessed('admit-card-worker', msg.id)) return;
    await generateAdmitCardVersion(msg.payload, admitCardRepo);
    inbox.markProcessed('admit-card-worker', msg.id);
    logger.info(`Generated admit card for ${msg.payload.candidateId}`, msg.correlationId, {
      priority: msg.priority,
      reason: msg.payload.reason,
    });
  });

  const unsubAppEvents = broker.subscribe<{
    candidateId: string;
    applicationId: string;
    photoVersion: number;
  }>(QUEUES.APPLICATION_EVENTS, async (msg) => {
    if (msg.eventType !== 'CandidatePhotoUpdated') return;
    if (inbox.hasProcessed('admit-card-worker-photo', msg.id)) return;

    const alloc = allocationRepo.allocations.find(
      (a) => a.candidateId === msg.payload.candidateId && a.isActive
    );
    if (alloc) {
      await broker.publish(
        QUEUES.ADMIT_CARD_JOBS,
        'AdmitCardRequested',
        {
          applicationId: msg.payload.applicationId,
          candidateId: msg.payload.candidateId,
          centreId: alloc.centreId,
          shiftNumber: alloc.shiftNumber,
          photoVersion: msg.payload.photoVersion,
          reason: 'PHOTO_UPDATE',
        },
        { priority: 10, correlationId: msg.correlationId }
      );
    }
    inbox.markProcessed('admit-card-worker-photo', msg.id);
  });

  return () => {
    unsubJobs();
    unsubAppEvents();
  };
}
