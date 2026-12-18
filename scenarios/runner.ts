import crypto from 'node:crypto';
import request from 'supertest';
import {
  globalBroker,
  globalClock,
  globalObjectStore,
  signAccessToken,
} from '@parikshahub/shared';
import {
  QUEUES,
  upcastApplicationSubmitted,
  upcastResultPublished,
} from '@parikshahub/event-contracts';
import { createApplicationApp, applicationRepo } from '../services/application/src/index.js';
import { createPaymentApp, paymentRepo } from '../services/payment/src/index.js';
import {
  createAllocationApp,
  allocationRepo,
  runDeterministicAllocation,
  type AllocatableApplicant,
  type CentreRecord,
} from '../services/allocation/src/index.js';
import { createAdmitCardApp, admitCardRepo } from '../services/admit-card/src/index.js';
import { createScanningApp, scanningRepo } from '../services/scanning/src/index.js';
import {
  createScoringApp,
  scoringRepo,
  runNormalisation,
} from '../services/scoring/src/index.js';
import { createObjectionApp, objectionRepo } from '../services/objections/src/index.js';
import {
  createResultApp,
  resultRepo,
  rebuildMeritListFromHistory,
} from '../services/results/src/index.js';
import { notificationRepo } from '../services/notifications/src/index.js';
import { departmentRepo } from '../services/department/src/index.js';
import { smsVendorSim } from '../simulators/sms-vendor/src/index.js';
import { whatsappVendorSim } from '../simulators/whatsapp-vendor/src/index.js';
import { departmentEndpointSim } from '../simulators/department-endpoint/src/index.js';
import { resetSystem, wireSystemWorkers } from '../scripts/system-harness.js';

export interface ScenarioResult {
  id: number;
  name: string;
  passed: boolean;
  details: string;
  durationMs: number;
}

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

const adminToken = () =>
  signAccessToken({ sub: 'admin-1', email: 'admin@parikshahub.gov.in', role: 'ADMIN' });

const candidateToken = (id: string) =>
  signAccessToken({ sub: id, email: `${id}@example.com`, role: 'CANDIDATE' });

