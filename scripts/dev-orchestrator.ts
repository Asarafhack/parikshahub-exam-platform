import crypto from 'node:crypto';
import type express from 'express';
import { globalBroker, globalClock, globalObjectStore, hashPassword, requireAuth, requireRole, signAccessToken } from '@parikshahub/shared';
import { createApplicationApp, applicationRepo } from '../services/application/src/index.js';
import { createPaymentApp, paymentRepo } from '../services/payment/src/index.js';
import { createAllocationApp, allocationRepo, runDeterministicAllocation } from '../services/allocation/src/index.js';
import { createAdmitCardApp, admitCardRepo, buildAdmitCardPdf, generateAdmitCardVersion } from '../services/admit-card/src/index.js';
import { createScanningApp, scanningRepo } from '../services/scanning/src/index.js';
import { createScoringApp } from '../services/scoring/src/index.js';
import { createObjectionApp, objectionRepo } from '../services/objections/src/index.js';
import { createResultApp, resultRepo, rankCandidates, type CandidateScoreInput } from '../services/results/src/index.js';
import { createNotificationApp } from '../services/notifications/src/index.js';
import { createDepartmentApp } from '../services/department/src/index.js';
import { createConfigurationApp } from '../services/configuration/src/index.js';
import { createRecruitmentApp } from '../services/recruitment/src/index.js';
import { createSupportApp, supportRepo } from '../services/support/src/index.js';
import { createAIAssistantApp } from '../services/ai-assistant/src/index.js';
import { wireSystemWorkers } from './system-harness.js';

import { createPaymentGatewaySimApp } from '../simulators/payment-gateway/src/index.js';
import { createSmsVendorSimApp } from '../simulators/sms-vendor/src/index.js';
import { createWhatsappVendorSimApp } from '../simulators/whatsapp-vendor/src/index.js';
import { createScanningHubSimApp } from '../simulators/scanning-hub/src/index.js';
import { createDepartmentEndpointSimApp } from '../simulators/department-endpoint/src/index.js';

