import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { globalBroker, globalClock, signAccessToken } from '@parikshahub/shared';
import { createApplicationApp, applicationRepo } from '../../services/application/src/index.js';
import { createPaymentApp, paymentRepo } from '../../services/payment/src/index.js';
import { createAllocationApp, allocationRepo } from '../../services/allocation/src/index.js';
import { createAdmitCardApp, admitCardRepo } from '../../services/admit-card/src/index.js';
import { createScanningApp } from '../../services/scanning/src/index.js';
import { createScoringApp, scoringRepo, runNormalisation } from '../../services/scoring/src/index.js';
import { createObjectionApp } from '../../services/objections/src/index.js';
import { createResultApp } from '../../services/results/src/index.js';
import { createConfigurationApp } from '../../services/configuration/src/index.js';
import { createAIAssistantApp } from '../../services/ai-assistant/src/index.js';
import { resetSystem, wireSystemWorkers } from '../../scripts/system-harness.js';

describe('Final Acceptance Audit: Complete E2E Journey & RBAC Security', () => {
  beforeEach(() => {
    resetSystem();
    wireSystemWorkers();
  });

  it('completes full candidate-to-result lifecycle across all services and workers', async () => {
    const appSvc = createApplicationApp();
    const paySvc = createPaymentApp();
    const allocSvc = createAllocationApp();
    const admitSvc = createAdmitCardApp();
    const scanSvc = createScanningApp();
    const scoreSvc = createScoringApp();
    const objSvc = createObjectionApp();
    const resSvc = createResultApp();
    const adminToken = signAccessToken({ sub: 'admin-1', email: 'admin@gov.in', role: 'ADMIN' });

    // 1. Candidate Register & Login
    const reg = await request(appSvc).post('/auth/register').send({
      email: 'e2e@candidate.in', phone: '9876500001', password: 'Password@123', fullName: 'E2E Candidate', dob: '1998-04-10',
    });
    expect(reg.status).toBe(201);
    const candId = reg.body.user.id as string;
    const candToken = reg.body.accessToken as string;

    // 2. Submit Application
    const appRes = await request(appSvc).post('/applications').set('Authorization', `Bearer ${candToken}`).send({
      pref1DistrictId: 'D1', pref2DistrictId: 'D2', pref3DistrictId: 'D3', requiresGroundFloor: true, requiresScribe: false,
    });
    expect(appRes.status).toBe(201);
    expect(appRes.body.status).toBe('PENDING_PAYMENT');

    // 3. Payment & Callback -> Application transitions to SUBMITTED
    const payInit = await request(paySvc).post('/payments/initiate').set('Authorization', `Bearer ${candToken}`).send({
      applicationId: appRes.body.id, purpose: 'EXAM_FEE', idempotencyKey: 'e2e-exam-fee',
    });
    await request(paySvc).post('/payments/callback').send({
      eventKey: 'e2e-cb-1', gatewayRef: payInit.body.payment.gatewayRef, status: 'SUCCESS',
    });
    await globalBroker.drainAll();
    expect(applicationRepo.applications.get(appRes.body.id)?.status).toBe('SUBMITTED');

    // 4. Centre Setup & Deterministic Allocation
    await request(allocSvc).post('/centres').set('Authorization', `Bearer ${adminToken}`).send({
      id: 'E2E-CTR-1', districtId: 'D1', code: 'C100', name: 'E2E Centre', totalSeats: 200, groundFloorSeats: 20, scribeCapable: true,
    });
    const allocRes = await request(allocSvc).post('/allocations/run').set('Authorization', `Bearer ${adminToken}`).send({
      applicants: [{
        applicationId: appRes.body.id, candidateId: candId, pref1DistrictId: 'D1', pref2DistrictId: 'D2', pref3DistrictId: 'D3',
        requiresGroundFloor: true, requiresScribe: false, submittedAt: applicationRepo.applications.get(appRes.body.id)!.submittedAt!,
      }],
    });
    expect(allocRes.body.assignedCount).toBe(1);
    await globalBroker.drainAll();

    // 5. Admit Card Ready & QR Valid
    const cardStatus = await request(admitSvc).get(`/admit-cards/status/${candId}`).set('Authorization', `Bearer ${candToken}`);
    expect(cardStatus.body.status).toBe('READY');
    const qrCheck = await request(admitSvc).get(`/admit-cards/verify/${cardStatus.body.qrToken}`);
    expect(qrCheck.status).toBe(200);
    expect(qrCheck.body.valid).toBe(true);

    // 6. Provisional Key, Scan Upload & Scoring
    const key1 = await request(scoreSvc).post('/answer-keys').set('Authorization', `Bearer ${adminToken}`).send({
      shiftNumber: 1, isFinal: false, questions: [{ qNo: 1, correctOptions: ['A'], isDropped: false }],
    });
    const scanInit = await request(scanSvc).post('/scans/upload/init').set('Authorization', `Bearer ${adminToken}`).send({
      hubId: 'HUB-E2E', batchHash: 'BATCH-E2E-1', totalChunks: 1,
    });
    await request(scanSvc).post('/scans/upload/chunk').set('Authorization', `Bearer ${adminToken}`).send({
      batchId: scanInit.body.batchId, chunkIndex: 0, dataBase64: Buffer.from('img').toString('base64'),
    });
    await request(scanSvc).post('/scans/upload/complete').set('Authorization', `Bearer ${adminToken}`).send({
      batchId: scanInit.body.batchId,
      answerKeyVersionId: key1.body.id,
      sheets: [{ candidateId: candId, shiftNumber: 1, imageBase64: Buffer.from('sheet-e2e').toString('base64'), readable: true, responses: { '1': 'B' } }],
    });
    await globalBroker.drainAll();
    expect(scoringRepo.scores.find((s) => s.isCurrent)?.rawScore).toBe(-0.25);

    // 7. Objection Paid & Upheld -> Idempotent Refund + Revised Key Re-scoring
    const objPay = await request(paySvc).post('/payments/initiate').set('Authorization', `Bearer ${candToken}`).send({
      applicationId: 'OBJ-E2E-1', purpose: 'OBJECTION_FEE', idempotencyKey: 'e2e-obj-fee',
    });
    await request(paySvc).post('/payments/callback').send({
      eventKey: 'e2e-obj-cb', gatewayRef: objPay.body.payment.gatewayRef, status: 'SUCCESS',
    });
    const objRes = await request(objSvc).post('/objections').set('Authorization', `Bearer ${candToken}`).send({
      shiftNumber: 1, questionNo: 1, claimedOption: 'B', rationale: 'Corrected option B', paymentId: objPay.body.payment.id,
    });
    await request(objSvc).post(`/objections/${objRes.body.id}/review`).set('Authorization', `Bearer ${adminToken}`).send({ decision: 'UPHELD' });
    await request(scoreSvc).post('/answer-keys').set('Authorization', `Bearer ${adminToken}`).send({
      shiftNumber: 1, isFinal: true, questions: [{ qNo: 1, correctOptions: ['B'], isDropped: false }],
    });
    await globalBroker.drainAll();
    expect(paymentRepo.refunds.size).toBe(1);
    runNormalisation(scoringRepo);
    const finalScore = scoringRepo.scores.find((s) => s.isCurrent)!;
    expect(finalScore.rawScore).toBe(1);

    // 8. Result Publication & Candidate Lookup
    globalClock.setNow(Date.now());
    await request(resSvc).post('/results/publish').set('Authorization', `Bearer ${adminToken}`).send({
      reason: 'Final E2E Publication',
      scheduledPublishAt: globalClock.now().toISOString(),
      allSheetsScoredWithFinalKey: true,
      candidates: [{
        candidateId: candId, answerSheetId: finalScore.answerSheetId, shiftNumber: 1,
        rawScore: finalScore.rawScore, normalisedScore: finalScore.normalisedScore ?? 1,
        wrongCount: finalScore.wrongCount, dob: '1998-04-10',
        answerKeyVersion: finalScore.answerKeyVersion, normalisationVersion: finalScore.normalisationVersion,
      }],
    });
    const lookup = await request(resSvc).get(`/results/candidate/${candId}`).set('Authorization', `Bearer ${candToken}`);
    expect(lookup.status).toBe(200);
    expect(lookup.body.result.rank).toBe(1);
  });

  it('enforces backend RBAC against Candidate, Support Agent, and Read-Only Auditor', async () => {
    const configSvc = createConfigurationApp();
    const allocSvc = createAllocationApp();
    const resSvc = createResultApp();
    const aiSvc = createAIAssistantApp();

    const candToken = signAccessToken({ sub: 'c1', email: 'c1@test.com', role: 'CANDIDATE' });
    const supportToken = signAccessToken({ sub: 's1', email: 's1@gov.in', role: 'SUPPORT_AGENT' });
    const auditorToken = signAccessToken({ sub: 'aud1', email: 'aud@gov.in', role: 'HELPDESK_OPERATOR' });

    for (const token of [candToken, supportToken, auditorToken]) {
      expect((await request(configSvc).put('/config/financial.exam_fee_paise').set('Authorization', `Bearer ${token}`).send({ value: 100, reason: 'hack' })).status).toBe(403);
      expect((await request(allocSvc).post('/allocations/run').set('Authorization', `Bearer ${token}`).send({ applicants: [] })).status).toBe(403);
      expect((await request(resSvc).post('/results/publish').set('Authorization', `Bearer ${token}`).send({ reason: 'x', scheduledPublishAt: new Date().toISOString(), allSheetsScoredWithFinalKey: true, candidates: [] })).status).toBe(403);
      expect((await request(aiSvc).post('/ai/propose-config').set('Authorization', `Bearer ${token}`).send({ prompt: 'Change fee to 100' })).status).toBe(403);
    }

    // Unauthenticated requests must be 401
    expect((await request(configSvc).get('/config')).status).toBe(401);
  });
});
