import express from 'express';
import cors from 'cors';

export interface WhatsappFaultConfig {
  delayedReceiptMs: number;
  isDown: boolean;
}

export class WhatsappVendorSimulator {
  config: WhatsappFaultConfig = {
    delayedReceiptMs: 0,
    isDown: false,
  };
  delivered: { candidateId: string; message: string; sentAt: string }[] = [];

  reset(): void {
    this.config = { delayedReceiptMs: 0, isDown: false };
    this.delivered = [];
  }

  send(candidateId: string, message: string): { accepted: boolean; receiptPending: boolean } {
    if (this.config.isDown) {
      throw new Error('WhatsApp Vendor unavailable');
    }
    this.delivered.push({ candidateId, message, sentAt: new Date().toISOString() });
    return { accepted: true, receiptPending: this.config.delayedReceiptMs > 0 };
  }
}

export const whatsappVendorSim = new WhatsappVendorSimulator();

export function createWhatsappVendorSimApp(sim: WhatsappVendorSimulator = whatsappVendorSim) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.get('/health', (_req, res) => res.json({ status: sim.config.isDown ? 'down' : 'ok', simulator: 'whatsapp-vendor' }));
  app.post('/faults', (req, res) => {
    Object.assign(sim.config, req.body);
    res.json(sim.config);
  });
  return app;
}
