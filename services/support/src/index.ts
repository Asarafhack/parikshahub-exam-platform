import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import {
  AuthenticatedRequest,
  correlationMiddleware,
  errorHandler,
  globalClock,
  requireAuth,
  requirePermission,
  validateBody,
} from '@parikshahub/shared';

export interface SupportMessage {
  id: string;
  authorId: string;
  authorRole: string;
  body: string;
  isInternalNote: boolean;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  candidateId: string;
  category: 'PAYMENT' | 'ADMIT_CARD' | 'ALLOCATION' | 'RESULT_DISPUTE' | 'GENERAL';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'OPEN' | 'IN_PROGRESS' | 'ESCALATED' | 'RESOLVED';
  subject: string;
  assignedTo: string | null;
  slaDueAt: string;
  messages: SupportMessage[];
  createdAt: string;
  updatedAt: string;
}

export class SupportRepository {
  tickets = new Map<string, SupportTicket>();
  kbArticles = [
    { id: 'kb-1', title: 'What to do if payment timed out?', body: 'Wait 15 minutes or click Reconcile Status; you will never be charged twice.' },
    { id: 'kb-2', title: 'Why was my admit card QR rejected?', body: 'If you updated your photo or your centre changed, download the latest card version.' },
    { id: 'kb-3', title: 'How is normalisation calculated?', body: 'N = ((R - shift_mean) / shift_sd) * overall_sd + overall_mean, rounded to 2 decimals.' },
  ];

  reset(): void {
    this.tickets.clear();
  }
}

export const supportRepo = new SupportRepository();

const CreateTicketSchema = z.object({
  category: z.enum(['PAYMENT', 'ADMIT_CARD', 'ALLOCATION', 'RESULT_DISPUTE', 'GENERAL']),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']).default('MEDIUM'),
  subject: z.string().min(4),
  message: z.string().min(4),
});

const ReplySchema = z.object({
  body: z.string().min(2),
  isInternalNote: z.boolean().default(false),
});

export function createSupportApp(repo: SupportRepository = supportRepo) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'support-service' });
  });

  app.get('/support/kb', (_req, res) => {
    res.json({ articles: repo.kbArticles });
  });

  app.post('/support/tickets', requireAuth, validateBody(CreateTicketSchema), (req: AuthenticatedRequest, res) => {
    const body = req.body as z.infer<typeof CreateTicketSchema>;
    const now = globalClock.now();
    const slaHours = body.priority === 'URGENT' ? 4 : body.priority === 'HIGH' ? 12 : 24;
    const ticket: SupportTicket = {
      id: crypto.randomUUID(),
      candidateId: req.user!.sub,
      category: body.category,
      priority: body.priority,
      status: 'OPEN',
      subject: body.subject,
      assignedTo: null,
      slaDueAt: new Date(now.getTime() + slaHours * 3600 * 1000).toISOString(),
      messages: [
        {
          id: crypto.randomUUID(),
          authorId: req.user!.sub,
          authorRole: req.user!.role,
          body: body.message,
          isInternalNote: false,
          createdAt: now.toISOString(),
        },
      ],
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };
    repo.tickets.set(ticket.id, ticket);
    res.status(201).json(ticket);
  });

  app.get('/support/tickets', requireAuth, requirePermission('support:read'), (req: AuthenticatedRequest, res) => {
    const all = [...repo.tickets.values()];
    if (req.user!.role === 'CANDIDATE') {
      // Mask internal notes from candidates!
      const mine = all
        .filter((t) => t.candidateId === req.user!.sub)
        .map((t) => ({ ...t, messages: t.messages.filter((m) => !m.isInternalNote) }));
      res.json({ tickets: mine });
      return;
    }
    res.json({ tickets: all });
  });

  app.post('/support/tickets/:id/reply', requireAuth, requirePermission('support:reply'), validateBody(ReplySchema), (req: AuthenticatedRequest, res) => {
    const ticket = repo.tickets.get(String(req.params.id));
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    if (req.user!.role === 'CANDIDATE' && ticket.candidateId !== req.user!.sub) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }
    const { body, isInternalNote } = req.body as z.infer<typeof ReplySchema>;
    if (isInternalNote && req.user!.role === 'CANDIDATE') {
      res.status(403).json({ error: 'Candidates cannot create internal notes' });
      return;
    }
    const now = globalClock.now().toISOString();
    ticket.messages.push({
      id: crypto.randomUUID(),
      authorId: req.user!.sub,
      authorRole: req.user!.role,
      body,
      isInternalNote,
      createdAt: now,
    });
    if (ticket.status === 'OPEN' && req.user!.role !== 'CANDIDATE') {
      ticket.status = 'IN_PROGRESS';
    }
    ticket.updatedAt = now;
    res.json(ticket);
  });

  app.post('/support/tickets/:id/escalate', requireAuth, requirePermission('support:manage'), (req, res) => {
    const ticket = repo.tickets.get(String(req.params.id));
    if (!ticket) {
      res.status(404).json({ error: 'Ticket not found' });
      return;
    }
    ticket.status = 'ESCALATED';
    ticket.priority = 'URGENT';
    ticket.updatedAt = globalClock.now().toISOString();
    res.json(ticket);
  });

  app.use(errorHandler);
  return app;
}
