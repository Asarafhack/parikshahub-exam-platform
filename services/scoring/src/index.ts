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
  validateBody,
} from '@parikshahub/shared';
import { QUEUES } from '@parikshahub/event-contracts';

export interface AnswerKeyQuestion {
  qNo: number;
  correctOptions: string[]; // Supports multiple correct answers
  isDropped: boolean;
}

export interface AnswerKeyVersionRecord {
  id: string;
  shiftNumber: number;
  version: number;
  isFinal: boolean;
  questions: AnswerKeyQuestion[];
  createdAt: string;
}

export interface ScoreRecord {
  id: string;
  answerSheetId: string;
  candidateId: string;
  shiftNumber: number;
  answerKeyVersionId: string;
  answerKeyVersion: number;
  scoringAlgoVersion: string;
  normalisationVersion: number;
  rawScore: number;
  normalisedScore: number | null;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  droppedContribution: number;
  isCurrent: boolean;
  calculatedAt: string;
}

export class ScoringRepository {
  answerKeys = new Map<string, AnswerKeyVersionRecord>();
  scores: ScoreRecord[] = [];
  scoredBySheetAndKey = new Set<string>(); // `${answerSheetId}:${answerKeyVersionId}`
  normalisationVersion = 0;
  isAvailable = true; // Used to test Scenario 12 (results served while scoring is down)

  reset(): void {
    this.answerKeys.clear();
    this.scores = [];
    this.scoredBySheetAndKey.clear();
    this.normalisationVersion = 0;
    this.isAvailable = true;
  }
}

export const scoringRepo = new ScoringRepository();

export const SCORING_ALGO_VERSION = 'v1.0.0';

/**
 * Exact assessment marking rules:
 * - Correct answer: +1
 * - Wrong answer: -0.25
 * - Blank answer: 0
 * - Dropped question: +1 for everyone
 * - Multiple correct answers: accept any valid correct answer
 */
export function calculateRawScore(
  responses: Record<string, string>,
  questions: AnswerKeyQuestion[]
): {
  rawScore: number;
  correctCount: number;
  wrongCount: number;
  blankCount: number;
  droppedContribution: number;
} {
  let correctCount = 0;
  let wrongCount = 0;
  let blankCount = 0;
  let droppedContribution = 0;

  for (const q of questions) {
    if (q.isDropped) {
      droppedContribution += 1;
      continue;
    }
    const resp = responses[String(q.qNo)]?.trim();
    if (!resp) {
      blankCount += 1;
    } else if (q.correctOptions.includes(resp)) {
      correctCount += 1;
    } else {
      wrongCount += 1;
    }
  }

  const rawScore = correctCount * 1 - wrongCount * 0.25 + droppedContribution;
  return { rawScore, correctCount, wrongCount, blankCount, droppedContribution };
}

export function scoreSheetIdempotent(
  input: {
    answerSheetId: string;
    candidateId: string;
    shiftNumber: number;
    responses: Record<string, string>;
    answerKeyVersionId: string;
  },
  repo: ScoringRepository = scoringRepo
): ScoreRecord {
  const dedupeKey = `${input.answerSheetId}:${input.answerKeyVersionId}`;
  if (repo.scoredBySheetAndKey.has(dedupeKey)) {
    const existing = repo.scores.find(
      (s) => s.answerSheetId === input.answerSheetId && s.answerKeyVersionId === input.answerKeyVersionId
    );
    if (existing) return existing;
  }

  const keyVer = repo.answerKeys.get(input.answerKeyVersionId);
  if (!keyVer) {
    throw new Error(`Unknown answerKeyVersionId: ${input.answerKeyVersionId}`);
  }

  // Mark previous score records for this sheet as historical (never overwrite - Invariant 5)
  for (const s of repo.scores) {
    if (s.answerSheetId === input.answerSheetId) {
      s.isCurrent = false;
    }
  }

  const calc = calculateRawScore(input.responses, keyVer.questions);
  const record: ScoreRecord = {
    id: crypto.randomUUID(),
    answerSheetId: input.answerSheetId,
    candidateId: input.candidateId,
    shiftNumber: input.shiftNumber,
    answerKeyVersionId: keyVer.id,
    answerKeyVersion: keyVer.version,
    scoringAlgoVersion: SCORING_ALGO_VERSION,
    normalisationVersion: repo.normalisationVersion,
    rawScore: calc.rawScore,
    normalisedScore: null,
    correctCount: calc.correctCount,
    wrongCount: calc.wrongCount,
    blankCount: calc.blankCount,
    droppedContribution: calc.droppedContribution,
    isCurrent: true,
    calculatedAt: globalClock.now().toISOString(),
  };

  repo.scores.push(record);
  repo.scoredBySheetAndKey.add(dedupeKey);
  return record;
}

