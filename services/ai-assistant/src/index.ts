import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import {
  AuthenticatedRequest,
  correlationMiddleware,
  errorHandler,
  globalBroker,
  globalClock,
  globalRbacAudit,
  requireAuth,
  requirePermission,
  validateBody,
} from '@parikshahub/shared';
import { applicationRepo } from '../../application/src/index.js';
import { paymentRepo } from '../../payment/src/index.js';
import { allocationRepo } from '../../allocation/src/index.js';
import { scanningRepo } from '../../scanning/src/index.js';
import { resultRepo } from '../../results/src/index.js';
import { notificationRepo } from '../../notifications/src/index.js';
import { configRepo } from '../../configuration/src/index.js';

export interface AIProposal {
  id: string;
  proposedBy: string;
  prompt: string;
  configKey: string;
  currentValue: unknown;
  proposedValue: unknown;
  requiresTwoPersonApproval: boolean;
  impactSummary: string;
  status: 'PENDING_CONFIRMATION' | 'CONFIRMED_APPLIED' | 'REJECTED';
  createdAt: string;
}

export interface AIProvider {
  name: string;
  answerOperationalQuestion(question: string): {
    answer: string;
    toolCalls: string[];
    isGeneratedAnalysis: true;
  };
  proposeConfigurationChange(prompt: string): {
    configKey: string;
    proposedValue: unknown;
    impactSummary: string;
  } | null;
}

/**
 * Deterministic Mock AI Provider for local development and repeatable tests.
 * Uses only approved structured repository snapshots — never raw SQL or shell.
 */
export class DeterministicMockAIProvider implements AIProvider {
  name = 'deterministic-mock-ai-v1';

  answerOperationalQuestion(question: string): {
    answer: string;
    toolCalls: string[];
    isGeneratedAnalysis: true;
  } {
    const q = question.toLowerCase();
    const tools: string[] = [];

    if (q.includes('payment') || q.includes('waiting')) {
      tools.push('query_pending_payments');
      const pending = [...applicationRepo.applications.values()].filter((a) => a.status === 'PENDING_PAYMENT').length;
      const settled = [...paymentRepo.payments.values()].filter((p) => p.status === 'SUCCESS').length;
      return {
        answer: `[AI Generated Analysis] There are currently ${pending} applications waiting for payment confirmation and ${settled} settled payments.`,
        toolCalls: tools,
        isGeneratedAnalysis: true,
      };
    }

    if (q.includes('centre') || q.includes('capacity')) {
      tools.push('query_centre_capacity');
      const centres = [...allocationRepo.centres.values()];
      const active = allocationRepo.allocations.filter((a) => a.isActive);
      const nearFull = centres.filter((c) => {
        const used = active.filter((a) => a.centreId === c.id).length;
        return used / (c.totalSeats * 3) >= 0.8;
      });
      return {
        answer: `[AI Generated Analysis] ${centres.length} centres configured; ${nearFull.length} centres are above 80% total shift capacity.`,
        toolCalls: tools,
        isGeneratedAnalysis: true,
      };
    }

    if (q.includes('manual review') || q.includes('sheet')) {
      tools.push('query_manual_review_queue');
      const reviewCount = [...scanningRepo.sheets.values()].filter((s) => s.status === 'MANUAL_REVIEW').length;
      const corruptCount = [...scanningRepo.sheets.values()].filter((s) => s.status === 'CORRUPT').length;
      return {
        answer: `[AI Generated Analysis] ${reviewCount} answer sheets are awaiting manual review, and ${corruptCount} corrupt sheets were isolated.`,
        toolCalls: tools,
        isGeneratedAnalysis: true,
      };
    }

    if (q.includes('queue') || q.includes('backlog')) {
      tools.push('query_broker_stats');
      const stats = globalBroker.getStats();
      return {
        answer: `[AI Generated Analysis] Current broker queue summary: ${JSON.stringify(stats)}`,
        toolCalls: tools,
        isGeneratedAnalysis: true,
      };
    }

    if (q.includes('revision') || q.includes('result')) {
      tools.push('query_result_revisions');
      const revs = resultRepo.revisions.map((r) => `Rev ${r.revisionNumber} (${r.reason})`);
      return {
        answer: `[AI Generated Analysis] Published revisions: ${revs.length ? revs.join(', ') : 'None yet'}.`,
        toolCalls: tools,
        isGeneratedAnalysis: true,
      };
    }

    tools.push('query_platform_overview');
    return {
      answer: `[AI Generated Analysis] Platform summary: ${applicationRepo.candidates.size} users, ${applicationRepo.applications.size} applications, ${notificationRepo.notifications.length} notifications logged.`,
      toolCalls: tools,
      isGeneratedAnalysis: true,
    };
  }

