import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import {
  AuthenticatedRequest,
  DurableBroker,
  ObjectStore,
  OutboxStore,
  correlationMiddleware,
  errorHandler,
  globalBroker,
  globalClock,
  globalObjectStore,
  globalOutbox,
  requireAuth,
  requireRole,
  validateBody,
} from '@parikshahub/shared';
import { QUEUES } from '@parikshahub/event-contracts';

export interface ScanBatchRecord {
  id: string;
  hubId: string;
  batchHash: string;
  totalChunks: number;
  receivedChunks: Map<number, Buffer>;
  status: 'UPLOADING' | 'COMPLETED' | 'FAILED';
  createdAt: string;
}

export interface AnswerSheetRecord {
  id: string;
  batchId: string;
  candidateId: string;
  shiftNumber: number;
  imageObjectKey: string;
  contentHash: string;
  status: 'INGESTED' | 'MANUAL_REVIEW' | 'CORRUPT' | 'ABSENT_FLAGGED' | 'SCORED';
  responses: Record<string, string>; // e.g. { "1": "A", "2": "C" }
  createdAt: string;
}

export interface AttendanceRecord {
  candidateId: string;
  shiftNumber: number;
  present: boolean;
  recordedAt: string;
}

export class ScanningRepository {
  batches = new Map<string, ScanBatchRecord>();
  batchesByHash = new Map<string, ScanBatchRecord>();
  sheets = new Map<string, AnswerSheetRecord>();
  sheetsByHash = new Map<string, AnswerSheetRecord>();
  sheetsByCandidate = new Map<string, AnswerSheetRecord>();
  attendance = new Map<string, AttendanceRecord>(); // key: `${candidateId}:${shiftNumber}`
  corruptAlerts: { sheetId: string; reason: string; createdAt: string }[] = [];

  reset(): void {
    this.batches.clear();
    this.batchesByHash.clear();
    this.sheets.clear();
    this.sheetsByHash.clear();
    this.sheetsByCandidate.clear();
    this.attendance.clear();
    this.corruptAlerts = [];
  }
}

export const scanningRepo = new ScanningRepository();

const InitUploadSchema = z.object({
  hubId: z.string().min(1),
  batchHash: z.string().min(4),
  totalChunks: z.number().int().positive(),
});

const ChunkSchema = z.object({
  batchId: z.string().min(1),
  chunkIndex: z.number().int().min(0),
  dataBase64: z.string(),
});

const SheetPayloadSchema = z.object({
  candidateId: z.string().min(1),
  shiftNumber: z.number().int().min(1).max(3),
  imageBase64: z.string(),
  readable: z.boolean().default(true),
  corrupt: z.boolean().default(false),
  responses: z.record(z.string()).default({}),
});

const CompleteUploadSchema = z.object({
  batchId: z.string().min(1),
  answerKeyVersionId: z.string().optional(),
  sheets: z.array(SheetPayloadSchema),
});

const AttendanceSchema = z.object({
  events: z.array(
    z.object({
      candidateId: z.string(),
      shiftNumber: z.number().int().min(1).max(3),
      present: z.boolean(),
      recordedAt: z.string(),
    })
  ),
});

