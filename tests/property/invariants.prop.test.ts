import { describe, it, expect } from 'vitest';
import fc from 'fast-check';
import {
  runDeterministicAllocation,
  type AllocatableApplicant,
  type CentreRecord,
} from '../../services/allocation/src/index.js';
import {
  scoreSheetIdempotent,
  ScoringRepository,
} from '../../services/scoring/src/index.js';

describe('Property-Based Tests for Invariants 2, 3, and 4', () => {
  it('Invariants 2 & 3: Random applicant/centre configurations never overfill seats, hold 1 seat/candidate, and are deterministic', () => {
    fc.assert(
      fc.property(
        fc.array(
          fc.record({
            totalSeats: fc.integer({ min: 5, max: 50 }),
            groundFloorSeats: fc.integer({ min: 0, max: 20 }),
            scribeCapable: fc.boolean(),
            districtIdx: fc.integer({ min: 1, max: 3 }),
          }),
          { minLength: 2, maxLength: 8 }
        ),
        fc.array(
          fc.record({
            p1: fc.integer({ min: 1, max: 3 }),
            p2: fc.integer({ min: 1, max: 3 }),
            p3: fc.integer({ min: 1, max: 3 }),
            gf: fc.boolean(),
            scribe: fc.boolean(),
            tsOffset: fc.integer({ min: 0, max: 1000 }),
          }),
          { minLength: 1, maxLength: 60 }
        ),
        (rawCentres, rawApps) => {
          const centres: CentreRecord[] = rawCentres.map((c, i) => ({
            id: `C-${i}`,
            districtId: `D-${c.districtIdx}`,
            code: `CTR-${String(i).padStart(3, '0')}`,
            name: `Centre ${i}`,
            totalSeats: c.totalSeats,
            groundFloorSeats: Math.min(c.groundFloorSeats, c.totalSeats),
            scribeCapable: c.scribeCapable,
            isCancelled: false,
          }));

          const applicants: AllocatableApplicant[] = rawApps.map((a, i) => ({
            applicationId: `APP-${String(i).padStart(4, '0')}`,
            candidateId: `CAND-${String(i).padStart(4, '0')}`,
            pref1DistrictId: `D-${a.p1}`,
            pref2DistrictId: `D-${a.p2}`,
            pref3DistrictId: `D-${a.p3}`,
            requiresGroundFloor: a.gf,
            requiresScribe: a.scribe,
            submittedAt: new Date(1700000000000 + a.tsOffset).toISOString(),
          }));

          const run1 = runDeterministicAllocation(applicants, centres);
          const run2 = runDeterministicAllocation(applicants, centres);

          // Invariant 3: Deterministic & max 1 seat per candidate
          expect(run1.assigned.map((x) => `${x.applicationId}:${x.centreId}:${x.shiftNumber}:${x.seatNumber}`)).toEqual(
            run2.assigned.map((x) => `${x.applicationId}:${x.centreId}:${x.shiftNumber}:${x.seatNumber}`)
          );
          const seenCandidates = new Set(run1.assigned.map((x) => x.candidateId));
          expect(seenCandidates.size).toBe(run1.assigned.length);

          // Invariant 2: No centre+shift ever exceeds totalSeats or groundFloorSeats
          const counts = new Map<string, { total: number; gf: number }>();
          for (const a of run1.assigned) {
            const centre = centres.find((c) => c.id === a.centreId)!;
            if (a.hasScribe) expect(centre.scribeCapable).toBe(true);
            const k = `${a.centreId}:${a.shiftNumber}`;
            const cur = counts.get(k) ?? { total: 0, gf: 0 };
            cur.total += 1;
            if (a.isGroundFloor) cur.gf += 1;
            counts.set(k, cur);
            expect(cur.total).toBeLessThanOrEqual(centre.totalSeats);
            expect(cur.gf).toBeLessThanOrEqual(centre.groundFloorSeats);
          }
        }
      ),
      { numRuns: 50 }
    );
  });

  it('Invariant 4: Repeated scoring of the same sheet & key version never creates duplicate scores', () => {
    fc.assert(
      fc.property(
        fc.array(fc.integer({ min: 0, max: 19 }), { minLength: 5, maxLength: 50 }),
        (sheetIndices) => {
          const repo = new ScoringRepository();
          repo.answerKeys.set('key-v1', {
            id: 'key-v1',
            shiftNumber: 1,
            version: 1,
            isFinal: true,
            questions: [{ qNo: 1, correctOptions: ['A'], isDropped: false }],
            createdAt: new Date().toISOString(),
          });

          for (const idx of sheetIndices) {
            scoreSheetIdempotent(
              {
                answerSheetId: `SHEET-${idx}`,
                candidateId: `CAND-${idx}`,
                shiftNumber: 1,
                responses: { '1': 'A' },
                answerKeyVersionId: 'key-v1',
              },
              repo
            );
          }

          const uniqueSheets = new Set(sheetIndices);
          expect(repo.scores.length).toBe(uniqueSheets.size);
        }
      ),
      { numRuns: 30 }
    );
  });
});
