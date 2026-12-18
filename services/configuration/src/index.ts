import crypto from 'node:crypto';
import express from 'express';
import cors from 'cors';
import { z } from 'zod';
import {
  AuthenticatedRequest,
  Permission,
  correlationMiddleware,
  errorHandler,
  globalClock,
  globalRbacAudit,
  requireAuth,
  requirePermission,
  validateBody,
} from '@parikshahub/shared';

export type ConfigCategory =
  | 'EXAMINATION'
  | 'FINANCIAL'
  | 'ALLOCATION'
  | 'EVALUATION'
  | 'NOTIFICATION'
  | 'PLATFORM';

export interface ConfigVersionRecord {
  version: number;
  value: unknown;
  previousValue: unknown;
  reason: string;
  updatedBy: string;
  approvedBy: string | null;
  status: 'ACTIVE' | 'PENDING_APPROVAL' | 'SUPERSEDED' | 'ROLLED_BACK';
  createdAt: string;
}

export interface ConfigItem {
  key: string;
  category: ConfigCategory;
  type: 'number' | 'boolean' | 'string' | 'json';
  value: unknown;
  defaultValue: unknown;
  description: string;
  requiresTwoPersonApproval: boolean;
  currentVersion: number;
  versions: ConfigVersionRecord[];
}

export interface WorkflowStage {
  id: string;
  name: string;
  order: number;
  enabled: boolean;
  requiresApproval: boolean;
  notifyOnEnter: boolean;
}

export class ConfigurationRepository {
  configs = new Map<string, ConfigItem>();
  featureFlags = new Map<string, boolean>();
  workflowStages: WorkflowStage[] = [];

  constructor() {
    this.seedDefaults();
  }

  seedDefaults(): void {
    const defaults: Omit<ConfigItem, 'currentVersion' | 'versions'>[] = [
      {
        key: 'financial.exam_fee_paise',
        category: 'FINANCIAL',
        type: 'number',
        value: 50000,
        defaultValue: 50000,
        description: 'Standard examination fee in paise (₹500)',
        requiresTwoPersonApproval: true,
      },
      {
        key: 'financial.objection_fee_paise',
        category: 'FINANCIAL',
        type: 'number',
        value: 10000,
        defaultValue: 10000,
        description: 'Objection fee per question in paise (₹100)',
        requiresTwoPersonApproval: true,
      },
      {
        key: 'evaluation.positive_marks',
        category: 'EVALUATION',
        type: 'number',
        value: 1,
        defaultValue: 1,
        description: 'Marks awarded for each correct answer',
        requiresTwoPersonApproval: true,
      },
      {
        key: 'evaluation.negative_marks',
        category: 'EVALUATION',
        type: 'number',
        value: 0.25,
        defaultValue: 0.25,
        description: 'Marks deducted for each wrong answer',
        requiresTwoPersonApproval: true,
      },
      {
        key: 'examination.title',
        category: 'EXAMINATION',
        type: 'string',
        value: 'Saptagiri State Combined Recruitment Examination 2026',
        defaultValue: 'Saptagiri State Combined Recruitment Examination 2026',
        description: 'Official examination title',
        requiresTwoPersonApproval: false,
      },
      {
        key: 'allocation.max_centre_capacity',
        category: 'ALLOCATION',
        type: 'number',
        value: 1200,
        defaultValue: 1200,
        description: 'Maximum seats allowed per examination centre',
        requiresTwoPersonApproval: false,
      },
      {
        key: 'notification.sms_rate_limit_per_sec',
        category: 'NOTIFICATION',
        type: 'number',
        value: 100,
        defaultValue: 100,
        description: 'Max SMS messages dispatched per second',
        requiresTwoPersonApproval: false,
      },
      {
        key: 'platform.ai_copilot_enabled',
        category: 'PLATFORM',
        type: 'boolean',
        value: true,
        defaultValue: true,
        description: 'Enable or disable AI Admin Copilot features',
        requiresTwoPersonApproval: false,
      },
      {
        key: 'platform.maintenance_mode',
        category: 'PLATFORM',
        type: 'boolean',
        value: false,
        defaultValue: false,
        description: 'Put candidate portal into read-only maintenance mode',
        requiresTwoPersonApproval: true,
      },
    ];

    const now = new Date().toISOString();
    for (const d of defaults) {
      this.configs.set(d.key, {
        ...d,
        currentVersion: 1,
        versions: [
          {
            version: 1,
            value: d.value,
            previousValue: null,
            reason: 'Initial system default',
            updatedBy: 'system',
            approvedBy: 'system',
            status: 'ACTIVE',
            createdAt: now,
          },
        ],
      });
    }

    this.featureFlags.set('ai_copilot', true);
    this.featureFlags.set('whatsapp_fallback', true);
    this.featureFlags.set('candidate_self_photo_update', true);

    this.workflowStages = [
      { id: 'wf-1', name: 'Registered', order: 1, enabled: true, requiresApproval: false, notifyOnEnter: true },
      { id: 'wf-2', name: 'Application Submitted', order: 2, enabled: true, requiresApproval: false, notifyOnEnter: true },
      { id: 'wf-3', name: 'Payment Confirmed', order: 3, enabled: true, requiresApproval: false, notifyOnEnter: true },
      { id: 'wf-4', name: 'Centre Allocated', order: 4, enabled: true, requiresApproval: true, notifyOnEnter: true },
      { id: 'wf-5', name: 'Admit Card Generated', order: 5, enabled: true, requiresApproval: false, notifyOnEnter: true },
      { id: 'wf-6', name: 'Evaluation Completed', order: 6, enabled: true, requiresApproval: true, notifyOnEnter: false },
      { id: 'wf-7', name: 'Result Published', order: 7, enabled: true, requiresApproval: true, notifyOnEnter: true },
    ];
  }

