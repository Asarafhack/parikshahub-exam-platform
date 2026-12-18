import { describe, it, expect, beforeEach } from 'vitest';
import request from 'supertest';
import { signAccessToken } from '@parikshahub/shared';
import { createConfigurationApp } from '../../services/configuration/src/index.js';
import { createSupportApp } from '../../services/support/src/index.js';
import { createAIAssistantApp } from '../../services/ai-assistant/src/index.js';
import { resetSystem } from '../../scripts/system-harness.js';

describe('Governance, RBAC, Support & AI Copilot Integration Tests', () => {
  beforeEach(() => {
    resetSystem();
  });

  it('enforces two-person approval and rollback on sensitive configuration changes', async () => {
    const configApp = createConfigurationApp();
    const admin1 = signAccessToken({ sub: 'admin-1', email: 'a1@gov.in', role: 'ADMIN' });
    const admin2 = signAccessToken({ sub: 'admin-2', email: 'a2@gov.in', role: 'ADMIN' });

    const propose = await request(configApp)
      .put('/config/financial.exam_fee_paise')
      .set('Authorization', `Bearer ${admin1}`)
      .send({ value: 60000, reason: 'Annual fee revision' });
    expect(propose.status).toBe(202);
    expect(propose.body.status).toBe('pending_approval');

    // Same admin cannot self-approve
    const selfApprove = await request(configApp)
      .post('/config/financial.exam_fee_paise/approve/2')
      .set('Authorization', `Bearer ${admin1}`);
    expect(selfApprove.status).toBe(403);

    // Second admin approves
    const approve = await request(configApp)
      .post('/config/financial.exam_fee_paise/approve/2')
      .set('Authorization', `Bearer ${admin2}`);
    expect(approve.status).toBe(200);
    expect(approve.body.item.value).toBe(60000);

    // Rollback to v1 (50000)
    const rollback = await request(configApp)
      .post('/config/financial.exam_fee_paise/rollback/1')
      .set('Authorization', `Bearer ${admin1}`);
    expect(rollback.status).toBe(200);
    expect(rollback.body.item.value).toBe(50000);
  });

  it('supports custom RBAC roles and blocks unauthorized users', async () => {
    const configApp = createConfigurationApp();
    const admin = signAccessToken({ sub: 'admin-1', email: 'a1@gov.in', role: 'ADMIN' });
    const candidate = signAccessToken({ sub: 'cand-1', email: 'c1@test.com', role: 'CANDIDATE' });

    const forbidden = await request(configApp)
      .post('/rbac/roles')
      .set('Authorization', `Bearer ${candidate}`)
      .send({ name: 'CUSTOM_AUDITOR', permissions: ['audit:read'] });
    expect(forbidden.status).toBe(403);

    const created = await request(configApp)
      .post('/rbac/roles')
      .set('Authorization', `Bearer ${admin}`)
      .send({ name: 'CUSTOM_AUDITOR', permissions: ['audit:read'] });
    expect(created.status).toBe(201);
  });

  it('masks internal support notes from candidates', async () => {
    const supportApp = createSupportApp();
    const cand = signAccessToken({ sub: 'cand-1', email: 'c1@test.com', role: 'CANDIDATE' });
    const agent = signAccessToken({ sub: 'agent-1', email: 'ag1@gov.in', role: 'SUPPORT_AGENT' });

    const ticket = await request(supportApp)
      .post('/support/tickets')
      .set('Authorization', `Bearer ${cand}`)
      .send({ category: 'PAYMENT', priority: 'HIGH', subject: 'Payment stuck', message: 'Need help' });

    await request(supportApp)
      .post(`/support/tickets/${ticket.body.id}/reply`)
      .set('Authorization', `Bearer ${agent}`)
      .send({ body: 'Internal: check gateway ledger', isInternalNote: true });

    const candView = await request(supportApp)
      .get('/support/tickets')
      .set('Authorization', `Bearer ${cand}`);
    expect(candView.body.tickets[0].messages.length).toBe(1);
  });

  it('AI Copilot requires permission, human confirmation, and respects feature flag disablement', async () => {
    const aiApp = createAIAssistantApp();
    const configApp = createConfigurationApp();
    const admin = signAccessToken({ sub: 'admin-1', email: 'a1@gov.in', role: 'ADMIN' });
    const cand = signAccessToken({ sub: 'cand-1', email: 'c1@test.com', role: 'CANDIDATE' });

    const candAsk = await request(aiApp)
      .post('/ai/ask')
      .set('Authorization', `Bearer ${cand}`)
      .send({ question: 'How many pending payments?' });
    expect(candAsk.status).toBe(403);

    const prop = await request(aiApp)
      .post('/ai/propose-config')
      .set('Authorization', `Bearer ${admin}`)
      .send({ prompt: 'Change the application fee to 700' });
    expect(prop.status).toBe(201);
    expect(prop.body.configKey).toBe('financial.exam_fee_paise');
    expect(prop.body.proposedValue).toBe(70000);

    const confirm = await request(aiApp)
      .post(`/ai/proposals/${prop.body.id}/confirm`)
      .set('Authorization', `Bearer ${admin}`);
    expect(confirm.status).toBe(200);
    expect(confirm.body.configStatus).toBe('pending_two_person_approval');

    // Disable AI feature flag
    await request(configApp)
      .put('/feature-flags/ai_copilot')
      .set('Authorization', `Bearer ${admin}`)
      .send({ enabled: false });

    const disabledRes = await request(aiApp)
      .post('/ai/ask')
      .set('Authorization', `Bearer ${admin}`)
      .send({ question: 'Status?' });
    expect(disabledRes.status).toBe(503);
  });
});