  proposeConfigurationChange(prompt: string): {
    configKey: string;
    proposedValue: unknown;
    impactSummary: string;
  } | null {
    const p = prompt.toLowerCase();
    const numMatch = p.match(/(\d+(?:\.\d+)?)/);
    if (p.includes('application fee') || p.includes('exam fee')) {
      const rupees = numMatch ? Number(numMatch[1]) : 600;
      return {
        configKey: 'financial.exam_fee_paise',
        proposedValue: Math.round(rupees * 100),
        impactSummary: `Updates exam fee to ₹${rupees} (${Math.round(rupees * 100)} paise) for future applications; existing settled payments are untouched.`,
      };
    }
    if (p.includes('objection fee')) {
      const rupees = numMatch ? Number(numMatch[1]) : 150;
      return {
        configKey: 'financial.objection_fee_paise',
        proposedValue: Math.round(rupees * 100),
        impactSummary: `Updates objection fee to ₹${rupees} per question for new objections.`,
      };
    }
    if (p.includes('negative mark')) {
      const val = numMatch ? Number(numMatch[1]) : 0.33;
      return {
        configKey: 'evaluation.negative_marks',
        proposedValue: val,
        impactSummary: `Updates negative marking to -${val} for future scoring runs; historical score records are preserved.`,
      };
    }
    return null;
  }
}

export class AIRepository {
  proposals = new Map<string, AIProposal>();
  provider: AIProvider = new DeterministicMockAIProvider();

  reset(): void {
    this.proposals.clear();
  }
}

export const aiRepo = new AIRepository();

const AskSchema = z.object({ question: z.string().min(3) });
const ProposeSchema = z.object({ prompt: z.string().min(5) });

export function createAIAssistantApp(repo: AIRepository = aiRepo) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(correlationMiddleware);

  app.use((_req, res, next) => {
    if (configRepo.featureFlags.get('ai_copilot') === false) {
      res.status(503).json({ error: 'AI Copilot is currently disabled by administrator configuration' });
      return;
    }
    next();
  });

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'ai-assistant-service', provider: repo.provider.name });
  });

  app.post('/ai/ask', requireAuth, requirePermission('ai:query'), validateBody(AskSchema), (req: AuthenticatedRequest, res) => {
    const { question } = req.body as z.infer<typeof AskSchema>;
    const result = repo.provider.answerOperationalQuestion(question);
    globalRbacAudit.logAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      action: 'AI_QUERY',
      resourceType: 'AICopilot',
      resourceId: 'ask',
      details: { question, toolCalls: result.toolCalls },
      correlationId: req.correlationId,
    });
    res.json(result);
  });

  app.post('/ai/propose-config', requireAuth, requirePermission('ai:propose'), validateBody(ProposeSchema), (req: AuthenticatedRequest, res) => {
    const { prompt } = req.body as z.infer<typeof ProposeSchema>;
    const parsed = repo.provider.proposeConfigurationChange(prompt);
    if (!parsed) {
      res.status(400).json({ error: 'Could not map prompt to a safe, validated configuration key' });
      return;
    }
    const item = configRepo.configs.get(parsed.configKey);
    if (!item) {
      res.status(404).json({ error: 'Target configuration key not found' });
      return;
    }

    const proposal: AIProposal = {
      id: crypto.randomUUID(),
      proposedBy: req.user!.sub,
      prompt,
      configKey: parsed.configKey,
      currentValue: item.value,
      proposedValue: parsed.proposedValue,
      requiresTwoPersonApproval: item.requiresTwoPersonApproval,
      impactSummary: parsed.impactSummary,
      status: 'PENDING_CONFIRMATION',
      createdAt: globalClock.now().toISOString(),
    };
    repo.proposals.set(proposal.id, proposal);
    globalRbacAudit.logAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      action: 'AI_CONFIG_PROPOSED',
      resourceType: 'AIActionProposal',
      resourceId: proposal.id,
      details: { configKey: proposal.configKey, proposedValue: proposal.proposedValue },
      correlationId: req.correlationId,
    });
    res.status(201).json(proposal);
  });

  app.post('/ai/proposals/:id/confirm', requireAuth, requirePermission('config:write'), (req: AuthenticatedRequest, res) => {
    const proposal = repo.proposals.get(String(req.params.id));
    if (!proposal || proposal.status !== 'PENDING_CONFIRMATION') {
      res.status(404).json({ error: 'Pending AI proposal not found' });
      return;
    }
    const item = configRepo.configs.get(proposal.configKey);
    if (!item) {
      res.status(404).json({ error: 'Configuration key not found' });
      return;
    }

    const now = globalClock.now().toISOString();
    const nextVer = item.versions.length + 1;
    // If two-person approval is required, create PENDING_APPROVAL version in Configuration Service
    if (item.requiresTwoPersonApproval) {
      item.versions.push({
        version: nextVer,
        value: proposal.proposedValue,
        previousValue: item.value,
        reason: `AI Proposal (${proposal.id}): ${proposal.prompt}`,
        updatedBy: req.user!.sub,
        approvedBy: null,
        status: 'PENDING_APPROVAL',
        createdAt: now,
      });
      proposal.status = 'CONFIRMED_APPLIED';
      res.json({
        proposal,
        configStatus: 'pending_two_person_approval',
        pendingVersion: nextVer,
      });
      return;
    }

    item.value = proposal.proposedValue;
    item.currentVersion = nextVer;
    proposal.status = 'CONFIRMED_APPLIED';
    res.json({ proposal, configStatus: 'active', item });
  });

  app.use(errorHandler);
  return app;
}
