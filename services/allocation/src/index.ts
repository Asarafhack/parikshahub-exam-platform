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

export interface CentreRecord {
  id: string;
  districtId: string;
  code: string;
  name: string;
  totalSeats: number; // 200..1200
  groundFloorSeats: number;
  scribeCapable: boolean;
  isCancelled: boolean;
}

export interface AllocatableApplicant {
  applicationId: string;
  candidateId: string;
  pref1DistrictId: string;
  pref2DistrictId: string;
  pref3DistrictId: string;
  requiresGroundFloor: boolean;
  requiresScribe: boolean;
  submittedAt: string;
}

export interface SeatAllocationRecord {
  id: string;
  runId: string;
  applicationId: string;
  candidateId: string;
  centreId: string;
  shiftNumber: 1 | 2 | 3;
  seatNumber: number;
  isGroundFloor: boolean;
  hasScribe: boolean;
  isActive: boolean;
}

export class AllocationRepository {
  centres = new Map<string, CentreRecord>();
  allocations: SeatAllocationRecord[] = [];
  runs: { id: string; version: number; createdAt: string; totalAssigned: number }[] = [];

  reset(): void {
    this.centres.clear();
    this.allocations = [];
    this.runs = [];
  }
}

export const allocationRepo = new AllocationRepository();

/**
 * Deterministic allocation algorithm:
 * 1. Sort applicants by submittedAt ASC, then applicationId ASC (stable tie-breaker).
 * 2. For each applicant, check preferences 1 -> 2 -> 3, then any remaining centre if needed.
 * 3. Across shifts 1 -> 2 -> 3 and centres sorted by code ASC:
 *    - Skip cancelled centres.
 *    - Enforce scribeCapable if applicant requiresScribe.
 *    - Enforce groundFloorSeats capacity if applicant requiresGroundFloor.
 *    - Enforce totalSeats capacity per (centre, shift).
 * 4. Guarantees Invariant 2 (no overfill) and Invariant 3 (1 seat per candidate, deterministic).
 */
export function runDeterministicAllocation(
  applicants: AllocatableApplicant[],
  centres: CentreRecord[],
  existingActive: SeatAllocationRecord[] = [],
  runId = crypto.randomUUID()
): { assigned: SeatAllocationRecord[]; unassigned: AllocatableApplicant[] } {
  // Track occupied seats per (centreId, shiftNumber)
  const usedTotal = new Map<string, number>();
  const usedGround = new Map<string, number>();
  const alreadyAllocated = new Set<string>();

  for (const a of existingActive) {
    if (!a.isActive) continue;
    alreadyAllocated.add(a.applicationId);
    const key = `${a.centreId}:${a.shiftNumber}`;
    usedTotal.set(key, (usedTotal.get(key) ?? 0) + 1);
    if (a.isGroundFloor) {
      usedGround.set(key, (usedGround.get(key) ?? 0) + 1);
    }
  }

  const sortedApplicants = [...applicants]
    .filter((a) => !alreadyAllocated.has(a.applicationId))
    .sort((a, b) => a.submittedAt.localeCompare(b.submittedAt) || a.applicationId.localeCompare(b.applicationId));

  const sortedCentres = [...centres]
    .filter((c) => !c.isCancelled)
    .sort((a, b) => a.code.localeCompare(b.code));

  const assigned: SeatAllocationRecord[] = [];
  const unassigned: AllocatableApplicant[] = [];

  for (const app of sortedApplicants) {
    const prefs = [app.pref1DistrictId, app.pref2DistrictId, app.pref3DistrictId];
    let placed: SeatAllocationRecord | null = null;

    // Try preferred districts in order, then fallback to any non-cancelled centre
    const candidateCentreGroups: CentreRecord[][] = [
      ...prefs.map((d) => sortedCentres.filter((c) => c.districtId === d)),
      sortedCentres,
    ];

    outer: for (const group of candidateCentreGroups) {
      for (const centre of group) {
        if (app.requiresScribe && !centre.scribeCapable) continue;
        for (const shift of [1, 2, 3] as const) {
          const key = `${centre.id}:${shift}`;
          const totalUsed = usedTotal.get(key) ?? 0;
          const groundUsed = usedGround.get(key) ?? 0;

          if (totalUsed >= centre.totalSeats) continue;
          if (app.requiresGroundFloor && groundUsed >= centre.groundFloorSeats) continue;

          const seatNumber = totalUsed + 1;
          usedTotal.set(key, seatNumber);
          if (app.requiresGroundFloor) {
            usedGround.set(key, groundUsed + 1);
          }

          placed = {
            id: crypto.randomUUID(),
            runId,
            applicationId: app.applicationId,
            candidateId: app.candidateId,
            centreId: centre.id,
            shiftNumber: shift,
            seatNumber,
            isGroundFloor: app.requiresGroundFloor,
            hasScribe: app.requiresScribe,
            isActive: true,
          };
          break outer;
        }
      }
    }

    if (placed) {
      assigned.push(placed);
    } else {
      unassigned.push(app);
    }
  }

  return { assigned, unassigned };
}

const CentreSchema = z.object({
  id: z.string().optional(),
  districtId: z.string().min(1),
  code: z.string().min(1),
  name: z.string().min(1),
  totalSeats: z.number().int().min(1).max(1200),
  groundFloorSeats: z.number().int().min(0),
  scribeCapable: z.boolean().default(true),
});

