import type { Request, Response, NextFunction } from 'express';
import type { ZodSchema } from 'zod';
import { newCorrelationId } from './logger.js';
import type { AuthenticatedRequest } from './auth.js';

export function correlationMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const cid = (req.headers['x-correlation-id'] as string | undefined) ?? newCorrelationId();
  req.correlationId = cid;
  res.setHeader('x-correlation-id', cid);
  next();
}

export function validateBody<T>(schema: ZodSchema<T>) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        error: 'Validation failed',
        details: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
      return;
    }
    req.body = parsed.data;
    next();
  };
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  const message = err instanceof Error ? err.message : 'Internal server error';
  const status = (err as { status?: number })?.status ?? 500;
  res.status(status).json({ error: message });
}
