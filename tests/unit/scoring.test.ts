import { describe, it, expect, beforeEach } from 'vitest';
import {
  calculateRawScore,
  runNormalisation,
  scoreSheetIdempotent,
  scoringRepo,
} from '../../services/scoring/src/index.js';
import { rankCandidates } from '../../services/results/src/index.js';

describe('Scoring Engine & Normalisation Unit Tests', () => {
  beforeEach(() => {
    scoringRepo.reset();
  });

  it('applies +1 correct, -0.25 wrong, 0 blank, +1 dropped, and multiple correct answers', () => {
    const res = calculateRawScore(
      { '1': 'A', '2': 'B', '3': 'D', '5': 'C' },
      [
        { qNo: 1, correctOptions: ['A'], isDropped: false },
        { qNo: 2, correctOptions: ['B', 'C'], isDropped: false },
        { qNo: 3, correctOptions: ['A'], isDropped: false },
        { qNo: 4, correctOptions: ['A'], isDropped: false }, // blank
        { qNo: 5, correctOptions: ['A'], isDropped: true }, // dropped -> +1
      ]
    );
    expect(res.correctCount).toBe(2);
    expect(res.wrongCount).toBe(1);
    expect(res.blankCount).toBe(1);
    expect(res.droppedContribution).toBe(1);
    expect(res.rawScore).toBe(2.75); // 2 - 0.25 + 1
  });

  it('normalises across shifts and handles zero standard deviation safely', () => {
    scoringRepo.answerKeys.set('k1', {
      id: 'k1',
      shiftNumber: 1,
      version: 1,
      isFinal: true,
      questions: [{ qNo: 1, correctOptions: ['A'], isDropped: false }],
      createdAt: new Date().toISOString(),
    });
    scoringRepo.answerKeys.set('k2', {
      id: 'k2',
      shiftNumber: 2,
      version: 1,
      isFinal: true,
      questions: [{ qNo: 1, correctOptions: ['A'], isDropped: false }],
      createdAt: new Date().toISOString(),
    });

    scoreSheetIdempotent({ answerSheetId: 's1', candidateId: 'c1', shiftNumber: 1, responses: { '1': 'A' }, answerKeyVersionId: 'k1' });
    scoreSheetIdempotent({ answerSheetId: 's2', candidateId: 'c2', shiftNumber: 2, responses: { '1': 'B' }, answerKeyVersionId: 'k2' });

    const norm = runNormalisation(scoringRepo);
    expect(norm.normalisationVersion).toBe(1);
    expect(norm.updatedCount).toBe(2);
    expect(scoringRepo.scores.every((s) => Number.isFinite(s.normalisedScore))).toBe(true);
  });

  it('ranks merit list by normalised score DESC, wrongCount ASC, dob ASC', () => {
    const ranked = rankCandidates(
      [
        { candidateId: 'c1', answerSheetId: 's1', shiftNumber: 1, rawScore: 80, normalisedScore: 90, wrongCount: 4, dob: '1998-01-01', answerKeyVersion: 1, normalisationVersion: 1, correctCount: 81, blankCount: 0, droppedContribution: 0 },
        { candidateId: 'c2', answerSheetId: 's2', shiftNumber: 1, rawScore: 80, normalisedScore: 90, wrongCount: 2, dob: '1999-01-01', answerKeyVersion: 1, normalisationVersion: 1, correctCount: 80.5, blankCount: 0, droppedContribution: 0 },
        { candidateId: 'c3', answerSheetId: 's3', shiftNumber: 1, rawScore: 80, normalisedScore: 90, wrongCount: 2, dob: '1997-05-01', answerKeyVersion: 1, normalisationVersion: 1, correctCount: 80.5, blankCount: 0, droppedContribution: 0 },
      ],
      1
    );
    expect(ranked.map((r) => r.candidateId)).toEqual(['c3', 'c2', 'c1']);
  });
});