const RunAllocationSchema = z.object({
  applicants: z.array(
    z.object({
      applicationId: z.string(),
      candidateId: z.string(),
      pref1DistrictId: z.string(),
      pref2DistrictId: z.string(),
      pref3DistrictId: z.string(),
      requiresGroundFloor: z.boolean(),
      requiresScribe: z.boolean(),
      submittedAt: z.string(),
    })
  ),
});

export function createAllocationApp(
  repo: AllocationRepository = allocationRepo,
  outbox: OutboxStore = globalOutbox,
  broker: DurableBroker = globalBroker
) {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '10mb' }));
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'allocation-service' });
  });

  app.post('/centres', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER'), validateBody(CentreSchema), (req, res) => {
    const body = req.body as z.infer<typeof CentreSchema>;
    const centre: CentreRecord = {
      id: body.id ?? crypto.randomUUID(),
      districtId: body.districtId,
      code: body.code,
      name: body.name,
      totalSeats: body.totalSeats,
      groundFloorSeats: body.groundFloorSeats,
      scribeCapable: body.scribeCapable,
      isCancelled: false,
    };
    repo.centres.set(centre.id, centre);
    res.status(201).json(centre);
  });

  app.get('/centres', (_req, res) => {
    res.json({ centres: [...repo.centres.values()] });
  });

  app.post('/allocations/run', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER'), validateBody(RunAllocationSchema), async (req: AuthenticatedRequest, res) => {
    const { applicants } = req.body as z.infer<typeof RunAllocationSchema>;
    const runId = crypto.randomUUID();
    const active = repo.allocations.filter((a) => a.isActive);
    const { assigned, unassigned } = runDeterministicAllocation(applicants, [...repo.centres.values()], active, runId);

    repo.allocations.push(...assigned);
    const version = repo.runs.length + 1;
    repo.runs.push({ id: runId, version, createdAt: globalClock.now().toISOString(), totalAssigned: assigned.length });

    for (const a of assigned) {
      outbox.record(
        'CandidateAllocation',
        a.id,
        QUEUES.ADMIT_CARD_JOBS,
        'AdmitCardRequested',
        {
          applicationId: a.applicationId,
          candidateId: a.candidateId,
          centreId: a.centreId,
          shiftNumber: a.shiftNumber,
          photoVersion: 1,
          reason: 'INITIAL_ALLOCATION',
        },
        { eventVersion: 1, correlationId: req.correlationId, priority: 1 }
      );
    }
    await outbox.flush(broker);

    res.json({ runId, version, assignedCount: assigned.length, unassignedCount: unassigned.length, assigned });
  });

  // Scenario 3: Cancel centre & reallocate ONLY affected candidates without disturbing others
  app.post('/centres/:id/cancel', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER'), async (req: AuthenticatedRequest, res) => {
    const centreId = String(req.params.id);
    const centre = repo.centres.get(centreId);
    if (!centre) {
      res.status(404).json({ error: 'Centre not found' });
      return;
    }
    centre.isCancelled = true;

    const affected = repo.allocations.filter((a) => a.centreId === centreId && a.isActive);
    for (const a of affected) {
      a.isActive = false;
    }

    // Reconstruct applicants to reallocate ONLY affected candidates
    const affectedApplicants: AllocatableApplicant[] = (req.body?.applicants as AllocatableApplicant[] | undefined) ??
      affected.map((a) => ({
        applicationId: a.applicationId,
        candidateId: a.candidateId,
        pref1DistrictId: centre.districtId,
        pref2DistrictId: centre.districtId,
        pref3DistrictId: centre.districtId,
        requiresGroundFloor: a.isGroundFloor,
        requiresScribe: a.hasScribe,
        submittedAt: globalClock.now().toISOString(),
      }));

    const runId = crypto.randomUUID();
    const stillActive = repo.allocations.filter((a) => a.isActive);
    const { assigned, unassigned } = runDeterministicAllocation(
      affectedApplicants,
      [...repo.centres.values()],
      stillActive,
      runId
    );
    repo.allocations.push(...assigned);

    for (const a of assigned) {
      outbox.record(
        'CandidateAllocation',
        a.id,
        QUEUES.ADMIT_CARD_JOBS,
        'AdmitCardRequested',
        {
          applicationId: a.applicationId,
          candidateId: a.candidateId,
          centreId: a.centreId,
          shiftNumber: a.shiftNumber,
          photoVersion: 1,
          reason: 'CENTRE_REALLOCATION',
        },
        { eventVersion: 1, correlationId: req.correlationId, priority: 10 }
      );
      outbox.record(
        'Notification',
        a.candidateId,
        QUEUES.NOTIFICATION_JOBS,
        'CentreReallocated',
        {
          candidateId: a.candidateId,
          newCentreId: a.centreId,
          shiftNumber: a.shiftNumber,
          seatNumber: a.seatNumber,
        },
        { eventVersion: 1, correlationId: req.correlationId, priority: 8 }
      );
    }
    await outbox.flush(broker);

    res.json({
      cancelledCentreId: centreId,
      affectedCount: affected.length,
      reallocatedCount: assigned.length,
      unassignedCount: unassigned.length,
      reallocated: assigned,
    });
  });

  app.get('/allocations/candidate/:candidateId', requireAuth, (req: AuthenticatedRequest, res) => {
    const cid = String(req.params.candidateId);
    if (req.user!.role === 'CANDIDATE' && req.user!.sub !== cid) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const active = repo.allocations.find((a) => a.candidateId === cid && a.isActive);
    if (!active) {
      res.status(404).json({ error: 'No active allocation found' });
      return;
    }
    res.json(active);
  });

  app.use(errorHandler);
  return app;
}