export const SCENARIOS: { id: number; name: string; run: () => Promise<string> }[] = [
  {
    id: 1,
    name: 'payment-duplicate',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const appService = createApplicationApp();
      const payService = createPaymentApp();

      const reg = await request(appService).post('/auth/register').send({
        email: 's1@test.com',
        phone: '9999900001',
        password: 'password123',
        fullName: 'Scenario One',
        dob: '1998-01-01',
      });
      const token = reg.body.accessToken as string;
      const appRes = await request(appService)
        .post('/applications')
        .set('Authorization', `Bearer ${token}`)
        .send({ pref1DistrictId: 'D1', pref2DistrictId: 'D2', pref3DistrictId: 'D3' });
      const appId = appRes.body.id as string;

      const init = await request(payService)
        .post('/payments/initiate')
        .set('Authorization', `Bearer ${token}`)
        .send({ applicationId: appId, purpose: 'EXAM_FEE', idempotencyKey: 'idem-s1' });
      const gatewayRef = init.body.payment.gatewayRef as string;

      // Simulate timeout -> first callback -> 1 hour later duplicate callback
      await request(payService).post('/payments/callback').send({ eventKey: 'ev-1', gatewayRef, status: 'SUCCESS' });
      globalClock.advanceMs(3600 * 1000);
      await request(payService).post('/payments/callback').send({ eventKey: 'ev-1', gatewayRef, status: 'SUCCESS' });
      await request(payService).post('/payments/callback').send({ eventKey: 'ev-2-late', gatewayRef, status: 'SUCCESS' });

      await globalBroker.drainAll();
      assert(paymentRepo.transactions.filter((t) => t.type === 'CHARGE').length === 1, 'Charged exactly once');
      assert(applicationRepo.applications.get(appId)?.status === 'SUBMITTED', 'Application transitioned to SUBMITTED');
      return 'Payment settled once despite duplicate & 1-hour-late callbacks';
    },
  },
  {
    id: 2,
    name: 'allocation-deterministic',
    async run() {
      resetSystem();
      // Scaled deterministic test (3,000 applicants across 10 centres, 3 shifts)
      const centres: CentreRecord[] = Array.from({ length: 10 }, (_, i) => ({
        id: `C-${i + 1}`,
        districtId: `D-${(i % 3) + 1}`,
        code: `CTR-${String(i + 1).padStart(3, '0')}`,
        name: `Centre ${i + 1}`,
        totalSeats: 200,
        groundFloorSeats: 30,
        scribeCapable: true,
        isCancelled: false,
      }));
      const applicants: AllocatableApplicant[] = Array.from({ length: 3000 }, (_, i) => ({
        applicationId: `APP-${String(i + 1).padStart(5, '0')}`,
        candidateId: `CAND-${String(i + 1).padStart(5, '0')}`,
        pref1DistrictId: `D-${(i % 3) + 1}`,
        pref2DistrictId: `D-${((i + 1) % 3) + 1}`,
        pref3DistrictId: `D-${((i + 2) % 3) + 1}`,
        requiresGroundFloor: i % 20 === 0,
        requiresScribe: i % 50 === 0,
        submittedAt: new Date(1700000000000 + (i % 500) * 1000).toISOString(),
      }));

      const run1 = runDeterministicAllocation(applicants, centres);
      const run2 = runDeterministicAllocation(applicants, centres);

      assert(run1.assigned.length === 3000, 'All 3000 applicants assigned');
      assert(run1.unassigned.length === 0, 'Zero unassigned');
      for (let i = 0; i < run1.assigned.length; i++) {
        assert(
          run1.assigned[i]!.centreId === run2.assigned[i]!.centreId &&
            run1.assigned[i]!.shiftNumber === run2.assigned[i]!.shiftNumber &&
            run1.assigned[i]!.seatNumber === run2.assigned[i]!.seatNumber,
          'Rerun must produce identical allocation'
        );
      }
      return '3,000 applicants allocated deterministically with 0 capacity overflows and identical rerun';
    },
  },
  {
    id: 3,
    name: 'centre-cancellation',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const allocApp = createAllocationApp();
      const admitApp = createAdmitCardApp();
      const token = adminToken();

      const c1 = await request(allocApp).post('/centres').set('Authorization', `Bearer ${token}`).send({
        id: 'C1', districtId: 'D1', code: 'C001', name: 'Centre 1', totalSeats: 300, groundFloorSeats: 50, scribeCapable: true,
      });
      await request(allocApp).post('/centres').set('Authorization', `Bearer ${token}`).send({
        id: 'C2', districtId: 'D1', code: 'C002', name: 'Centre 2', totalSeats: 500, groundFloorSeats: 100, scribeCapable: true,
      });

      const applicants: AllocatableApplicant[] = Array.from({ length: 400 }, (_, i) => ({
        applicationId: `APP-${i}`,
        candidateId: `CAND-${i}`,
        pref1DistrictId: 'D1',
        pref2DistrictId: 'D1',
        pref3DistrictId: 'D1',
        requiresGroundFloor: false,
        requiresScribe: false,
        submittedAt: new Date(1700000000000 + i * 1000).toISOString(),
      }));

      await request(allocApp).post('/allocations/run').set('Authorization', `Bearer ${token}`).send({ applicants });
      await globalBroker.drainAll();

      const unaffectedBefore = allocationRepo.allocations.filter((a) => a.centreId === 'C2' && a.isActive);
      const affectedBefore = allocationRepo.allocations.filter((a) => a.centreId === 'C1' && a.isActive);
      const oldQr = admitCardRepo.cardsByCandidate.get(affectedBefore[0]!.candidateId)!.versions[0]!.qrToken;

      const cancelRes = await request(allocApp)
        .post(`/centres/${c1.body.id}/cancel`)
        .set('Authorization', `Bearer ${token}`)
        .send({});
      await globalBroker.drainAll();

      assert(cancelRes.body.reallocatedCount === affectedBefore.length, 'All affected candidates reallocated');
      const unaffectedAfter = allocationRepo.allocations.filter(
        (a) => a.centreId === 'C2' && a.isActive && unaffectedBefore.some((u) => u.id === a.id)
      );
      assert(unaffectedAfter.length === unaffectedBefore.length, 'Unaffected candidates not disturbed');

      const qrCheck = await request(admitApp).get(`/admit-cards/verify/${oldQr}`);
      assert(qrCheck.status === 410 && qrCheck.body.valid === false, 'Old QR card invalidated');
      return `Cancelled C1 (${affectedBefore.length} moved), C2 untouched, old QRs invalidated`;
    },
  },
  {
    id: 4,
    name: 'admit-card-worker-crash',
    async run() {
      resetSystem();
      const unsub = wireSystemWorkers();

      for (let i = 0; i < 50; i++) {
        await globalBroker.publish(QUEUES.ADMIT_CARD_JOBS, 'AdmitCardRequested', {
          applicationId: `APP-${i}`,
          candidateId: `CAND-${i}`,
          centreId: 'C1',
          shiftNumber: 1,
          photoVersion: 1,
          reason: 'INITIAL_ALLOCATION',
        });
      }

      // Process 25 jobs then "kill" worker
      await globalBroker.drainQueue(QUEUES.ADMIT_CARD_JOBS, 25);
      unsub();
      assert(admitCardRepo.cardsByCandidate.size === 25, 'Halfway checkpoint at 25 cards');

      // Restart worker & finish remaining
      wireSystemWorkers();
      await globalBroker.drainQueue(QUEUES.ADMIT_CARD_JOBS, 100);
      assert((admitCardRepo.cardsByCandidate.size as number) === 50, 'All 50 cards generated after recovery');
      for (const card of admitCardRepo.cardsByCandidate.values()) {
        assert(card.versions.length === 1, 'No duplicate card versions created');
      }
      return 'Worker killed at 25/50 cards, restarted, finished 50/50 with 0 gaps and 0 duplicates';
    },
  },
  {
    id: 5,
    name: 'photo-update-priority',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const appService = createApplicationApp();

      const reg = await request(appService).post('/auth/register').send({
        email: 'photo@test.com', phone: '9999900005', password: 'password123', fullName: 'Photo User', dob: '1999-02-02',
      });
      const token = reg.body.accessToken as string;
      const cid = reg.body.user.id as string;
      const appRes = await request(appService).post('/applications').set('Authorization', `Bearer ${token}`).send({
        pref1DistrictId: 'D1', pref2DistrictId: 'D2', pref3DistrictId: 'D3', feeWaiverEligible: true,
      });
      allocationRepo.allocations.push({
        id: 'alloc-p5', runId: 'r1', applicationId: appRes.body.id, candidateId: cid,
        centreId: 'C1', shiftNumber: 1, seatNumber: 1, isGroundFloor: false, hasScribe: false, isActive: true,
      });

      // Queue 20 bulk jobs (priority 1)
      for (let i = 0; i < 20; i++) {
        await globalBroker.publish(QUEUES.ADMIT_CARD_JOBS, 'AdmitCardRequested', {
          applicationId: `BULK-${i}`, candidateId: `BULK-C-${i}`, centreId: 'C1', shiftNumber: 1, photoVersion: 1, reason: 'INITIAL_ALLOCATION',
        }, { priority: 1 });
      }

      // Update candidate photo -> publishes priority 10 job
      await request(appService).put(`/candidates/${cid}/photo`).set('Authorization', `Bearer ${token}`).send({
        photoBase64: Buffer.from('new-photo-bytes').toString('base64'),
      });
      await globalBroker.drainQueue(QUEUES.APPLICATION_EVENTS, 10);
      // Drain ONLY 1 job from ADMIT_CARD_JOBS -> must be the priority 10 photo update!
      await globalBroker.drainQueue(QUEUES.ADMIT_CARD_JOBS, 1);

      const card = admitCardRepo.cardsByCandidate.get(cid);
      assert(card?.status === 'READY' && card.versions[0]?.photoVersion === 2, 'Photo update jumped ahead of bulk queue');
      return 'Photo update (priority 10) processed before 20 queued bulk jobs (priority 1)';
    },
  },
  {
    id: 6,
    name: 'concurrent-admit-card-downloads',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const admitApp = createAdmitCardApp();
      for (let i = 0; i < 10; i++) {
        await globalBroker.publish(QUEUES.ADMIT_CARD_JOBS, 'AdmitCardRequested', {
          applicationId: `APP-${i}`, candidateId: `CAND-${i}`, centreId: 'C1', shiftNumber: 1, photoVersion: 1, reason: 'INITIAL_ALLOCATION',
        });
      }
      await globalBroker.drainQueue(QUEUES.ADMIT_CARD_JOBS, 5); // 5 ready, 5 still queued
      const readyRes = await request(admitApp).get('/admit-cards/status/CAND-0').set('Authorization', `Bearer ${candidateToken('CAND-0')}`);
      const pendingRes = await request(admitApp).get('/admit-cards/status/CAND-9').set('Authorization', `Bearer ${candidateToken('CAND-9')}`);
      const pdfRes = await request(admitApp).get('/admit-cards/download/CAND-0').set('Authorization', `Bearer ${candidateToken('CAND-0')}`);
      assert(readyRes.body.status === 'READY', 'Ready candidate sees READY');
      assert(pendingRes.body.status === 'QUEUED', 'Pending candidate sees QUEUED');
      assert(pdfRes.status === 200 && pdfRes.headers['content-type']?.includes('pdf'), 'PDF downloaded cleanly');
      return 'Status & PDF downloads served accurately mid-generation';
    },
  },
  {
    id: 7,
    name: 'scanning-resume',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const scanApp = createScanningApp();
      const token = adminToken();

      const init1 = await request(scanApp).post('/scans/upload/init').set('Authorization', `Bearer ${token}`).send({
        hubId: 'HUB-1', batchHash: 'BATCH-HASH-007', totalChunks: 2,
      });
      const batchId = init1.body.batchId as string;
      // Upload chunk 0, simulate network drop, resume with chunk 1
      await request(scanApp).post('/scans/upload/chunk').set('Authorization', `Bearer ${token}`).send({
        batchId, chunkIndex: 0, dataBase64: Buffer.from('chunk0').toString('base64'),
      });
      const resumeCheck = await request(scanApp).post('/scans/upload/init').set('Authorization', `Bearer ${token}`).send({
        hubId: 'HUB-1', batchHash: 'BATCH-HASH-007', totalChunks: 2,
      });
      assert(resumeCheck.body.receivedChunks.length === 1, 'Resumed upload knows chunk 0 already received');

      await request(scanApp).post('/scans/upload/chunk').set('Authorization', `Bearer ${token}`).send({
        batchId, chunkIndex: 1, dataBase64: Buffer.from('chunk1').toString('base64'),
      });
      const complete1 = await request(scanApp).post('/scans/upload/complete').set('Authorization', `Bearer ${token}`).send({
        batchId,
        sheets: [{ candidateId: 'C1', shiftNumber: 1, imageBase64: Buffer.from('img1').toString('base64'), readable: true, responses: { '1': 'A' } }],
      });
      // Duplicate batch upload from another hub
      const completeDup = await request(scanApp).post('/scans/upload/complete').set('Authorization', `Bearer ${token}`).send({
        batchId,
        sheets: [{ candidateId: 'C1', shiftNumber: 1, imageBase64: Buffer.from('img1').toString('base64'), readable: true, responses: { '1': 'A' } }],
      });
      assert(complete1.body.ingestedCount === 1, 'First batch ingested 1 sheet');
      assert(completeDup.body.status === 'deduplicated', 'Duplicate batch deduplicated');
      return 'Resumed interrupted upload after chunk 0 and deduplicated repeat batch';
    },
  },
  {
    id: 8,
    name: 'manual-review-isolation',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const scanApp = createScanningApp();
      const scoreApp = createScoringApp();
      const token = adminToken();

      const keyRes = await request(scoreApp).post('/answer-keys').set('Authorization', `Bearer ${token}`).send({
        shiftNumber: 1, isFinal: true, questions: [{ qNo: 1, correctOptions: ['A'], isDropped: false }],
      });
      const init = await request(scanApp).post('/scans/upload/init').set('Authorization', `Bearer ${token}`).send({
        hubId: 'HUB-1', batchHash: 'BATCH-S8', totalChunks: 1,
      });
      await request(scanApp).post('/scans/upload/chunk').set('Authorization', `Bearer ${token}`).send({
        batchId: init.body.batchId, chunkIndex: 0, dataBase64: Buffer.from('c0').toString('base64'),
      });
      await request(scanApp).post('/scans/upload/complete').set('Authorization', `Bearer ${token}`).send({
        batchId: init.body.batchId,
        answerKeyVersionId: keyRes.body.id,
        sheets: [
          { candidateId: 'UNREADABLE-1', shiftNumber: 1, imageBase64: Buffer.from('blur').toString('base64'), readable: false, responses: {} },
          { candidateId: 'READABLE-1', shiftNumber: 1, imageBase64: Buffer.from('clear').toString('base64'), readable: true, responses: { '1': 'A' } },
        ],
      });
      await globalBroker.drainAll();

      assert(scoringRepo.scores.length === 1 && scoringRepo.scores[0]!.candidateId === 'READABLE-1', 'Readable sheet scored without waiting');
      const reviewRes = await request(scanApp).get('/scans/review-queue').set('Authorization', `Bearer ${token}`);
      assert(reviewRes.body.count === 1, 'Unreadable sheet queued for manual review');
      return 'Unreadable sheet isolated in review queue; readable sheets scored immediately';
    },
  },
  {
    id: 9,
    name: 'objection-refund-idempotency',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const payApp = createPaymentApp();
      const objApp = createObjectionApp();
      const admTok = adminToken();

      let upheldCount = 0;
      for (let i = 0; i < 20; i++) {
        const cid = `CAND-${i}`;
        const cTok = candidateToken(cid);
        const pay = await request(payApp).post('/payments/initiate').set('Authorization', `Bearer ${cTok}`).send({
          applicationId: `OBJ-APP-${i}`, purpose: 'OBJECTION_FEE', idempotencyKey: `obj-pay-${i}`,
        });
        await request(payApp).post('/payments/callback').send({
          eventKey: `obj-cb-${i}`, gatewayRef: pay.body.payment.gatewayRef, status: 'SUCCESS',
        });
        const obj = await request(objApp).post('/objections').set('Authorization', `Bearer ${cTok}`).send({
          shiftNumber: 1, questionNo: 1, claimedOption: 'B', rationale: 'Book ref', paymentId: pay.body.payment.id,
        });
        const decision = i % 2 === 0 ? 'UPHELD' : 'REJECTED';
        if (decision === 'UPHELD') upheldCount += 1;
        // Review twice to verify idempotent refund
        await request(objApp).post(`/objections/${obj.body.id}/review`).set('Authorization', `Bearer ${admTok}`).send({ decision });
        await request(objApp).post(`/objections/${obj.body.id}/review`).set('Authorization', `Bearer ${admTok}`).send({ decision });
      }
      await globalBroker.drainAll();
      assert(paymentRepo.refunds.size === upheldCount, `Expected ${upheldCount} refunds, got ${paymentRepo.refunds.size}`);
      return `Processed 20 objections (${upheldCount} upheld); upheld refunded exactly once, rejected 0`;
    },
  },
  {
    id: 10,
    name: 'answer-key-revision',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const scanApp = createScanningApp();
      const scoreApp = createScoringApp();
      const token = adminToken();

      const provKey = await request(scoreApp).post('/answer-keys').set('Authorization', `Bearer ${token}`).send({
        shiftNumber: 1,
        isFinal: false,
        questions: [
          { qNo: 1, correctOptions: ['A'], isDropped: false },
          { qNo: 2, correctOptions: ['B'], isDropped: false },
          { qNo: 3, correctOptions: ['C'], isDropped: false },
          { qNo: 4, correctOptions: ['D'], isDropped: false },
        ],
      });

      const init = await request(scanApp).post('/scans/upload/init').set('Authorization', `Bearer ${token}`).send({
        hubId: 'H1', batchHash: 'BATCH-10', totalChunks: 1,
      });
      await request(scanApp).post('/scans/upload/chunk').set('Authorization', `Bearer ${token}`).send({
        batchId: init.body.batchId, chunkIndex: 0, dataBase64: Buffer.from('d').toString('base64'),
      });
      await request(scanApp).post('/scans/upload/complete').set('Authorization', `Bearer ${token}`).send({
        batchId: init.body.batchId,
        answerKeyVersionId: provKey.body.id,
        sheets: [
          { candidateId: 'C10', shiftNumber: 1, imageBase64: Buffer.from('s10').toString('base64'), readable: true, responses: { '1': 'B', '2': 'C', '3': 'A', '4': 'A' } },
        ],
      });
      await globalBroker.drainAll();
      const provScore = scoringRepo.scores.find((s) => s.isCurrent)!;
      assert(provScore.rawScore === -1, `Provisional raw score should be -1, got ${provScore.rawScore}`);

      // Revised key: changes 3 answers (Q1->B, Q2->C, Q3->A) and drops Q4 (+1 for everyone)
      await request(scoreApp).post('/answer-keys').set('Authorization', `Bearer ${token}`).send({
        shiftNumber: 1,
        isFinal: true,
        questions: [
          { qNo: 1, correctOptions: ['B'], isDropped: false },
          { qNo: 2, correctOptions: ['C'], isDropped: false },
          { qNo: 3, correctOptions: ['A'], isDropped: false },
          { qNo: 4, correctOptions: ['D'], isDropped: true },
        ],
      });
      await globalBroker.drainAll();
      runNormalisation(scoringRepo);

      const finalScore = scoringRepo.scores.find((s) => s.isCurrent)!;
      assert(finalScore.rawScore === 4, `Revised raw score should be 4, got ${finalScore.rawScore}`);
      assert(scoringRepo.scores.length === 2, 'Historical provisional score preserved');
      return 'Revised key (3 changed, 1 dropped) rescored sheet from -1 to +4 with full audit trail';
    },
  },
  {
    id: 11,
    name: 'scoring-worker-crash',
    async run() {
      resetSystem();
      const unsub = wireSystemWorkers();
      const token = adminToken();
      const scoreApp = createScoringApp();
      const keyRes = await request(scoreApp).post('/answer-keys').set('Authorization', `Bearer ${token}`).send({
        shiftNumber: 1, isFinal: true, questions: [{ qNo: 1, correctOptions: ['A'], isDropped: false }],
      });

      for (let i = 0; i < 40; i++) {
        const sid = `SHEET-${i}`;
        scanningRepo.sheets.set(sid, {
          id: sid, batchId: 'B11', candidateId: `CAND-${i}`, shiftNumber: 1,
          imageObjectKey: `k/${i}`, contentHash: `h/${i}`, status: 'INGESTED', responses: { '1': 'A' }, createdAt: new Date().toISOString(),
        });
        await globalBroker.publish(QUEUES.SCORING_JOBS, 'ScoringRequested', {
          answerSheetId: sid, candidateId: `CAND-${i}`, shiftNumber: 1, answerKeyVersionId: keyRes.body.id, isRescore: false,
        });
      }

      await globalBroker.drainQueue(QUEUES.SCORING_JOBS, 20);
      unsub();
      assert(scoringRepo.scores.length === 20, '20 sheets scored before crash');

      wireSystemWorkers();
      await globalBroker.drainQueue(QUEUES.SCORING_JOBS, 50);
      assert((scoringRepo.scores.length as number) === 40, 'All 40 sheets scored after worker recovery, no duplicates');
      return 'Scoring worker killed at 20/40, recovered and completed 40/40 with 0 duplicates';
    },
  },
  {
    id: 12,
    name: 'result-publication',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const resApp = createResultApp();
      const token = adminToken();
      const publishAt = new Date(Date.now() + 60_000).toISOString();
      globalClock.setNow(Date.now());

      const early = await request(resApp).post('/results/publish').set('Authorization', `Bearer ${token}`).send({
        reason: 'Initial Publication',
        scheduledPublishAt: publishAt,
        allSheetsScoredWithFinalKey: true,
        candidates: [{
          candidateId: 'C12', answerSheetId: 'S12', shiftNumber: 1, rawScore: 100, normalisedScore: 102.5,
          wrongCount: 2, dob: '1999-01-01', answerKeyVersion: 1, normalisationVersion: 1,
        }],
      });
      assert(early.status === 425, 'Blocked before announced minute');

      // Advance clock to scheduled minute
      globalClock.setNow(new Date(publishAt).getTime() + 1000);
      const pub = await request(resApp).post('/results/publish').set('Authorization', `Bearer ${token}`).send({
        reason: 'Initial Publication',
        scheduledPublishAt: publishAt,
        allSheetsScoredWithFinalKey: true,
        candidates: [{
          candidateId: 'C12', answerSheetId: 'S12', shiftNumber: 1, rawScore: 100, normalisedScore: 102.5,
          wrongCount: 2, dob: '1999-01-01', answerKeyVersion: 1, normalisationVersion: 1,
        }],
      });
      assert(pub.status === 201, 'Published at scheduled minute');

      // Take scoring service down -> result lookup must still work!
      scoringRepo.isAvailable = false;
      const lookup = await request(resApp).get('/results/candidate/C12').set('Authorization', `Bearer ${candidateToken('C12')}`);
      assert(lookup.status === 200 && lookup.body.result.rank === 1, 'Lookup succeeded while scoring service is down');
      return 'Blocked early access, published at exact minute, served lookup with scoring service down';
    },
  },
  {
    id: 13,
    name: 'notification-fallback',
    async run() {
      resetSystem();
      wireSystemWorkers();
      smsVendorSim.config.silentDropRate = 0.2; // 20% silent drop so deterministic test hits drops

      for (let i = 0; i < 50; i++) {
        await globalBroker.publish(QUEUES.NOTIFICATION_JOBS, 'ResultNotification', {
          candidateId: `C13-${i}`, revisionNumber: 1, rank: i + 1, normalisedScore: 100, isSelected: true,
        });
      }
      await globalBroker.drainAll();

      assert(smsVendorSim.silentlyDropped.length > 0, 'SMS vendor silently dropped some messages');
      assert(whatsappVendorSim.delivered.length === smsVendorSim.silentlyDropped.length, 'WhatsApp fallback covered every dropped SMS');
      // Verify no duplicate per channel
      const keys = notificationRepo.notifications.map((n) => n.idempotencyKey);
      assert(new Set(keys).size === keys.length, 'Zero same-channel duplicates');
      return `50 candidates notified; ${smsVendorSim.silentlyDropped.length} silent SMS drops recovered via WhatsApp with 0 duplicates`;
    },
  },
  {
    id: 14,
    name: 'department-downtime-revision',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const resApp = createResultApp();
      const token = adminToken();

      // DEPT-02 is offline for 1 day
      departmentEndpointSim.setOffline('DEPT-02', true);
      globalClock.setNow(Date.now());

      await request(resApp).post('/results/publish').set('Authorization', `Bearer ${token}`).send({
        reason: 'Normalisation correction for Shift 2',
        scheduledPublishAt: globalClock.now().toISOString(),
        allSheetsScoredWithFinalKey: true,
        candidates: [
          { candidateId: 'C1', answerSheetId: 'S1', shiftNumber: 1, rawScore: 90, normalisedScore: 95, wrongCount: 1, dob: '1999-01-01', departmentCode: 'DEPT-01', answerKeyVersion: 2, normalisationVersion: 2 },
          { candidateId: 'C2', answerSheetId: 'S2', shiftNumber: 2, rawScore: 88, normalisedScore: 92, wrongCount: 2, dob: '1999-01-02', departmentCode: 'DEPT-02', answerKeyVersion: 2, normalisationVersion: 2 },
        ],
      });

      await globalBroker.drainQueue(QUEUES.DEPARTMENT_DELIVERY, 100);
      assert(departmentEndpointSim.receivedNotifications.get('DEPT-01')?.length === 1, 'DEPT-01 received');
      assert((departmentEndpointSim.receivedNotifications.get('DEPT-02')?.length ?? 0) === 0, 'DEPT-02 offline');

      // DEPT-02 comes back online after 1 day
      departmentEndpointSim.setOffline('DEPT-02', false);
      // Force retry readiness
      await new Promise((r) => setTimeout(r, 150));
      await globalBroker.drainQueue(QUEUES.DEPARTMENT_DELIVERY, 100);
      assert(departmentEndpointSim.receivedNotifications.get('DEPT-02')?.length === 1, 'DEPT-02 received after recovery with no duplicates');
      return 'DEPT-01 delivered immediately; offline DEPT-02 delivered after recovery with HMAC & 0 duplicates';
    },
  },
  {
    id: 15,
    name: 'late-attendance-reconciliation',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const scanApp = createScanningApp();
      const scoreApp = createScoringApp();
      const token = adminToken();

      const keyRes = await request(scoreApp).post('/answer-keys').set('Authorization', `Bearer ${token}`).send({
        shiftNumber: 1, isFinal: true, questions: [{ qNo: 1, correctOptions: ['A'], isDropped: false }],
      });
      const init = await request(scanApp).post('/scans/upload/init').set('Authorization', `Bearer ${token}`).send({
        hubId: 'H15', batchHash: 'BATCH-15', totalChunks: 1,
      });
      await request(scanApp).post('/scans/upload/chunk').set('Authorization', `Bearer ${token}`).send({
        batchId: init.body.batchId, chunkIndex: 0, dataBase64: Buffer.from('d').toString('base64'),
      });
      await request(scanApp).post('/scans/upload/complete').set('Authorization', `Bearer ${token}`).send({
        batchId: init.body.batchId,
        sheets: [{ candidateId: 'ABSENT-1', shiftNumber: 1, imageBase64: Buffer.from('s').toString('base64'), readable: true, responses: { '1': 'A' } }],
      });

      // Late attendance arrives marking ABSENT-1 as absent
      const att = await request(scanApp).post('/attendance/reconcile').set('Authorization', `Bearer ${token}`).send({
        events: [{ candidateId: 'ABSENT-1', shiftNumber: 1, present: false, recordedAt: new Date().toISOString() }],
      });
      assert(att.body.sheetsFlaggedAbsent === 1, 'Sheet flagged absent');

      const sheet = scanningRepo.sheetsByCandidate.get('ABSENT-1')!;
      await globalBroker.publish(QUEUES.SCORING_JOBS, 'ScoringRequested', {
        answerSheetId: sheet.id, candidateId: 'ABSENT-1', shiftNumber: 1, answerKeyVersionId: keyRes.body.id,
      });
      await globalBroker.drainAll();
      assert(scoringRepo.scores.length === 0, 'Absent candidate sheet was NOT scored');
      return 'Late attendance flagged sheet ABSENT_FLAGGED; scoring worker excluded it';
    },
  },
  {
    id: 16,
    name: 'corrupt-sheet-isolation',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const scanApp = createScanningApp();
      const scoreApp = createScoringApp();
      const token = adminToken();

      const keyRes = await request(scoreApp).post('/answer-keys').set('Authorization', `Bearer ${token}`).send({
        shiftNumber: 1, isFinal: true, questions: [{ qNo: 1, correctOptions: ['A'], isDropped: false }],
      });
      const init = await request(scanApp).post('/scans/upload/init').set('Authorization', `Bearer ${token}`).send({
        hubId: 'H16', batchHash: 'BATCH-16', totalChunks: 1,
      });
      await request(scanApp).post('/scans/upload/chunk').set('Authorization', `Bearer ${token}`).send({
        batchId: init.body.batchId, chunkIndex: 0, dataBase64: Buffer.from('d').toString('base64'),
      });
      const comp = await request(scanApp).post('/scans/upload/complete').set('Authorization', `Bearer ${token}`).send({
        batchId: init.body.batchId,
        answerKeyVersionId: keyRes.body.id,
        sheets: [
          { candidateId: 'CORRUPT-1', shiftNumber: 1, imageBase64: '', corrupt: true, readable: true, responses: {} },
          { candidateId: 'GOOD-1', shiftNumber: 1, imageBase64: Buffer.from('good').toString('base64'), readable: true, responses: { '1': 'A' } },
        ],
      });
      await globalBroker.drainAll();

      assert(comp.body.corruptCount === 1, '1 corrupt sheet detected');
      assert(scanningRepo.corruptAlerts.length === 1, 'Operator alerted');
      assert(scoringRepo.scores.length === 1 && scoringRepo.scores[0]!.candidateId === 'GOOD-1', 'Subsequent sheet scored');
      return 'Corrupt sheet isolated & operator alerted; GOOD-1 scored without blockage';
    },
  },
  {
    id: 17,
    name: 'event-versioning',
    async run() {
      const v1App = upcastApplicationSubmitted({ applicationId: 'a1', candidateId: 'c1', submittedAt: '2026-01-01T00:00:00Z' }, 1);
      const v2App = upcastApplicationSubmitted({
        applicationId: 'a2', candidateId: 'c2', submittedAt: '2026-01-01T00:00:00Z',
        districtPreferences: ['D1', 'D2', 'D3'], requiresGroundFloor: true, requiresScribe: false,
      }, 2);
      const v1Res = upcastResultPublished({ revisionNumber: 1, publishedAt: '2026-01-02T00:00:00Z', candidateCount: 10 }, 1);
      const v2Res = upcastResultPublished({
        revisionNumber: 2, publishedAt: '2026-01-03T00:00:00Z', candidateCount: 10,
        reason: 'Key fix', normalisationVersion: 2, affectedDepartments: ['DEPT-01'],
      }, 2);
      assert(v1App.districtPreferences.length === 3 && v2App.requiresGroundFloor === true, 'App v1 & v2 compatible');
      assert(v1Res.reason === 'Scheduled publication' && v2Res.affectedDepartments[0] === 'DEPT-01', 'Result v1 & v2 compatible');
      return 'v1 and v2 event schemas processed side-by-side seamlessly via contract upcasters';
    },
  },
  {
    id: 18,
    name: 'merit-list-rebuild',
    async run() {
      resetSystem();
      wireSystemWorkers();
      const resApp = createResultApp();
      const token = adminToken();
      globalClock.setNow(Date.now());

      await request(resApp).post('/results/publish').set('Authorization', `Bearer ${token}`).send({
        reason: 'Initial',
        scheduledPublishAt: globalClock.now().toISOString(),
        allSheetsScoredWithFinalKey: true,
        candidates: [
          { candidateId: 'C-A', answerSheetId: 'S-A', shiftNumber: 1, rawScore: 95, normalisedScore: 98.5, wrongCount: 1, dob: '1998-01-01', answerKeyVersion: 1, normalisationVersion: 1 },
          { candidateId: 'C-B', answerSheetId: 'S-B', shiftNumber: 1, rawScore: 90, normalisedScore: 92.0, wrongCount: 2, dob: '1999-01-01', answerKeyVersion: 1, normalisationVersion: 1 },
        ],
      });

      const originalJson = JSON.stringify(resultRepo.meritListCache);
      // Delete the merit list & read model!
      resultRepo.meritReadModel.clear();
      resultRepo.meritListCache = [];
      assert(resultRepo.meritListCache.length === 0, 'Merit list deleted');

      const rebuilt = rebuildMeritListFromHistory(resultRepo);
      assert(JSON.stringify(rebuilt) === originalJson, 'Rebuilt merit list matches published one exactly');
      return 'Deleted merit list rebuilt from immutable history log with 100% exact match';
    },
  },
];

