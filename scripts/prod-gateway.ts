import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import { globalBroker } from '@parikshahub/shared';
import { createApplicationApp, applicationRepo } from '../services/application/src/index.js';
import { createPaymentApp, paymentRepo } from '../services/payment/src/index.js';
import { createAllocationApp, allocationRepo } from '../services/allocation/src/index.js';
import { createAdmitCardApp, admitCardRepo } from '../services/admit-card/src/index.js';
import { createScanningApp } from '../services/scanning/src/index.js';
import { createScoringApp } from '../services/scoring/src/index.js';
import { createObjectionApp, objectionRepo } from '../services/objections/src/index.js';
import { createResultApp, resultRepo } from '../services/results/src/index.js';
import { createNotificationApp } from '../services/notifications/src/index.js';
import { createDepartmentApp } from '../services/department/src/index.js';
import { createConfigurationApp } from '../services/configuration/src/index.js';
import { createRecruitmentApp } from '../services/recruitment/src/index.js';
import { createSupportApp, supportRepo } from '../services/support/src/index.js';
import { createAIAssistantApp } from '../services/ai-assistant/src/index.js';
import { wireSystemWorkers } from './system-harness.js';
import { seedDemoData } from './dev-orchestrator.js';

async function main() {
  wireSystemWorkers();
  seedDemoData();

  const gateway = express();
  gateway.use(cors());

  gateway.get('/health', (_req, res) => {
    res.json({ status: 'ok', mode: 'single-port-gateway' });
  });

  gateway.use('/api/app', createApplicationApp());
  gateway.use('/api/pay', createPaymentApp());
  gateway.use('/api/alloc', createAllocationApp());
  gateway.use('/api/admit', createAdmitCardApp());
  gateway.use('/api/scan', createScanningApp());
  gateway.use('/api/score', createScoringApp());
  gateway.use('/api/obj', createObjectionApp());
  gateway.use('/api/result', createResultApp());
  const notifApp = createNotificationApp();
  notifApp.get('/ops/queues', (_req, res) => res.json({ queues: globalBroker.getStats() }));
  notifApp.post('/ops/drain', async (_req, res) => {
    await globalBroker.drainAll();
    res.json({ drained: true, queues: globalBroker.getStats() });
  });
  notifApp.get('/ops/dashboard', (_req, res) => {
    const apps = [...applicationRepo.applications.values()];
    const pays = [...paymentRepo.payments.values()];
    res.json({
      registeredCandidates: applicationRepo.candidates.size,
      totalApplications: apps.length,
      paidApplications: pays.filter((p) => p.status === 'SUCCESS').length,
      allocatedSeats: allocationRepo.allocations.filter((a) => a.isActive).length,
      admitCardsReady: [...admitCardRepo.cardsByCandidate.values()].filter((c) => c.status === 'READY').length,
      objectionsReceived: objectionRepo.objections.size,
      refundsCompleted: paymentRepo.refunds.size,
      resultRevisions: resultRepo.revisions.length,
      openTickets: [...supportRepo.tickets.values()].filter((t) => t.status !== 'RESOLVED').length,
      queues: globalBroker.getStats(),
      mode: 'single-port-gateway',
    });
  });
  gateway.use('/api/notif', notifApp);
  gateway.use('/api/dept', createDepartmentApp());
  gateway.use('/api/config', createConfigurationApp());
  gateway.use('/api/recruit', createRecruitmentApp());
  gateway.use('/api/support', createSupportApp());
  gateway.use('/api/ai', createAIAssistantApp());

  const distDir = path.resolve(process.cwd(), 'apps', 'frontend', 'dist');
  if (fs.existsSync(distDir)) {
    gateway.use(express.static(distDir));
    gateway.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT ?? 8080);
  gateway.listen(port, '0.0.0.0', () => {
    console.log(`[ParikshaHub] Production gateway listening on http://0.0.0.0:${port}`);
  });

  setInterval(() => {
    void globalBroker.drainAll();
  }, 250);
}

main();
