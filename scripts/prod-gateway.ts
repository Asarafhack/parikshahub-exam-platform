import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import { globalBroker } from '@parikshahub/shared';
import { createApplicationApp } from '../services/application/src/index.js';
import { createPaymentApp } from '../services/payment/src/index.js';
import { createAllocationApp } from '../services/allocation/src/index.js';
import { createAdmitCardApp } from '../services/admit-card/src/index.js';
import { createScanningApp } from '../services/scanning/src/index.js';
import { createScoringApp } from '../services/scoring/src/index.js';
import { createObjectionApp } from '../services/objections/src/index.js';
import { createResultApp } from '../services/results/src/index.js';
import { createNotificationApp } from '../services/notifications/src/index.js';
import { createDepartmentApp } from '../services/department/src/index.js';
import { createConfigurationApp } from '../services/configuration/src/index.js';
import { createRecruitmentApp } from '../services/recruitment/src/index.js';
import { createSupportApp } from '../services/support/src/index.js';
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
  notifApp.get('/ops/dashboard', (_req, res) => {
    res.json({ queues: globalBroker.getStats(), mode: 'single-port-gateway' });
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