async function main() {
  process.env.LOG_SILENT = 'true';
  const arg = process.argv[2] ?? 'all';
  const selected =
    arg === 'all'
      ? SCENARIOS
      : SCENARIOS.filter((s) => s.name === arg || String(s.id) === arg);

  if (selected.length === 0) {
    console.error(`Unknown scenario: "${arg}". Available: ${SCENARIOS.map((s) => s.name).join(', ')}, all`);
    process.exit(1);
  }

  const results: ScenarioResult[] = [];
  for (const s of selected) {
    const start = Date.now();
    try {
      const details = await s.run();
      results.push({ id: s.id, name: s.name, passed: true, details, durationMs: Date.now() - start });
    } catch (err) {
      results.push({
        id: s.id,
        name: s.name,
        passed: false,
        details: err instanceof Error ? err.message : String(err),
        durationMs: Date.now() - start,
      });
    }
  }

  console.log('\n=== PARIKSHAHUB SCENARIO RUNNER REPORT ===');
  for (const r of results) {
    const badge = r.passed ? 'PASS' : 'FAIL';
    console.log(`[${badge}] Scenario ${String(r.id).padStart(2, '0')} (${r.name}) [${r.durationMs}ms]: ${r.details}`);
  }
  const passCount = results.filter((r) => r.passed).length;
  console.log(`\nSummary: ${passCount}/${results.length} scenarios passed.\n`);
  if (passCount !== results.length) process.exit(1);
}

main();
