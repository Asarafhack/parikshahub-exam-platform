import { DurableBroker, InboxStore, Logger, globalBroker, globalInbox } from '@parikshahub/shared';
import { QUEUES } from '@parikshahub/event-contracts';
import { scanningRepo } from '../../../services/scanning/src/index.js';
import { scoreSheetIdempotent, scoringRepo } from '../../../services/scoring/src/index.js';

const logger = new Logger('scoring-worker');

export function registerScoringWorker(
  broker: DurableBroker = globalBroker,
  inbox: InboxStore = globalInbox
): () => void {
  const unsub = broker.subscribe<{
    answerSheetId?: string;
    candidateId?: string;
    shiftNumber?: number;
    answerKeyVersionId: string;
  }>(QUEUES.SCORING_JOBS, async (msg) => {
    if (msg.eventType === 'ScoringRequested' && msg.payload.answerSheetId) {
      const dedupeKey = `${msg.payload.answerSheetId}:${msg.payload.answerKeyVersionId}`;
      if (inbox.hasProcessed('scoring-worker', dedupeKey)) return;

      const sheet = scanningRepo.sheets.get(msg.payload.answerSheetId);
      if (!sheet) return;
      if (sheet.status === 'ABSENT_FLAGGED' || sheet.status === 'CORRUPT' || sheet.status === 'MANUAL_REVIEW') {
        return;
      }

      scoreSheetIdempotent(
        {
          answerSheetId: sheet.id,
          candidateId: sheet.candidateId,
          shiftNumber: sheet.shiftNumber,
          responses: sheet.responses,
          answerKeyVersionId: msg.payload.answerKeyVersionId,
        },
        scoringRepo
      );
      sheet.status = 'SCORED';
      inbox.markProcessed('scoring-worker', dedupeKey);
    } else if (msg.eventType === 'AnswerKeyRevised') {
      if (inbox.hasProcessed('scoring-worker-revise', msg.id)) return;
      const { shiftNumber, answerKeyVersionId } = msg.payload;
      // Enqueue re-scoring jobs for all eligible sheets in that shift
      for (const sheet of scanningRepo.sheets.values()) {
        if (
          sheet.shiftNumber === shiftNumber &&
          sheet.status !== 'ABSENT_FLAGGED' &&
          sheet.status !== 'CORRUPT' &&
          sheet.status !== 'MANUAL_REVIEW'
        ) {
          await broker.publish(
            QUEUES.SCORING_JOBS,
            'ScoringRequested',
            {
              answerSheetId: sheet.id,
              candidateId: sheet.candidateId,
              shiftNumber: sheet.shiftNumber,
              answerKeyVersionId,
              isRescore: true,
            },
            { correlationId: msg.correlationId }
          );
        }
      }
      inbox.markProcessed('scoring-worker-revise', msg.id);
      logger.info(`Enqueued re-scoring for shift ${shiftNumber}`, msg.correlationId);
    }
  });

  return unsub;
}
