import express from 'express';
import cors from 'cors';

export interface SmsFaultConfig {
  rateLimitPerSec: number;
  silentDropRate: number; // e.g. 0.02 = 2% silently dropped
  isDown: boolean;
}

export class SmsVendorSimulator {
  config: SmsFaultConfig = {
    rateLimitPerSec: 100,
    silentDropRate: 0.02,
    isDown: false,
  };
  delivered: { candidateId: string; message: string; sentAt: string }[] = [];
  silentlyDropped: { candidateId: string; message: string }[] = [];
  private counter = 0;

  reset(): void {
    this.config = { rateLimitPerSec: 100, silentDropRate: 0.02, isDown: false };
    this.delivered = [];
    this.silentlyDropped = [];
    this.counter = 0;
  }

  send(candidateId: string, message: string, seedRatio?: number): { accepted: boolean; actuallyDelivered: boolean } {
    if (this.config.isDown) {
      throw new Error('SMS Vendor unavailable');
    }
    this.counter += 1;
    // Deterministic or seeded drop check so scenarios are 100% repeatable
    const ratio = seedRatio ?? ((this.counter % 100) / 100);
    if (ratio < this.config.silentDropRate) {
      // Vendor returns 202 Accepted ("silently drops without telling us")
      this.silentlyDropped.push({ candidateId, message });
      return { accepted: true, actuallyDelivered: false };
    }
    this.delivered.push({ candidateId, message, sentAt: new Date().toISOString() });
    return { accepted: true, actuallyDelivered: true };
  }
}

export const smsVendorSim = new SmsVendorSimulator();

export function createSmsVendorSimApp(sim: SmsVendorSimulator = smsVendorSim) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.get('/health', (_req, res) => res.json({ status: sim.config.isDown ? 'down' : 'ok', simulator: 'sms-vendor' }));
  app.post('/faults', (req, res) => {
    Object.assign(sim.config, req.body);
    res.json(sim.config);
  });
  return app;
}
