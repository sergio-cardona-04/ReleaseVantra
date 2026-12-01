import type { Prisma } from '../../generated/prisma/client.js';
import { conflict, missing, type BusinessContext } from '../business/context.js';
import { requireRiskPlan } from '../approval-policies/approval-policies.service.js';
import {
  policySnapshotSchema,
  type PolicySnapshot,
} from '../approval-policies/approval-policies.validation.js';

export function requestVisibility(context: BusinessContext): Prisma.deployment_requestsWhereInput {
  if (context.actor.role === 'DEVELOPER') return { requested_by_membership_id: context.actor.id };
  if (context.actor.role === 'OPERATOR') return { status: 'APPROVED' };
  return {};
}
export async function requestOf(context: BusinessContext, id: string, lock = false) {
  if (lock)
    await context.tx
      .$queryRaw`SELECT id FROM public.deployment_requests WHERE id=${id}::uuid FOR UPDATE`;
  return missing(
    await context.tx.deployment_requests.findFirst({
      where: { id, ...requestVisibility(context) },
    }),
  );
}
export function snapshotOf(request: {
  policy_snapshot: unknown;
  required_approvals_snapshot: number;
}) {
  const result = policySnapshotSchema.safeParse(request.policy_snapshot);
  if (!result.success || result.data.requiredApprovals !== request.required_approvals_snapshot)
    conflict('La solicitud no contiene un snapshot de aprobación compatible.');
  return result.data;
}
export async function requireRiskEvidence(
  context: BusinessContext,
  request: { id: string; submitted_at: Date },
  snapshot: PolicySnapshot,
) {
  const policy = {
    risk_threshold: snapshot.riskThreshold,
    block_high_risk: snapshot.blockHighRisk,
  };
  if (policy.risk_threshold === null && !policy.block_high_risk) return;
  await requireRiskPlan(context, policy);
  const evidence = await context.tx.risk_assessments.findFirst({
    where: {
      deployment_request_id: request.id,
      evaluated_at: { gte: request.submitted_at, lte: new Date() },
    },
    orderBy: [{ evaluated_at: 'desc' }, { id: 'desc' }],
  });
  if (!evidence || !evidence.algorithm_version.trim())
    conflict('Falta evidencia vigente de evaluación de riesgo.');
  if (
    evidence.policy_action === 'BLOCK' ||
    (snapshot.riskThreshold !== null && evidence.score > snapshot.riskThreshold) ||
    (snapshot.blockHighRisk && ['HIGH', 'CRITICAL'].includes(evidence.risk_level))
  )
    conflict('La evaluación de riesgo bloquea la aprobación.');
}