  reset(): void {
    this.configs.clear();
    this.featureFlags.clear();
    this.workflowStages = [];
    this.seedDefaults();
  }
}

export const configRepo = new ConfigurationRepository();

const UpdateConfigSchema = z.object({
  value: z.unknown(),
  reason: z.string().min(3),
});

const CreateRoleSchema = z.object({
  name: z.string().min(3).regex(/^[A-Z0-9_]+$/),
  permissions: z.array(z.string()).min(1),
  scopedDepartments: z.array(z.string()).optional(),
  scopedDistricts: z.array(z.string()).optional(),
});

export function createConfigurationApp(repo: ConfigurationRepository = configRepo) {
  const app = express();
  app.use(cors());
  app.use(express.json());
  app.use(correlationMiddleware);

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'configuration-service' });
  });

  app.get('/config', requireAuth, requirePermission('config:read'), (_req, res) => {
    res.json({
      configs: [...repo.configs.values()],
      featureFlags: Object.fromEntries(repo.featureFlags.entries()),
      workflowStages: repo.workflowStages,
    });
  });

  app.put('/config/:key', requireAuth, requirePermission('config:write'), validateBody(UpdateConfigSchema), (req: AuthenticatedRequest, res) => {
    const key = String(req.params.key);
    const item = repo.configs.get(key);
    if (!item) {
      res.status(404).json({ error: `Unknown configuration key: ${key}` });
      return;
    }

    const { value, reason } = req.body as z.infer<typeof UpdateConfigSchema>;
    if (typeof value !== item.type) {
      res.status(400).json({ error: `Invalid type for ${key}: expected ${item.type}` });
      return;
    }
    if (item.type === 'number' && (value as number) < 0) {
      res.status(400).json({ error: `Numeric configuration ${key} cannot be negative` });
      return;
    }

    const now = globalClock.now().toISOString();
    const nextVer = item.versions.length + 1;

    if (item.requiresTwoPersonApproval) {
      const pending: ConfigVersionRecord = {
        version: nextVer,
        value,
        previousValue: item.value,
        reason,
        updatedBy: req.user!.sub,
        approvedBy: null,
        status: 'PENDING_APPROVAL',
        createdAt: now,
      };
      item.versions.push(pending);
      globalRbacAudit.logAudit({
        actorId: req.user!.sub,
        actorRole: req.user!.role,
        action: 'CONFIG_PROPOSED',
        resourceType: 'SystemConfiguration',
        resourceId: key,
        details: { version: nextVer, previousValue: item.value, proposedValue: value, reason },
        correlationId: req.correlationId,
      });
      res.status(202).json({ status: 'pending_approval', key, pendingVersion: pending });
      return;
    }

    const prev = item.value;
    item.value = value;
    item.currentVersion = nextVer;
    for (const v of item.versions) {
      if (v.status === 'ACTIVE') v.status = 'SUPERSEDED';
    }
    const active: ConfigVersionRecord = {
      version: nextVer,
      value,
      previousValue: prev,
      reason,
      updatedBy: req.user!.sub,
      approvedBy: req.user!.sub,
      status: 'ACTIVE',
      createdAt: now,
    };
    item.versions.push(active);
    globalRbacAudit.logAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      action: 'CONFIG_UPDATED',
      resourceType: 'SystemConfiguration',
      resourceId: key,
      details: { version: nextVer, previousValue: prev, newValue: value, reason },
      correlationId: req.correlationId,
    });
    res.json({ status: 'active', item });
  });

  // Two-person approval for sensitive configuration changes
  app.post('/config/:key/approve/:version', requireAuth, requirePermission('config:approve'), (req: AuthenticatedRequest, res) => {
    const key = String(req.params.key);
    const verNum = Number(req.params.version);
    const item = repo.configs.get(key);
    if (!item) {
      res.status(404).json({ error: 'Config not found' });
      return;
    }
    const target = item.versions.find((v) => v.version === verNum && v.status === 'PENDING_APPROVAL');
    if (!target) {
      res.status(404).json({ error: 'Pending version not found' });
      return;
    }
    if (target.updatedBy === req.user!.sub) {
      res.status(403).json({ error: 'Two-person rule: proposer cannot approve their own sensitive change' });
      return;
    }
    for (const v of item.versions) {
      if (v.status === 'ACTIVE') v.status = 'SUPERSEDED';
    }
    target.status = 'ACTIVE';
    target.approvedBy = req.user!.sub;
    item.value = target.value;
    item.currentVersion = target.version;

    globalRbacAudit.logAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      action: 'CONFIG_APPROVED',
      resourceType: 'SystemConfiguration',
      resourceId: key,
      details: { version: verNum, newValue: target.value },
      correlationId: req.correlationId,
    });
    res.json({ status: 'approved', item });
  });

  // Rollback to any previous version
  app.post('/config/:key/rollback/:version', requireAuth, requirePermission('config:write'), (req: AuthenticatedRequest, res) => {
    const key = String(req.params.key);
    const targetVer = Number(req.params.version);
    const item = repo.configs.get(key);
    if (!item) {
      res.status(404).json({ error: 'Config not found' });
      return;
    }
    const found = item.versions.find((v) => v.version === targetVer);
    if (!found) {
      res.status(404).json({ error: 'Target version not found' });
      return;
    }
    const prev = item.value;
    for (const v of item.versions) {
      if (v.status === 'ACTIVE') v.status = 'ROLLED_BACK';
    }
    const nextVer = item.versions.length + 1;
    item.value = found.value;
    item.currentVersion = nextVer;
    item.versions.push({
      version: nextVer,
      value: found.value,
      previousValue: prev,
      reason: `Rollback to v${targetVer}`,
      updatedBy: req.user!.sub,
      approvedBy: req.user!.sub,
      status: 'ACTIVE',
      createdAt: globalClock.now().toISOString(),
    });
    globalRbacAudit.logAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      action: 'CONFIG_ROLLED_BACK',
      resourceType: 'SystemConfiguration',
      resourceId: key,
      details: { rolledBackTo: targetVer, newVersion: nextVer, value: found.value },
      correlationId: req.correlationId,
    });
    res.json({ status: 'rolled_back', item });
  });

  // Feature flags & Workflow stages
  app.put('/feature-flags/:flag', requireAuth, requirePermission('config:write'), (req: AuthenticatedRequest, res) => {
    const flag = String(req.params.flag);
    const enabled = Boolean((req.body as { enabled?: boolean }).enabled);
    repo.featureFlags.set(flag, enabled);
    globalRbacAudit.logAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      action: 'FEATURE_FLAG_TOGGLED',
      resourceType: 'FeatureFlag',
      resourceId: flag,
      details: { enabled },
      correlationId: req.correlationId,
    });
    res.json({ flag, enabled });
  });

  app.put('/workflow/stages/:id', requireAuth, requirePermission('config:write'), (req, res) => {
    const stage = repo.workflowStages.find((s) => s.id === req.params.id);
    if (!stage) {
      res.status(404).json({ error: 'Workflow stage not found' });
      return;
    }
    const body = req.body as Partial<WorkflowStage>;
    if (typeof body.enabled === 'boolean') stage.enabled = body.enabled;
    if (typeof body.requiresApproval === 'boolean') stage.requiresApproval = body.requiresApproval;
    if (typeof body.notifyOnEnter === 'boolean') stage.notifyOnEnter = body.notifyOnEnter;
    res.json(stage);
  });

  // Custom Roles & Permissions Management
  app.get('/rbac/roles', requireAuth, requirePermission('roles:manage'), (_req, res) => {
    res.json({ roles: [...globalRbacAudit.roles.values()] });
  });

  app.post('/rbac/roles', requireAuth, requirePermission('roles:manage'), validateBody(CreateRoleSchema), (req: AuthenticatedRequest, res) => {
    const body = req.body as z.infer<typeof CreateRoleSchema>;
    if (globalRbacAudit.roles.has(body.name)) {
      res.status(409).json({ error: 'Role already exists' });
      return;
    }
    const roleDef = {
      name: body.name,
      permissions: body.permissions as Permission[],
      isSystem: false,
      scopedDepartments: body.scopedDepartments,
      scopedDistricts: body.scopedDistricts,
    };
    globalRbacAudit.roles.set(body.name, roleDef);
    globalRbacAudit.logAudit({
      actorId: req.user!.sub,
      actorRole: req.user!.role,
      action: 'ROLE_CREATED',
      resourceType: 'Role',
      resourceId: body.name,
      details: { permissions: body.permissions },
      correlationId: req.correlationId,
    });
    res.status(201).json(roleDef);
  });

  app.post('/rbac/assign', requireAuth, requirePermission('roles:manage'), (req: AuthenticatedRequest, res) => {
    const { userId, roleName } = req.body as { userId: string; roleName: string };
    if (!globalRbacAudit.roles.has(roleName)) {
      res.status(404).json({ error: 'Role not found' });
      return;
    }
    const current = globalRbacAudit.userCustomRoles.get(userId) ?? [];
    if (!current.includes(roleName)) current.push(roleName);
    globalRbacAudit.userCustomRoles.set(userId, current);
    res.json({ userId, assignedRoles: current });
  });

  app.get('/audit-logs', requireAuth, requirePermission('audit:read'), (_req, res) => {
    res.json({ logs: [...globalRbacAudit.auditLogs].reverse() });
  });

  app.use(errorHandler);
  return app;
}
