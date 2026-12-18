import crypto from 'node:crypto';
import type { Response, NextFunction } from 'express';
import type { AuthenticatedRequest, UserRole } from './auth.js';

export type Permission =
  | 'config:read'
  | 'config:write'
  | 'config:approve'
  | 'roles:manage'
  | 'recruitment:manage'
  | 'allocation:run'
  | 'results:publish'
  | 'payments:view'
  | 'payments:refund'
  | 'support:read'
  | 'support:reply'
  | 'support:manage'
  | 'ai:query'
  | 'ai:propose'
  | 'audit:read';

export interface RoleDefinition {
  name: string;
  permissions: Permission[];
  isSystem: boolean;
  scopedDepartments?: string[];
  scopedDistricts?: string[];
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  actorRole: string;
  action: string;
  resourceType: string;
  resourceId: string;
  details: Record<string, unknown>;
  correlationId?: string;
  createdAt: string;
}

export class RbacAndAuditStore {
  roles = new Map<string, RoleDefinition>();
  userCustomRoles = new Map<string, string[]>(); // userId -> role names
  auditLogs: AuditLogEntry[] = [];

  constructor() {
    this.seedDefaults();
  }

  seedDefaults(): void {
    const defaults: RoleDefinition[] = [
      {
        name: 'SUPER_ADMIN',
        isSystem: true,
        permissions: [
          'config:read', 'config:write', 'config:approve', 'roles:manage',
          'recruitment:manage', 'allocation:run', 'results:publish',
          'payments:view', 'payments:refund', 'support:read', 'support:reply',
          'support:manage', 'ai:query', 'ai:propose', 'audit:read',
        ],
      },
      {
        name: 'ADMIN',
        isSystem: true,
        permissions: [
          'config:read', 'config:write', 'config:approve', 'roles:manage',
          'recruitment:manage', 'allocation:run', 'results:publish',
          'payments:view', 'payments:refund', 'support:read', 'support:reply',
          'support:manage', 'ai:query', 'ai:propose', 'audit:read',
        ],
      },
      {
        name: 'EXAM_CONTROLLER',
        isSystem: true,
        permissions: ['config:read', 'recruitment:manage', 'allocation:run', 'results:publish', 'ai:query', 'audit:read'],
      },
      {
        name: 'FINANCE_OFFICER',
        isSystem: true,
        permissions: ['config:read', 'payments:view', 'payments:refund', 'ai:query', 'audit:read'],
      },
      {
        name: 'CENTRE_OPERATOR',
        isSystem: true,
        permissions: ['config:read'],
      },
      {
        name: 'EVALUATOR',
        isSystem: true,
        permissions: ['config:read'],
      },
      {
        name: 'RECRUITING_DEPARTMENT',
        isSystem: true,
        permissions: ['config:read'],
      },
      {
        name: 'SUPPORT_MANAGER',
        isSystem: true,
        permissions: ['support:read', 'support:reply', 'support:manage', 'ai:query'],
      },
      {
        name: 'SUPPORT_AGENT',
        isSystem: true,
        permissions: ['support:read', 'support:reply'],
      },
      {
        name: 'HELPDESK_OPERATOR',
        isSystem: true,
        permissions: ['support:read', 'support:reply'],
      },
      {
        name: 'CANDIDATE',
        isSystem: true,
        permissions: ['support:read', 'support:reply'],
      },
    ];
    for (const r of defaults) {
      this.roles.set(r.name, r);
    }
  }

  getEffectivePermissions(userId: string, baseRole: UserRole | string): Set<Permission> {
    const perms = new Set<Permission>();
    const base = this.roles.get(baseRole);
    if (base) {
      for (const p of base.permissions) perms.add(p);
    }
    const extra = this.userCustomRoles.get(userId) ?? [];
    for (const rName of extra) {
      const def = this.roles.get(rName);
      if (def) {
        for (const p of def.permissions) perms.add(p);
      }
    }
    return perms;
  }

  logAudit(entry: Omit<AuditLogEntry, 'id' | 'createdAt'>): AuditLogEntry {
    const full: AuditLogEntry = {
      ...entry,
      id: crypto.randomUUID(),
      createdAt: new Date().toISOString(),
    };
    this.auditLogs.push(full);
    return full;
  }

  reset(): void {
    this.roles.clear();
    this.userCustomRoles.clear();
    this.auditLogs = [];
    this.seedDefaults();
  }
}

export const globalRbacAudit = new RbacAndAuditStore();

export function requirePermission(perm: Permission) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    const effective = globalRbacAudit.getEffectivePermissions(req.user.sub, req.user.role);
    if (!effective.has(perm)) {
      res.status(403).json({ error: `Forbidden: missing permission '${perm}'` });
      return;
    }
    next();
  };
}