export function createScanningApp(
  repo: ScanningRepository = scanningRepo,
  store: ObjectStore = globalObjectStore,
  outbox: OutboxStore = globalOutbox,
  broker: DurableBroker = globalBroker
) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '20mb' }));
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'scanning-service' });
  });

  // Resumable upload init + duplicate batch detection (Scenario 7)
  app.post('/scans/upload/init', requireAuth, requireRole('ADMIN', 'SCANNING_OPERATOR'), validateBody(InitUploadSchema), (req, res) => {
    const { hubId, batchHash, totalChunks } = req.body as z.infer<typeof InitUploadSchema>;
    const existing = repo.batchesByHash.get(batchHash);
    if (existing) {
      res.status(200).json({
        batchId: existing.id,
        status: existing.status,
        deduplicated: existing.status === 'COMPLETED',
        receivedChunks: [...existing.receivedChunks.keys()],
      });
      return;
    }

    const batch: ScanBatchRecord = {
      id: crypto.randomUUID(),
      hubId,
      batchHash,
      totalChunks,
      receivedChunks: new Map(),
      status: 'UPLOADING',
      createdAt: globalClock.now().toISOString(),
    };
    repo.batches.set(batch.id, batch);
    repo.batchesByHash.set(batchHash, batch);
    res.status(201).json({ batchId: batch.id, status: batch.status, deduplicated: false, receivedChunks: [] });
  });

  app.post('/scans/upload/chunk', requireAuth, requireRole('ADMIN', 'SCANNING_OPERATOR'), validateBody(ChunkSchema), (req, res) => {
    const { batchId, chunkIndex, dataBase64 } = req.body as z.infer<typeof ChunkSchema>;
    const batch = repo.batches.get(batchId);
    if (!batch) {
      res.status(404).json({ error: 'Batch not found' });
      return;
    }
    if (batch.status === 'COMPLETED') {
      res.json({ status: 'already_completed', receivedCount: batch.receivedChunks.size });
      return;
    }
    batch.receivedChunks.set(chunkIndex, Buffer.from(dataBase64, 'base64'));
    res.json({ batchId, chunkIndex, receivedCount: batch.receivedChunks.size, totalChunks: batch.totalChunks });
  });

  app.post('/scans/upload/complete', requireAuth, requireRole('ADMIN', 'SCANNING_OPERATOR'), validateBody(CompleteUploadSchema), async (req: AuthenticatedRequest, res) => {
    const { batchId, answerKeyVersionId, sheets } = req.body as z.infer<typeof CompleteUploadSchema>;
    const batch = repo.batches.get(batchId);
    if (!batch) {
      res.status(404).json({ error: 'Batch not found' });
      return;
    }
    if (batch.status === 'COMPLETED') {
      res.json({ status: 'deduplicated', batchId, ingestedCount: 0 });
      return;
    }
    if (batch.receivedChunks.size < batch.totalChunks) {
      res.status(400).json({
        error: 'Incomplete chunks',
        received: batch.receivedChunks.size,
        expected: batch.totalChunks,
      });
      return;
    }

    const now = globalClock.now().toISOString();
    let ingestedCount = 0;
    let manualReviewCount = 0;
    let corruptCount = 0;
    let absentFlaggedCount = 0;
    let duplicateSkipped = 0;

    for (const s of sheets) {
      const imgBuf = Buffer.from(s.imageBase64, 'base64');
      const contentHash = crypto.createHash('sha256').update(`${s.candidateId}:${s.shiftNumber}:`).update(imgBuf).digest('hex');

      if (repo.sheetsByHash.has(contentHash)) {
        duplicateSkipped += 1;
        continue;
      }

      const sheetId = crypto.randomUUID();
      const key = `sheets/${s.shiftNumber}/${s.candidateId}-${sheetId}.png`;
      await store.putObject(key, imgBuf, 'image/png');

      // Check attendance (Scenario 15)
      const att = repo.attendance.get(`${s.candidateId}:${s.shiftNumber}`);
      const isAbsent = att ? !att.present : false;

      let status: AnswerSheetRecord['status'] = 'INGESTED';
      if (s.corrupt || imgBuf.length === 0) {
        status = 'CORRUPT';
        corruptCount += 1;
        repo.corruptAlerts.push({ sheetId, reason: 'Corrupt or empty sheet image', createdAt: now });
      } else if (isAbsent) {
        status = 'ABSENT_FLAGGED';
        absentFlaggedCount += 1;
      } else if (!s.readable) {
        status = 'MANUAL_REVIEW';
        manualReviewCount += 1;
      } else {
        ingestedCount += 1;
      }

      const record: AnswerSheetRecord = {
        id: sheetId,
        batchId,
        candidateId: s.candidateId,
        shiftNumber: s.shiftNumber,
        imageObjectKey: key,
        contentHash,
        status,
        responses: s.responses,
        createdAt: now,
      };
      repo.sheets.set(sheetId, record);
      repo.sheetsByHash.set(contentHash, record);
      repo.sheetsByCandidate.set(s.candidateId, record);

      if (status === 'INGESTED' && answerKeyVersionId) {
        outbox.record(
          'AnswerSheet',
          sheetId,
          QUEUES.SCORING_JOBS,
          'ScoringRequested',
          {
            answerSheetId: sheetId,
            candidateId: s.candidateId,
            shiftNumber: s.shiftNumber,
            answerKeyVersionId,
            isRescore: false,
          },
          { eventVersion: 1, correlationId: req.correlationId }
        );
      }
    }

    batch.status = 'COMPLETED';
    await outbox.flush(broker);

    res.json({
      batchId,
      status: 'COMPLETED',
      ingestedCount,
      manualReviewCount,
      corruptCount,
      absentFlaggedCount,
      duplicateSkipped,
    });
  });

  // Scenario 15: Late & out-of-order attendance reconciliation
  app.post('/attendance/reconcile', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER', 'SCANNING_OPERATOR'), validateBody(AttendanceSchema), (req, res) => {
    const { events } = req.body as z.infer<typeof AttendanceSchema>;
    let flaggedCount = 0;

    for (const ev of events) {
      const key = `${ev.candidateId}:${ev.shiftNumber}`;
      const existing = repo.attendance.get(key);
      // Out-of-order protection: keep latest recordedAt
      if (existing && existing.recordedAt > ev.recordedAt) continue;
      repo.attendance.set(key, ev);

      if (!ev.present) {
        const sheet = repo.sheetsByCandidate.get(ev.candidateId);
        if (sheet && sheet.shiftNumber === ev.shiftNumber && sheet.status !== 'ABSENT_FLAGGED') {
          sheet.status = 'ABSENT_FLAGGED';
          flaggedCount += 1;
        }
      }
    }

    res.json({ processed: events.length, sheetsFlaggedAbsent: flaggedCount });
  });

  app.get('/scans/review-queue', requireAuth, requireRole('ADMIN', 'SCANNING_OPERATOR', 'SUBJECT_EXPERT'), (_req, res) => {
    const queue = [...repo.sheets.values()].filter((s) => s.status === 'MANUAL_REVIEW');
    res.json({ count: queue.length, sheets: queue });
  });

  app.post('/scans/review-queue/:sheetId/resolve', requireAuth, requireRole('ADMIN', 'SCANNING_OPERATOR', 'SUBJECT_EXPERT'), async (req: AuthenticatedRequest, res) => {
    const sheet = repo.sheets.get(String(req.params.sheetId));
    if (!sheet) {
      res.status(404).json({ error: 'Sheet not found' });
      return;
    }
    const { responses, answerKeyVersionId } = req.body as { responses: Record<string, string>; answerKeyVersionId?: string };
    sheet.responses = responses;
    sheet.status = 'INGESTED';
    if (answerKeyVersionId) {
      outbox.record(
        'AnswerSheet',
        sheet.id,
        QUEUES.SCORING_JOBS,
        'ScoringRequested',
        {
          answerSheetId: sheet.id,
          candidateId: sheet.candidateId,
          shiftNumber: sheet.shiftNumber,
          answerKeyVersionId,
          isRescore: false,
        },
        { eventVersion: 1, correlationId: req.correlationId }
      );
      await outbox.flush(broker);
    }
    res.json({ resolved: true, sheet });
  });

  app.get('/scans/corrupt-alerts', requireAuth, requireRole('ADMIN', 'SCANNING_OPERATOR'), (_req, res) => {
    res.json({ alerts: repo.corruptAlerts });
  });

  app.use(errorHandler);
  return app;
}