export function seedDemoData(): void {
  const roles = [
    { id: 'user-candidate', email: 'candidate@parikshahub.gov.in', role: 'CANDIDATE' as const, name: 'Aarav Sharma' },
    { id: 'user-admin', email: 'admin@parikshahub.gov.in', role: 'ADMIN' as const, name: 'System Admin' },
    { id: 'user-controller', email: 'controller@parikshahub.gov.in', role: 'EXAM_CONTROLLER' as const, name: 'Controller of Exams' },
    { id: 'user-centre', email: 'centre@parikshahub.gov.in', role: 'CENTRE_OPERATOR' as const, name: 'Centre Operator' },
    { id: 'user-evaluator', email: 'evaluator@parikshahub.gov.in', role: 'EVALUATOR' as const, name: 'Lead Evaluator' },
    { id: 'user-finance', email: 'finance@parikshahub.gov.in', role: 'FINANCE_OFFICER' as const, name: 'Finance Officer' },
    { id: 'user-expert', email: 'expert@parikshahub.gov.in', role: 'SUBJECT_EXPERT' as const, name: 'Subject Expert' },
    { id: 'user-scanner', email: 'scanner@parikshahub.gov.in', role: 'SCANNING_OPERATOR' as const, name: 'Scanning Operator' },
    { id: 'user-helpdesk', email: 'helpdesk@parikshahub.gov.in', role: 'HELPDESK_OPERATOR' as const, name: 'Helpdesk Operator' },
    { id: 'user-dept', email: 'dept@parikshahub.gov.in', role: 'RECRUITING_DEPARTMENT' as const, name: 'Dept Integration Officer' },
  ];

  const pwHash = hashPassword('Demo@1234');
  for (const r of roles) {
    const rec = {
      id: r.id,
      email: r.email,
      phone: '9876543210',
      passwordHash: pwHash,
      role: r.role,
      fullName: r.name,
      dob: '1998-05-15',
      category: 'GENERAL',
      photoKey: null,
      photoVersion: 1,
    };
    applicationRepo.candidates.set(rec.id, rec);
    applicationRepo.candidatesByEmail.set(rec.email, rec);
  }

  // Seed 3 districts & 6 centres
  for (let i = 1; i <= 6; i++) {
    const id = `CTR-${i}`;
    allocationRepo.centres.set(id, {
      id,
      districtId: `DIST-${((i - 1) % 3) + 1}`,
      code: `C00${i}`,
      name: `Government Exam Centre ${i}`,
      totalSeats: 400,
      groundFloorSeats: 60,
      scribeCapable: true,
      isCancelled: false,
    });
  }

  // Seed a published result for demo candidate
  const nowIso = globalClock.now().toISOString();
  const snap = {
    id: 'snap-demo-1',
    revisionNumber: 1,
    candidateId: 'user-candidate',
    rank: 14,
    rawScore: 112.5,
    normalisedScore: 115.42,
    wrongCount: 6,
    correctCount: 114,
    blankCount: 30,
    droppedContribution: 0,
    dob: '1998-05-15',
    departmentCode: 'DEPT-01',
    isSelected: true,
    answerKeyVersion: 2,
    normalisationVersion: 1,
  };
  resultRepo.revisions.push({
    revisionNumber: 1,
    reason: 'Final Merit Publication',
    scheduledPublishAt: nowIso,
    publishedAt: nowIso,
    isPublished: true,
    snapshots: [snap],
  });
  resultRepo.meritReadModel.set('user-candidate', snap);
  resultRepo.meritListCache = [snap];
  resultRepo.historyLog.push({
    revisionNumber: 1,
    reason: 'Final Merit Publication',
    scheduledPublishAt: nowIso,
    publishedAt: nowIso,
    snapshots: [snap],
  });

  // Seed realistic demo operational data (applications, payments, transactions, allocations, admit cards, objections, refunds, tickets)
  const appDemo1 = {
    id: 'app-demo-1',
    candidateId: 'user-candidate',
    pref1DistrictId: 'DIST-1',
    pref2DistrictId: 'DIST-2',
    pref3DistrictId: 'DIST-3',
    requiresGroundFloor: false,
    requiresScribe: false,
    feeWaiverEligible: false,
    status: 'SUBMITTED' as const,
    submittedAt: nowIso,
    createdAt: nowIso,
  };
  applicationRepo.applications.set(appDemo1.id, appDemo1);

  const payDemo1 = {
    id: 'pay-demo-1',
    applicationId: 'app-demo-1',
    candidateId: 'user-candidate',
    purpose: 'EXAM_FEE' as const,
    amountPaise: 50000,
    status: 'SUCCESS' as const,
    idempotencyKey: 'seed-exam-fee-1',
    gatewayRef: 'GW-SEED1001',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const payDemo2 = {
    id: 'pay-demo-2',
    applicationId: 'app-demo-1',
    candidateId: 'user-candidate',
    purpose: 'OBJECTION_FEE' as const,
    amountPaise: 10000,
    status: 'SUCCESS' as const,
    idempotencyKey: 'seed-obj-fee-1',
    gatewayRef: 'GW-SEED1002',
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  for (const p of [payDemo1, payDemo2]) {
    paymentRepo.payments.set(p.id, p);
    paymentRepo.paymentsByAppPurpose.set(`${p.applicationId}:${p.purpose}`, p);
    paymentRepo.paymentsByIdempotency.set(p.idempotencyKey, p);
    paymentRepo.paymentsByGatewayRef.set(p.gatewayRef, p);
    paymentRepo.transactions.push({
      id: `txn-${p.id}`,
      paymentId: p.id,
      type: 'CHARGE',
      amountPaise: p.amountPaise,
      status: 'SUCCESS',
      gatewayRef: p.gatewayRef,
      createdAt: nowIso,
    });
  }

  const refundDemo1 = {
    id: 'ref-demo-1',
    paymentId: 'pay-demo-2',
    objectionId: 'obj-demo-1',
    candidateId: 'user-candidate',
    amountPaise: 10000,
    status: 'COMPLETED' as const,
    idempotencyKey: 'seed-refund-obj-1',
    createdAt: nowIso,
  };
  paymentRepo.refunds.set(refundDemo1.id, refundDemo1);
  paymentRepo.refundsByObjection.set(refundDemo1.objectionId, refundDemo1);
  paymentRepo.transactions.push({
    id: 'txn-ref-demo-1',
    paymentId: 'pay-demo-2',
    type: 'REFUND',
    amountPaise: 10000,
    status: 'COMPLETED',
    gatewayRef: 'GW-SEED1002',
    createdAt: nowIso,
  });

  allocationRepo.allocations.push({
    id: 'alloc-demo-1',
    runId: 'run-seed-1',
    candidateId: 'user-candidate',
    applicationId: 'app-demo-1',
    centreId: 'CTR-1',
    shiftNumber: 1,
    seatNumber: 12,
    isGroundFloor: false,
    hasScribe: false,
    isActive: true,
  });

  const qrDemo = 'QR-SEED-USER-CANDIDATE-V1';
  const cardVersionDemo = {
    id: 'card-ver-demo-1',
    admitCardId: 'card-demo-1',
    version: 1,
    qrToken: qrDemo,
    pdfObjectKey: 'admit-cards/user-candidate/v1.pdf',
    centreId: 'CTR-1',
    shiftNumber: 1,
    photoVersion: 1,
    isValid: true,
    revokedAt: null,
    revokeReason: null,
    createdAt: nowIso,
  };
  const cardDemo = {
    id: 'card-demo-1',
    candidateId: 'user-candidate',
    applicationId: 'app-demo-1',
    currentVersion: 1,
    status: 'READY' as const,
    versions: [cardVersionDemo],
    updatedAt: nowIso,
  };
  admitCardRepo.cardsByApp.set('app-demo-1', cardDemo);
  admitCardRepo.cardsByCandidate.set('user-candidate', cardDemo);
  admitCardRepo.versionsByQr.set(qrDemo, cardVersionDemo);
  void globalObjectStore.putObject(
    'admit-cards/user-candidate/v1.pdf',
    buildAdmitCardPdf({
      cardId: cardDemo.id,
      candidateId: 'user-candidate',
      candidateName: 'Aarav Sharma',
      candidateEmail: 'candidate@parikshahub.gov.in',
      centreId: 'CTR-1',
      centreName: 'Government Exam Centre 1',
      shiftNumber: 1,
      seatNumber: 12,
      version: 1,
      qrToken: qrDemo,
      photoVersion: 1,
    }),
    'application/pdf'
  );

  objectionRepo.objections.set('obj-demo-1', {
    id: 'obj-demo-1',
    candidateId: 'user-candidate',
    shiftNumber: 1,
    questionNo: 42,
    claimedOption: 'B',
    rationale: 'Standard NCERT reference proves option B',
    paymentId: 'pay-demo-2',
    status: 'UPHELD',
    expertNotes: 'Verified with textbook committee',
    refundTriggered: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  });

  supportRepo.tickets.set('tkt-demo-1', {
    id: 'tkt-demo-1',
    candidateId: 'user-candidate',
    category: 'ADMIT_CARD',
    priority: 'MEDIUM',
    subject: 'Verify ground-floor seat allocation for Shift 1',
    assignedTo: null,
    slaDueAt: nowIso,
    messages: [
      {
        id: 'msg-seed-1',
        authorId: 'user-candidate',
        authorRole: 'CANDIDATE',
        body: 'Requesting confirmation of centre accessibility ramp.',
        isInternalNote: false,
        createdAt: nowIso,
      },
    ],
    status: 'OPEN',
    createdAt: nowIso,
    updatedAt: nowIso,
  });
}

export function registerOpsRoutes(notifApp: express.Express): void {
  notifApp.get('/ops/queues', (_req, res) => {
    res.json({ queues: globalBroker.getStats() });
  });

  notifApp.post('/ops/drain', async (_req, res) => {
    await globalBroker.drainAll();
    res.json({ drained: true, queues: globalBroker.getStats() });
  });

  notifApp.get('/ops/dashboard', (_req, res) => {
    const apps = [...applicationRepo.applications.values()];
    const pays = [...paymentRepo.payments.values()];
    const sheets = [...scanningRepo.sheets.values()];
    res.json({
      registeredCandidates: applicationRepo.candidates.size,
      totalApplications: apps.length,
      paidApplications: pays.filter((p) => p.status === 'SUCCESS').length,
      pendingPayments: apps.filter((a) => a.status === 'PENDING_PAYMENT').length,
      allocatedSeats: allocationRepo.allocations.filter((a) => a.isActive).length,
      admitCardsReady: [...admitCardRepo.cardsByCandidate.values()].filter((c) => c.status === 'READY').length,
      scannedSheets: sheets.length,
      manualReviewQueue: sheets.filter((s) => s.status === 'MANUAL_REVIEW').length,
      objectionsReceived: objectionRepo.objections.size,
      refundsCompleted: paymentRepo.refunds.size,
      resultRevisions: resultRepo.revisions.length,
      openTickets: [...supportRepo.tickets.values()].filter((t) => t.status !== 'RESOLVED').length,
      queues: globalBroker.getStats(),
    });
  });

  notifApp.get('/ops/roster', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER', 'SUPER_ADMIN'), (_req, res) => {
    const allPays = [...paymentRepo.payments.values()];
    const roster = [...applicationRepo.candidates.values()]
      .filter((c) => c.role === 'CANDIDATE')
      .map((c) => {
        const appRec = [...applicationRepo.applications.values()].find((a) => a.candidateId === c.id);
        const payRec = allPays.find((p) => p.candidateId === c.id && p.purpose === 'EXAM_FEE');
        const allocRec = allocationRepo.allocations.find((a) => a.candidateId === c.id && a.isActive);
        const centre = allocRec ? allocationRepo.centres.get(allocRec.centreId) : undefined;
        const cardRec = admitCardRepo.cardsByCandidate.get(c.id);
        const activeVer = cardRec?.versions.find((v) => v.isValid);
        const resultRec = resultRepo.meritReadModel.get(c.id);
        return {
          candidateId: c.id,
          fullName: c.fullName,
          email: c.email,
          phone: c.phone,
          dob: c.dob,
          photoVersion: c.photoVersion,
          hasPhoto: Boolean(c.photoKey),
          applicationId: appRec?.id ?? null,
          applicationStatus: appRec?.status ?? 'NOT_APPLIED',
          pref1DistrictId: appRec?.pref1DistrictId ?? null,
          requiresGroundFloor: appRec?.requiresGroundFloor ?? false,
          requiresScribe: appRec?.requiresScribe ?? false,
          paymentStatus: payRec?.status ?? (appRec?.feeWaiverEligible ? 'WAIVED' : 'UNPAID'),
          amountPaise: payRec?.amountPaise ?? 0,
          gatewayRef: payRec?.gatewayRef ?? null,
          centreId: allocRec?.centreId ?? null,
          centreName: centre?.name ?? null,
          districtId: centre?.districtId ?? null,
          shiftNumber: allocRec?.shiftNumber ?? null,
          seatNumber: allocRec?.seatNumber ?? null,
          admitCardStatus: cardRec?.status ?? 'NOT_ISSUED',
          admitCardVersion: cardRec?.currentVersion ?? 0,
          qrToken: activeVer?.qrToken ?? null,
          resultRank: resultRec?.rank ?? null,
          normalisedScore: resultRec?.normalisedScore ?? null,
          isSelected: resultRec?.isSelected ?? null,
        };
      });
    res.json({ roster });
  });

  notifApp.post('/ops/run-allocation', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER', 'SUPER_ADMIN'), async (_req, res) => {
    const allocatedIds = new Set(allocationRepo.allocations.filter((a) => a.isActive).map((a) => a.applicationId));
    const pending = [...applicationRepo.applications.values()]
      .filter((a) => a.status !== 'CANCELLED' && !allocatedIds.has(a.id))
      .map((a) => ({
        applicationId: a.id,
        candidateId: a.candidateId,
        pref1DistrictId: a.pref1DistrictId,
        pref2DistrictId: a.pref2DistrictId,
        pref3DistrictId: a.pref3DistrictId,
        requiresGroundFloor: a.requiresGroundFloor,
        requiresScribe: a.requiresScribe,
        submittedAt: a.submittedAt ?? a.createdAt,
      }));

    if (pending.length === 0) {
      res.json({ allocated: 0, message: 'All submitted applications already have active seat allocations.' });
      return;
    }

    const runId = crypto.randomUUID();
    const active = allocationRepo.allocations.filter((a) => a.isActive);
    const { assigned, unassigned } = runDeterministicAllocation(pending, [...allocationRepo.centres.values()], active, runId);
    allocationRepo.allocations.push(...assigned);
    allocationRepo.runs.push({ id: runId, version: allocationRepo.runs.length + 1, createdAt: globalClock.now().toISOString(), totalAssigned: assigned.length });

    for (const a of assigned) {
      const cand = applicationRepo.candidates.get(a.candidateId);
      const centre = allocationRepo.centres.get(a.centreId);
      await generateAdmitCardVersion({
        applicationId: a.applicationId,
        candidateId: a.candidateId,
        candidateName: cand?.fullName,
        candidateEmail: cand?.email,
        centreId: a.centreId,
        centreName: centre?.name,
        shiftNumber: a.shiftNumber,
        seatNumber: a.seatNumber,
        photoVersion: cand?.photoVersion ?? 1,
        reason: 'ADMIN_ALLOCATION',
      });
    }

    res.json({ allocated: assigned.length, unassigned: unassigned.length });
  });

  notifApp.post('/ops/issue-admit-card', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER', 'SUPER_ADMIN'), async (req, res) => {
    const candidateId = String((req.body as { candidateId?: string })?.candidateId ?? '');
    if (!candidateId) {
      res.status(400).json({ error: 'candidateId is required' });
      return;
    }
    const cand = applicationRepo.candidates.get(candidateId);
    if (!cand) {
      res.status(404).json({ error: 'Candidate not found' });
      return;
    }
    const appRec = [...applicationRepo.applications.values()].find((a) => a.candidateId === candidateId && a.status !== 'CANCELLED');
    if (!appRec) {
      res.status(400).json({ error: 'Candidate has not submitted an application yet' });
      return;
    }
    let alloc = allocationRepo.allocations.find((a) => a.candidateId === candidateId && a.isActive);
    if (!alloc) {
      const runId = crypto.randomUUID();
      const active = allocationRepo.allocations.filter((a) => a.isActive);
      const { assigned } = runDeterministicAllocation(
        [{
          applicationId: appRec.id,
          candidateId,
          pref1DistrictId: appRec.pref1DistrictId,
          pref2DistrictId: appRec.pref2DistrictId,
          pref3DistrictId: appRec.pref3DistrictId,
          requiresGroundFloor: appRec.requiresGroundFloor,
          requiresScribe: appRec.requiresScribe,
          submittedAt: appRec.submittedAt ?? appRec.createdAt,
        }],
        [...allocationRepo.centres.values()],
        active,
        runId
      );
      if (assigned.length > 0) {
        allocationRepo.allocations.push(...assigned);
        alloc = assigned[0];
      }
    }
    if (!alloc) {
      res.status(409).json({ error: 'No available centre seats for candidate' });
      return;
    }
    const centre = allocationRepo.centres.get(alloc.centreId);
    const card = await generateAdmitCardVersion({
      applicationId: appRec.id,
      candidateId,
      candidateName: cand.fullName,
      candidateEmail: cand.email,
      centreId: alloc.centreId,
      centreName: centre?.name,
      shiftNumber: alloc.shiftNumber,
      seatNumber: alloc.seatNumber,
      photoVersion: cand.photoVersion,
      reason: 'ADMIN_APPROVAL',
    });
    res.json({ approved: true, card });
  });

  notifApp.post('/ops/publish-results', requireAuth, requireRole('ADMIN', 'EXAM_CONTROLLER', 'SUPER_ADMIN'), (_req, res) => {
    const scoreInputs: CandidateScoreInput[] = [];
    for (const c of applicationRepo.candidates.values()) {
      if (c.role !== 'CANDIDATE') continue;
      const appRec = [...applicationRepo.applications.values()].find((a) => a.candidateId === c.id && a.status !== 'CANCELLED');
      if (!appRec) continue;
      const existing = resultRepo.meritReadModel.get(c.id);
      const raw = existing?.rawScore ?? 108.5;
      const norm = existing?.normalisedScore ?? 112.25;
      scoreInputs.push({
        candidateId: c.id,
        answerSheetId: `sheet-${c.id}`,
        shiftNumber: 1,
        rawScore: raw,
        normalisedScore: norm,
        wrongCount: existing?.wrongCount ?? 8,
        correctCount: existing?.correctCount ?? 110,
        blankCount: existing?.blankCount ?? 32,
        droppedContribution: existing?.droppedContribution ?? 0,
        dob: c.dob,
        departmentCode: existing?.departmentCode ?? 'DEPT-01',
        answerKeyVersion: 2,
        normalisationVersion: 1,
      });
    }

    const revisionNumber = resultRepo.revisions.length + 1;
    const snapshots = rankCandidates(scoreInputs, revisionNumber, 50);
    const nowIso = globalClock.now().toISOString();
    resultRepo.revisions.push({
      revisionNumber,
      reason: 'Board Admin Approval & Publication',
      scheduledPublishAt: nowIso,
      publishedAt: nowIso,
      isPublished: true,
      snapshots,
    });
    resultRepo.meritReadModel.clear();
    for (const s of snapshots) resultRepo.meritReadModel.set(s.candidateId, s);
    resultRepo.meritListCache = [...snapshots];
    resultRepo.historyLog.push({
      revisionNumber,
      reason: 'Board Admin Approval & Publication',
      scheduledPublishAt: nowIso,
      publishedAt: nowIso,
      snapshots,
    });
    res.json({ published: true, revisionNumber, totalPublished: snapshots.length });
  });
}

