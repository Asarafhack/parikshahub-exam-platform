import express from 'express';
import cors from 'cors';

export interface ScanningHubFaultConfig {
  interruptAfterChunk: number | null;
  duplicateBatchUpload: boolean;
  injectCorruptSheet: boolean;
  outOfOrderAttendance: boolean;
}

export class ScanningHubSimulator {
  config: ScanningHubFaultConfig = {
    interruptAfterChunk: null,
    duplicateBatchUpload: false,
    injectCorruptSheet: false,
    outOfOrderAttendance: false,
  };

  reset(): void {
    this.config = {
      interruptAfterChunk: null,
      duplicateBatchUpload: false,
      injectCorruptSheet: false,
      outOfOrderAttendance: false,
    };
  }
}

export const scanningHubSim = new ScanningHubSimulator();

export function createScanningHubSimApp(sim: ScanningHubSimulator = scanningHubSim) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.get('/health', (_req, res) => res.json({ status: 'ok', simulator: 'scanning-hub' }));
  app.post('/faults', (req, res) => {
    Object.assign(sim.config, req.body);
    res.json(sim.config);
  });
  return app;
}
