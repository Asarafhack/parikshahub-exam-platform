import express from 'express';
import cors from 'cors';

export interface PaymentGatewayFaultConfig {
  timeoutMode: boolean;
  duplicateCallbackCount: number;
  delayMs: number;
  disagreeStatusQuery: boolean;
  isDown: boolean;
}

export class PaymentGatewaySimulator {
  config: PaymentGatewayFaultConfig = {
    timeoutMode: false,
    duplicateCallbackCount: 1,
    delayMs: 0,
    disagreeStatusQuery: false,
    isDown: false,
  };
  settledRefs = new Map<string, 'SUCCESS' | 'FAILED'>();

  reset(): void {
    this.config = {
      timeoutMode: false,
      duplicateCallbackCount: 1,
      delayMs: 0,
      disagreeStatusQuery: false,
      isDown: false,
    };
    this.settledRefs.clear();
  }

  queryStatus(gatewayRef: string): 'SUCCESS' | 'FAILED' | 'PENDING' {
    if (this.config.disagreeStatusQuery) return 'SUCCESS';
    return this.settledRefs.get(gatewayRef) ?? 'PENDING';
  }
}

export const paymentGatewaySim = new PaymentGatewaySimulator();

export function createPaymentGatewaySimApp(sim: PaymentGatewaySimulator = paymentGatewaySim) {
  const app = express();
  app.use(cors());
  app.use(express.json());

  app.get('/health', (_req, res) => {
    res.status(sim.config.isDown ? 503 : 200).json({ status: sim.config.isDown ? 'down' : 'ok', simulator: 'payment-gateway' });
  });

  app.post('/faults', (req, res) => {
    Object.assign(sim.config, req.body);
    res.json(sim.config);
  });

  app.get('/status/:gatewayRef', (req, res) => {
    if (sim.config.isDown) {
      res.status(503).json({ error: 'Gateway down' });
      return;
    }
    res.json({ gatewayRef: req.params.gatewayRef, status: sim.queryStatus(String(req.params.gatewayRef)) });
  });

  return app;
}