function mean(nums: number[]): number {
  if (nums.length === 0) return 0;
  return nums.reduce((a, b) => a + b, 0) / nums.length;
}

function stdDev(nums: number[], m: number): number {
  if (nums.length <= 1) return 0;
  const variance = nums.reduce((acc, x) => acc + (x - m) ** 2, 0) / nums.length;
  return Math.sqrt(variance);
}

/**
 * Normalisation formula:
 * normalised = (raw - shift_mean) / shift_sd * overall_sd + overall_mean
 * Rounded to 2 decimal places.
 * Guard: If shift_sd === 0 or overall_sd === 0 (insufficient variance), returns round2(overall_mean)
 * or round2(raw) when only 1 shift exists.
 */
export function runNormalisation(repo: ScoringRepository = scoringRepo): {
  normalisationVersion: number;
  updatedCount: number;
  stats: { overallMean: number; overallSd: number; shifts: Record<number, { mean: number; sd: number }> };
} {
  const currentScores = repo.scores.filter((s) => s.isCurrent);
  const allRaws = currentScores.map((s) => s.rawScore);
  const overallMean = mean(allRaws);
  const overallSd = stdDev(allRaws, overallMean);

  const byShift = new Map<number, ScoreRecord[]>();
  for (const s of currentScores) {
    const arr = byShift.get(s.shiftNumber) ?? [];
    arr.push(s);
    byShift.set(s.shiftNumber, arr);
  }

  const shiftStats: Record<number, { mean: number; sd: number }> = {};
  for (const [shift, list] of byShift.entries()) {
    const raws = list.map((s) => s.rawScore);
    const sm = mean(raws);
    const ssd = stdDev(raws, sm);
    shiftStats[shift] = { mean: sm, sd: ssd };
  }

  repo.normalisationVersion += 1;
  for (const s of currentScores) {
    const st = shiftStats[s.shiftNumber]!;
    let norm: number;
    if (st.sd === 0 || overallSd === 0) {
      norm = byShift.size <= 1 ? s.rawScore : overallMean;
    } else {
      norm = ((s.rawScore - st.mean) / st.sd) * overallSd + overallMean;
    }
    s.normalisedScore = Math.round(norm * 100) / 100;
    s.normalisationVersion = repo.normalisationVersion;
  }

  return {
    normalisationVersion: repo.normalisationVersion,
    updatedCount: currentScores.length,
    stats: { overallMean, overallSd, shifts: shiftStats },
  };
}

const AnswerKeySchema = z.object({
  shiftNumber: z.number().int().min(1).max(3),
  isFinal: z.boolean().default(false),
  questions: z.array(
    z.object({
      qNo: z.number().int().positive(),
      correctOptions: z.array(z.string().min(1)).min(1),
      isDropped: z.boolean().default(false),
    })
  ),
});

export function createScoringApp(
  repo: ScoringRepository = scoringRepo,
  outbox: OutboxStore = globalOutbox,
  broker: DurableBroker = globalBroker
) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '5mb' }));
  app.use(correlationMiddleware);

  app.use((_req, res, next) => {
    if (!repo.isAvailable) {
      res.status(503).json({ error: 'Scoring service temporarily unavailable' });
      return;
    }
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'scoring-service' });
  });

  app.post('/answer-keys', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER', 'SUBJECT_EXPERT'), validateBody(AnswerKeySchema), async (req: AuthenticatedRequest, res) => {
    const { shiftNumber, isFinal, questions } = req.body as z.infer<typeof AnswerKeySchema>;
    const existingForShift = [...repo.answerKeys.values()].filter((k) => k.shiftNumber === shiftNumber);
    const nextVersion = existingForShift.length + 1;
    const record: AnswerKeyVersionRecord = {
      id: crypto.randomUUID(),
      shiftNumber,
      version: nextVersion,
      isFinal,
      questions,
      createdAt: globalClock.now().toISOString(),
    };
    repo.answerKeys.set(record.id, record);

    if (nextVersion > 1) {
      outbox.record(
        'AnswerKey',
        record.id,
        QUEUES.SCORING_JOBS,
        'AnswerKeyRevised',
        {
          shiftNumber,
          answerKeyVersionId: record.id,
          version: nextVersion,
        },
        { eventVersion: 1, correlationId: req.correlationId }
      );
      await outbox.flush(broker);
    }

    res.status(201).json(record);
  });

  app.post('/scoring/normalise', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER'), (_req, res) => {
    const result = runNormalisation(repo);
    res.json(result);
  });

  app.get('/scoring/scores', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER', 'SUBJECT_EXPERT'), (_req, res) => {
    res.json({
      totalCurrent: repo.scores.filter((s) => s.isCurrent).length,
      totalHistorical: repo.scores.length,
      scores: repo.scores.filter((s) => s.isCurrent),
    });
  });

  app.use(errorHandler);
  return app;
}
