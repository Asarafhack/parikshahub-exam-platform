import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import {
  AuthenticatedRequest,
  Clock,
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

export interface CandidateScoreInput {
  candidateId: string;
  answerSheetId: string;
  shiftNumber: number;
  rawScore: number;
  normalisedScore: number;
  wrongCount: number;
  correctCount: number;
  blankCount: number;
  droppedContribution: number;
  dob: string;
  departmentCode?: string;
  answerKeyVersion: number;
  normalisationVersion: number;
}

export interface ResultSnapshotRecord {
  id: string;
  revisionNumber: number;
  candidateId: string;
  rank: number;
  rawScore: number;
  normalisedScore: number;
  wrongCount: number;
  correctCount: number;
  blankCount: number;
  droppedContribution: number;
  dob: string;
  departmentCode: string;
  isSelected: boolean;
  answerKeyVersion: number;
  normalisationVersion: number;
}

export interface ResultRevisionRecord {
  revisionNumber: number;
  reason: string;
  scheduledPublishAt: string;
  publishedAt: string | null;
  isPublished: boolean;
  snapshots: ResultSnapshotRecord[];
}

export interface ResultHistoryEvent {
  revisionNumber: number;
  reason: string;
  scheduledPublishAt: string;
  publishedAt: string;
  snapshots: ResultSnapshotRecord[];
}

export class ResultRepository {
  revisions: ResultRevisionRecord[] = [];
  // Independent read model (survives scoring service downtime & merit list deletion)
  meritReadModel = new Map<string, ResultSnapshotRecord>(); // candidateId -> latest published snapshot
  meritListCache: ResultSnapshotRecord[] = [];
  historyLog: ResultHistoryEvent[] = [];

  reset(): void {
    this.revisions = [];
    this.meritReadModel.clear();
    this.meritListCache = [];
    this.historyLog = [];
  }
}

export const resultRepo = new ResultRepository();

export function rankCandidates(
  inputs: CandidateScoreInput[],
  revisionNumber: number,
  selectionCutoffRank = 3200
): ResultSnapshotRecord[] {
  const sorted = [...inputs].sort((a, b) => {
    if (b.normalisedScore !== a.normalisedScore) return b.normalisedScore - a.normalisedScore;
    if (a.wrongCount !== b.wrongCount) return a.wrongCount - b.wrongCount;
    if (a.dob !== b.dob) return a.dob.localeCompare(b.dob);
    return a.candidateId.localeCompare(b.candidateId);
  });

  return sorted.map((c, idx) => ({
    id: crypto.randomUUID(),
    revisionNumber,
    candidateId: c.candidateId,
    rank: idx + 1,
    rawScore: c.rawScore,
    normalisedScore: c.normalisedScore,
    wrongCount: c.wrongCount,
    correctCount: c.correctCount,
    blankCount: c.blankCount,
    droppedContribution: c.droppedContribution,
    dob: c.dob,
    departmentCode: c.departmentCode ?? 'DEPT-01',
    isSelected: idx + 1 <= selectionCutoffRank,
    answerKeyVersion: c.answerKeyVersion,
    normalisationVersion: c.normalisationVersion,
  }));
}

/**
 * Scenario 18: Rebuild deleted merit list from immutable event/audit history.
 */
export function rebuildMeritListFromHistory(repo: ResultRepository = resultRepo): ResultSnapshotRecord[] {
  if (repo.historyLog.length === 0) return [];
  const latest = repo.historyLog[repo.historyLog.length - 1]!;
  repo.meritReadModel.clear();
  for (const snap of latest.snapshots) {
    repo.meritReadModel.set(snap.candidateId, snap);
  }
  repo.meritListCache = [...latest.snapshots].sort((a, b) => a.rank - b.rank);
  return repo.meritListCache;
}

const PublishSchema = z.object({
  reason: z.string().min(3),
  scheduledPublishAt: z.string(),
  allSheetsScoredWithFinalKey: z.boolean(),
  selectionCutoffRank: z.number().int().positive().default(3200),
  candidates: z.array(
    z.object({
      candidateId: z.string(),
      answerSheetId: z.string(),
      shiftNumber: z.number().int(),
      rawScore: z.number(),
      normalisedScore: z.number(),
      wrongCount: z.number().int(),
      correctCount: z.number().int().default(0),
      blankCount: z.number().int().default(0),
      droppedContribution: z.number().default(0),
      dob: z.string(),
      departmentCode: z.string().optional(),
      answerKeyVersion: z.number().int(),
      normalisationVersion: z.number().int(),
    })
  ),
});

export function createResultApp(
  repo: ResultRepository = resultRepo,
  clock: Clock = globalClock,
  outbox: OutboxStore = globalOutbox,
  broker: DurableBroker = globalBroker
) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'result-service' });
  });

  app.post('/results/publish', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER'), validateBody(PublishSchema), async (req: AuthenticatedRequest, res) => {
    const body = req.body as z.infer<typeof PublishSchema>;

    // Invariant 6: Never publish if scoring is incomplete
    if (!body.allSheetsScoredWithFinalKey) {
      res.status(409).json({ error: 'Cannot publish: not all sheets are scored against the final key' });
      return;
    }

    const nowMs = clock.timestampMs();
    const scheduledMs = new Date(body.scheduledPublishAt).getTime();
    if (nowMs < scheduledMs) {
      res.status(425).json({
        error: 'Too Early: scheduled publication time has not been reached',
        now: clock.now().toISOString(),
        scheduledPublishAt: body.scheduledPublishAt,
      });
      return;
    }

    const revisionNumber = repo.revisions.length + 1;
    const snapshots = rankCandidates(body.candidates, revisionNumber, body.selectionCutoffRank);
    const nowIso = clock.now().toISOString();

    const revision: ResultRevisionRecord = {
      revisionNumber,
      reason: body.reason,
      scheduledPublishAt: body.scheduledPublishAt,
      publishedAt: nowIso,
      isPublished: true,
      snapshots,
    };
    repo.revisions.push(revision);

    // Update independent read model atomically
    repo.meritReadModel.clear();
    for (const s of snapshots) {
      repo.meritReadModel.set(s.candidateId, s);
    }
    repo.meritListCache = [...snapshots];
    repo.historyLog.push({
      revisionNumber,
      reason: body.reason,
      scheduledPublishAt: body.scheduledPublishAt,
      publishedAt: nowIso,
      snapshots,
    });

    const affectedDepartments = [...new Set(snapshots.map((s) => s.departmentCode))];
    outbox.record(
      'ResultRevision',
      String(revisionNumber),
      QUEUES.RESULT_EVENTS,
      'ResultPublished',
      {
        revisionNumber,
        publishedAt: nowIso,
        candidateCount: snapshots.length,
        reason: body.reason,
        normalisationVersion: snapshots[0]?.normalisationVersion ?? 1,
        affectedDepartments,
      },
      { eventVersion: 2, correlationId: req.correlationId }
    );

    for (const dept of affectedDepartments) {
      outbox.record(
        'DepartmentDelivery',
        `${dept}:${revisionNumber}`,
        QUEUES.DEPARTMENT_DELIVERY,
        'DepartmentResultUpdated',
        {
          departmentCode: dept,
          revisionNumber,
          reason: body.reason,
          selectedCandidates: snapshots.filter((s) => s.departmentCode === dept && s.isSelected),
        },
        { eventVersion: 1, correlationId: req.correlationId }
      );
    }

    for (const s of snapshots) {
      outbox.record(
        'Notification',
        s.candidateId,
        QUEUES.NOTIFICATION_JOBS,
        'ResultNotification',
        {
          candidateId: s.candidateId,
          revisionNumber,
          rank: s.rank,
          normalisedScore: s.normalisedScore,
          isSelected: s.isSelected,
        },
        { eventVersion: 1, correlationId: req.correlationId }
      );
    }

    await outbox.flush(broker);
    res.status(201).json({
      revisionNumber,
      publishedAt: nowIso,
      candidateCount: snapshots.length,
      affectedDepartments,
    });
  });

  // Candidate result lookup (serves from independent read model, enforces Invariant 6 & 10)
  app.get('/results/candidate/:candidateId', requireAuth, (req: AuthenticatedRequest, res) => {
    const cid = String(req.params.candidateId);
    if (req.user!.role === 'CANDIDATE' && req.user!.sub !== cid) {
      res.status(403).json({ error: 'Forbidden: cannot view another candidate result' });
      return;
    }

    const latestRev = repo.revisions[repo.revisions.length - 1];
    if (!latestRev || !latestRev.isPublished || clock.timestampMs() < new Date(latestRev.scheduledPublishAt).getTime()) {
      res.status(403).json({ error: 'Results have not been published yet' });
      return;
    }

    const current = repo.meritReadModel.get(cid);
    if (!current) {
      res.status(404).json({ error: 'Result not found for candidate' });
      return;
    }

    // Include revision history so candidate can see why marks changed (Invariant 7)
    const history = repo.revisions
      .filter((r) => r.isPublished)
      .map((r) => {
        const snap = r.snapshots.find((s) => s.candidateId === cid);
        return snap
          ? {
              revisionNumber: r.revisionNumber,
              reason: r.reason,
              publishedAt: r.publishedAt,
              rawScore: snap.rawScore,
              normalisedScore: snap.normalisedScore,
              rank: snap.rank,
              answerKeyVersion: snap.answerKeyVersion,
              normalisationVersion: snap.normalisationVersion,
            }
          : null;
      })
      .filter(Boolean);

    res.json({ result: current, revisionHistory: history });
  });

  app.get('/results/merit-list', (req, res) => {
    const latestRev = repo.revisions[repo.revisions.length - 1];
    if (!latestRev || !latestRev.isPublished || clock.timestampMs() < new Date(latestRev.scheduledPublishAt).getTime()) {
      res.status(403).json({ error: 'Results have not been published yet' });
      return;
    }
    const limitParam = req.query.limit ? Number(req.query.limit) : undefined;
    const offsetParam = req.query.offset ? Number(req.query.offset) : 0;
    const items =
      limitParam && Number.isFinite(limitParam) && limitParam > 0
        ? repo.meritListCache.slice(offsetParam, offsetParam + limitParam)
        : repo.meritListCache;
    res.json({
      revisionNumber: latestRev.revisionNumber,
      total: repo.meritListCache.length,
      meritList: items,
    });
  });

  // Admin endpoint to rebuild merit list from history (Scenario 18)
  app.post('/results/rebuild', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER'), (_req, res) => {
    const rebuilt = rebuildMeritListFromHistory(repo);
    res.json({ rebuiltCount: rebuilt.length, meritList: rebuilt });
  });

  app.use(errorHandler);
  return app;
}
