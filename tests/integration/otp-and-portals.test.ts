import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { clearRevocationsForTest, globalClock, signAccessToken } from '@parikshahub/shared';
import { createApplicationApp } from '../../services/application/src/index.js';
import { globalOtpService } from '../../services/application/src/otp.js';
import { createConfigurationApp } from '../../services/configuration/src/index.js';
import { createResultApp } from '../../services/results/src/index.js';
import { createSupportApp } from '../../services/support/src/index.js';
import { resetSystem } from '../../scripts/system-harness.js';

describe('Email OTP, Session Revocation & Least-Privilege Portal RBAC', () => {
  beforeEach(() => {
    resetSystem();
    globalOtpService.reset();
    clearRevocationsForTest();
  });

  it('supports single-use Email OTP login without exposing OTP in API response and enforces expiry/replay', async () => {
    const app = createApplicationApp();
    await request(app).post('/auth/register').send({
      email: 'otpuser@test.com', phone: '9876543211', password: 'Password@123', fullName: 'OTP User', dob: '1998-01-01',
    });

    const reqRes = await request(app).post('/auth/otp/request').send({ email: 'otpuser@test.com' });
    expect(reqRes.status).toBe(200);
    expect(JSON.stringify(reqRes.body)).not.toContain(globalOtpService.lastIssuedForTestOnly ?? 'NOPE');

    // Unknown email returns identical generic message (anti-enumeration)
    const unknownRes = await request(app).post('/auth/otp/request').send({ email: 'nobody@test.com' });
    expect(unknownRes.status).toBe(200);
    expect(unknownRes.body.message).toBe(reqRes.body.message);

    const otp = globalOtpService.lastIssuedForTestOnly!;
    const verify1 = await request(app).post('/auth/otp/verify').send({ email: 'otpuser@test.com', otp });
    expect(verify1.status).toBe(200);
    expect(verify1.body.accessToken).toBeTruthy();

    // Replay of same OTP must fail
    const verifyReplay = await request(app).post('/auth/otp/verify').send({ email: 'otpuser@test.com', otp });
    expect(verifyReplay.status).toBe(401);
  });

  it('rejects expired OTP and revokes JWT on logout', async () => {
    const app = createApplicationApp();
    const reg = await request(app).post('/auth/register').send({
      email: 'logout@test.com', phone: '9876543212', password: 'Password@123', fullName: 'Logout User', dob: '1998-01-01',
    });
    const token = reg.body.accessToken as string;

    await request(app).post('/auth/otp/request').send({ email: 'logout@test.com' });
    const otp = globalOtpService.lastIssuedForTestOnly!;
    globalClock.advanceMs(6 * 60 * 1000); // > 5 min TTL
    const expired = await request(app).post('/auth/otp/verify').send({ email: 'logout@test.com', otp });
    expect(expired.status).toBe(401);

    // Logout revokes token immediately
    const out = await request(app).post('/auth/logout').set('Authorization', `Bearer ${token}`);
    expect(out.status).toBe(200);
    const afterLogout = await request(app).get(`/candidates/${reg.body.user.id}`).set('Authorization', `Bearer ${token}`);
    expect(afterLogout.status).toBe(401);
  });

  it('enforces least-privilege boundaries across Evaluator, Centre, Support, Finance, and Department roles', async () => {
    const configApp = createConfigurationApp();
    const resApp = createResultApp();

    const evaluator = signAccessToken({ sub: 'eval-1', email: 'eval@gov.in', role: 'EVALUATOR' });
    const centreOp = signAccessToken({ sub: 'ctr-1', email: 'ctr@gov.in', role: 'CENTRE_OPERATOR' });
    const finance = signAccessToken({ sub: 'fin-1', email: 'fin@gov.in', role: 'FINANCE_OFFICER' });
    const dept = signAccessToken({ sub: 'dept-1', email: 'dept@gov.in', role: 'RECRUITING_DEPARTMENT' });

    for (const tok of [evaluator, centreOp, finance, dept]) {
      // None of these roles may publish results or mutate system configuration
      expect((await request(resApp).post('/results/publish').set('Authorization', `Bearer ${tok}`).send({ reason: 'x', scheduledPublishAt: new Date().toISOString(), allSheetsScoredWithFinalKey: true, candidates: [] })).status).toBe(403);
      expect((await request(configApp).put('/config/financial.exam_fee_paise').set('Authorization', `Bearer ${tok}`).send({ value: 100, reason: 'x' })).status).toBe(403);
    }

    // HELPDESK_OPERATOR can read support tickets (regression fix from browser audit)
    const supportApp = createSupportApp();
    const helpdesk = signAccessToken({ sub: 'hd-1', email: 'helpdesk@gov.in', role: 'HELPDESK_OPERATOR' });
    expect((await request(supportApp).get('/support/tickets').set('Authorization', `Bearer ${helpdesk}`)).status).toBe(200);
  });

  it('supports logout-all session revocation, OTP rate limiting, and candidate profile updates', async () => {
    const app = createApplicationApp();
    const reg = await request(app).post('/auth/register').send({
      email: 'all@test.com', phone: '9876543219', password: 'Password@123', fullName: 'All Sessions', dob: '1998-01-01',
    });
    const token = reg.body.accessToken as string;

    const prof = await request(app)
      .put(`/candidates/${reg.body.user.id}/profile`)
      .set('Authorization', `Bearer ${token}`)
      .send({ fullName: 'Updated Name' });
    expect(prof.status).toBe(200);
    expect(prof.body.fullName).toBe('Updated Name');

    // Logout from all sessions revokes token
    const outAll = await request(app).post('/auth/logout-all').set('Authorization', `Bearer ${token}`);
    expect(outAll.status).toBe(200);
    const afterAll = await request(app).get(`/candidates/${reg.body.user.id}`).set('Authorization', `Bearer ${token}`);
    expect(afterAll.status).toBe(401);

    // Rate limit blocks >5 OTP requests for same email
    for (let i = 0; i < 5; i++) {
      expect((await request(app).post('/auth/otp/request').send({ email: 'all@test.com' })).status).toBe(200);
    }
    expect((await request(app).post('/auth/otp/request').send({ email: 'all@test.com' })).status).toBe(429);
  });
});