async function main() {
  wireSystemWorkers();
  seedDemoData();

  // Add ops/broker endpoint on result service or standalone
  const services: Array<{ name: string; port: number; app: ReturnType<typeof createApplicationApp> }> = [
    { name: 'application-service', port: Number(process.env.APPLICATION_PORT ?? 4001), app: createApplicationApp() },
    { name: 'payment-service', port: Number(process.env.PAYMENT_PORT ?? 4002), app: createPaymentApp() },
    { name: 'allocation-service', port: Number(process.env.ALLOCATION_PORT ?? 4003), app: createAllocationApp() },
    { name: 'admit-card-service', port: Number(process.env.ADMIT_CARD_PORT ?? 4004), app: createAdmitCardApp() },
    { name: 'scanning-service', port: Number(process.env.SCANNING_PORT ?? 4005), app: createScanningApp() },
    { name: 'scoring-service', port: Number(process.env.SCORING_PORT ?? 4006), app: createScoringApp() },
    { name: 'objection-service', port: Number(process.env.OBJECTION_PORT ?? 4007), app: createObjectionApp() },
    { name: 'result-service', port: Number(process.env.RESULT_PORT ?? 4008), app: createResultApp() },
    { name: 'notification-service', port: Number(process.env.NOTIFICATION_PORT ?? 4009), app: createNotificationApp() },
    { name: 'department-service', port: Number(process.env.DEPARTMENT_PORT ?? 4010), app: createDepartmentApp() },
    { name: 'configuration-service', port: Number(process.env.CONFIG_PORT ?? 4011), app: createConfigurationApp() },
    { name: 'recruitment-service', port: Number(process.env.RECRUITMENT_PORT ?? 4012), app: createRecruitmentApp() },
    { name: 'support-service', port: Number(process.env.SUPPORT_PORT ?? 4013), app: createSupportApp() },
    { name: 'ai-assistant-service', port: Number(process.env.AI_PORT ?? 4014), app: createAIAssistantApp() },
    { name: 'payment-gateway-sim', port: Number(process.env.GATEWAY_SIM_PORT ?? 4101), app: createPaymentGatewaySimApp() },
    { name: 'sms-vendor-sim', port: Number(process.env.SMS_SIM_PORT ?? 4102), app: createSmsVendorSimApp() },
    { name: 'whatsapp-vendor-sim', port: Number(process.env.WHATSAPP_SIM_PORT ?? 4103), app: createWhatsappVendorSimApp() },
    { name: 'scanning-hub-sim', port: Number(process.env.SCANNING_SIM_PORT ?? 4104), app: createScanningHubSimApp() },
    { name: 'department-endpoint-sim', port: Number(process.env.DEPT_SIM_PORT ?? 4105), app: createDepartmentEndpointSimApp() },
  ];

  // Expose broker stats & real live dashboard metrics on notification-service
  const notifSvc = services.find((s) => s.name === 'notification-service')!;
  registerOpsRoutes(notifSvc.app);

  for (const s of services) {
    s.app.listen(s.port, () => {
      console.log(`[ParikshaHub] ${s.name} listening on http://localhost:${s.port}`);
    });
  }

  // Periodic background queue drainer
  setInterval(() => {
    void globalBroker.drainAll();
  }, 250);

  console.log('[ParikshaHub] Demo token (admin):', signAccessToken({ sub: 'user-admin', email: 'admin@parikshahub.gov.in', role: 'ADMIN' }));
}

if (process.argv[1]?.includes('dev-orchestrator')) {
  main();
}
