import type { z } from 'zod';
import type { AuthenticatedRequest } from '../identity/rbac.js';
import {
  BusinessTransactions,
  activeProject,
  conflict,
  event,
  missing,
  type BusinessContext,
} from '../business/context.js';
import { patchChanges } from '../business/patch.js';
import { pageArgs, pageResult } from '../business/validation.js';
import { requireCoherentApprovalPolicy } from './approval-policies.rules.js';
import type {
  createPolicySchema,
  editPolicySchema,
  listPoliciesSchema,
} from './approval-policies.validation.js';

export async function requireRiskPlan(
  context: BusinessContext,
  policy: { risk_threshold: number | null; block_high_risk: boolean },
) {
  if (policy.risk_threshold === null && !policy.block_high_risk) return;
  const subscription = missing(
    await context.tx.subscriptions.findFirst({
      where: { organization_id: context.organizationId },
      include: { plans: true },
    }),
  );
  if (!subscription.plans.risk_intelligence || !subscription.plans.automated_risk_policies)
    conflict('El plan no permite políticas automáticas de riesgo.');
}

export class ApprovalPoliciesService {
  constructor(private readonly transactions: BusinessTransactions) {}
  list(identity: AuthenticatedRequest, input: z.infer<typeof listPoliciesSchema>) {
    return this.transactions.run(identity, 'policy.read', false, async ({ tx }) => {
      if (input.environmentId)
        missing(await tx.environments.findFirst({ where: { id: input.environmentId } }));
      const where = {
        ...(input.environmentId ? { environment_id: input.environmentId } : {}),
        ...(input.isActive !== undefined ? { is_active: input.isActive } : {}),
      };
      const [items, total] = await Promise.all([
        tx.approval_policies.findMany({
          where,
          ...pageArgs(input),
          orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        }),
        tx.approval_policies.count({ where }),
      ]);
      return pageResult(items, total, input);
    });
  }
  detail(identity: AuthenticatedRequest, id: string) {
    return this.transactions.run(identity, 'policy.read', false, async ({ tx }) =>
      missing(await tx.approval_policies.findFirst({ where: { id } })),
    );
  }
  current(identity: AuthenticatedRequest, projectId: string, environmentId: string) {
    return this.transactions.run(identity, 'policy.read', false, async ({ tx }) => {
      missing(
        await tx.environments.findFirst({ where: { id: environmentId, project_id: projectId } }),
      );
      return {
        policy: await tx.approval_policies.findFirst({
          where: { environment_id: environmentId, is_active: true },
        }),
      };
    });
  }
  create(identity: AuthenticatedRequest, input: z.infer<typeof createPolicySchema>) {
    return this.transactions.run(identity, 'policy.manage', true, async (context) => {
      const environment = missing(
        await context.tx.environments.findFirst({ where: { id: input.environmentId } }),
      );
      await activeProject(context, environment.project_id);
      if (!environment.is_active) conflict('El ambiente debe estar activo.');
      const data = {
        organization_id: context.organizationId,
        environment_id: environment.id,
        required_approvals: input.requiredApprovals,
        prevent_self_approval: input.preventSelfApproval,
        require_operator: input.requireOperator,
        risk_threshold: input.riskThreshold,
        block_high_risk: input.blockHighRisk,
        is_active: input.isActive,
        created_by_membership_id: context.actor.id,
      };
      requireCoherentApprovalPolicy(data);
      await requireRiskPlan(context, data);
      const policy = await context.tx.approval_policies.create({ data });
      await event(context, 'approval_policy', policy.id, 'create', {
        environmentId: environment.id,
        requiredApprovals: policy.required_approvals,
        isActive: policy.is_active,
      });
      return policy;
    });
  }
  edit(identity: AuthenticatedRequest, id: string, input: z.infer<typeof editPolicySchema>) {
    return this.transactions.run(identity, 'policy.manage', true, async (context) => {
      const current = missing(await context.tx.approval_policies.findFirst({ where: { id } }));
      const patch = patchChanges(
        current,
        {
          required_approvals: input.requiredApprovals,
          prevent_self_approval: input.preventSelfApproval,
          require_operator: input.requireOperator,
          risk_threshold: input.riskThreshold,
          block_high_risk: input.blockHighRisk,
        },
        [
          'required_approvals',
          'prevent_self_approval',
          'require_operator',
          'risk_threshold',
          'block_high_risk',
        ],
      );
      const proposed = { ...current, ...patch.data };
      requireCoherentApprovalPolicy(proposed);
      await requireRiskPlan(context, proposed);
      if (!patch.hasChanges) return current;
      const policy = await context.tx.approval_policies.update({ where: { id }, data: patch.data });
      await event(context, 'approval_policy', id, 'edit', patch.metadata);
      return policy;
    });
  }
  activate(identity: AuthenticatedRequest, id: string, active: boolean) {
    return this.transactions.run(identity, 'policy.manage', true, async (context) => {
      const current = missing(await context.tx.approval_policies.findFirst({ where: { id } }));
      if (active) {
        requireCoherentApprovalPolicy(current);
        const environment = missing(
          await context.tx.environments.findFirst({ where: { id: current.environment_id } }),
        );
        await activeProject(context, environment.project_id);
        if (!environment.is_active || !current.prevent_self_approval)
          conflict('La política o el ambiente no están habilitados.');
        await requireRiskPlan(context, current);
      }
      if (current.is_active === active) return current;
      const policy = await context.tx.approval_policies.update({
        where: { id },
        data: { is_active: active },
      });
      await event(context, 'approval_policy', id, active ? 'activate' : 'deactivate', {
        previousActive: current.is_active,
        isActive: active,
      });
      return policy;
    });
  }
}
