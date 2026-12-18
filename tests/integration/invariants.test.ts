import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { signAccessToken } from '@parikshahub/shared';
import { createApplicationApp } from '../../services/application/src/index.js';
import { createPaymentApp, paymentRepo } from '../../services/payment/src/index.js';
import { createResultApp } from '../../services/results/src/index.js';
import { resetSystem, wireSystemWorkers } from '../../scripts/system-harness.js';

describe('System Invariants Integration Tests', () => {
  beforeEach(() => {
    resetSystem();
    wireSystemWorkers();
  });

  it('Invariant 10: Candidate cannot access another candidate profile or application', async () => {
    const app = createApplicationApp();
    const r1 = await request(app).post('/auth/register').send({
      email: 'a@test.com', phone: '9000000001', password: 'password123', fullName: 'User A', dob: '1998-01-01',
    });
    const r2 = await request(app).post('/auth/register').send({
      email: 'b@test.com', phone: '9000000002', password: 'password123', fullName: 'User B', dob: '1998-01-02',
    });

    const res = await request(app)
      .get(`/candidates/${r2.body.user.id}`)
      .set('Authorization', `Bearer ${r1.body.accessToken}`);

    expect(res.status).toBe(403);
  });

  it('Invariant 1 (Security): Rejects invalid payment gateway webhook signature', async () => {
    const payApp = createPaymentApp();
    const cand = signAccessToken({ sub: 'c-sig', email: 'csig@test.com', role: 'CANDIDATE' });
    const init = await request(payApp).post('/payments/initiate').set('Authorization', `Bearer ${cand}`).send({
      applicationId: 'APP-SIG-1', purpose: 'EXAM_FEE', idempotencyKey: 'idem-sig-1',
    });
    const badCb = await request(payApp)
      .post('/payments/callback')
      .set('x-gateway-signature', 'deadbeef'.repeat(8))
      .send({ eventKey: 'ev-bad-sig', gatewayRef: init.body.payment.gatewayRef, status: 'SUCCESS' });
    expect(badCb.status).toBe(401);
    expect(paymentRepo.payments.get(init.body.payment.id)?.status).toBe('INITIATED');
  });

  it('Invariant 6 & 7: Result cannot publish with incomplete scoring and every revision is numbered', async () => {
    const resApp = createResultApp();
    const admin = signAccessToken({ sub: 'adm', email: 'adm@gov.in', role: 'ADMIN' });

    const blocked = await request(resApp).post('/results/publish').set('Authorization', `Bearer ${admin}`).send({
      reason: 'Incomplete attempt',
      scheduledPublishAt: new Date(Date.now() - 1000).toISOString(),
      allSheetsScoredWithFinalKey: false,
      candidates: [],
    });
    expect(blocked.status).toBe(409);

    const rev1 = await request(resApp).post('/results/publish').set('Authorization', `Bearer ${admin}`).send({
      reason: 'Initial publication',
      scheduledPublishAt: new Date(Date.now() - 1000).toISOString(),
      allSheetsScoredWithFinalKey: true,
      candidates: [{
        candidateId: 'C1', answerSheetId: 'S1', shiftNumber: 1, rawScore: 50, normalisedScore: 50,
        wrongCount: 0, dob: '1998-01-01', answerKeyVersion: 1, normalisationVersion: 1,
      }],
    });
    expect(rev1.status).toBe(201);
    expect(rev1.body.revisionNumber).toBe(1);

    const rev2 = await request(resApp).post('/results/publish').set('Authorization', `Bearer ${admin}`).send({
      reason: 'Normalisation fix',
      scheduledPublishAt: new Date(Date.now() - 1000).toISOString(),
      allSheetsScoredWithFinalKey: true,
      candidates: [{
        candidateId: 'C1', answerSheetId: 'S1', shiftNumber: 1, rawScore: 50, normalisedScore: 52.5,
        wrongCount: 0, dob: '1998-01-01', answerKeyVersion: 2, normalisationVersion: 2,
      }],
    });
    expect(rev2.status).toBe(201);
    expect(rev2.body.revisionNumber).toBe(2);
  });
});
