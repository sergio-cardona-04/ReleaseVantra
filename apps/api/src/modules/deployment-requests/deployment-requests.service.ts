import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthenticatedRequest } from '../identity/rbac.js';
import { HttpError } from '../identity/errors.js';
import {
  BusinessTransactions,
  activeProject,
  conflict,
  event,
  missing,
} from '../business/context.js';
import { pageArgs, pageResult, type Page } from '../business/validation.js';
import { createVersionSchema } from '../versions/versions.validation.js';
import { policySnapshotSchema } from '../approval-policies/approval-policies.validation.js';
import { requireRiskPlan } from '../approval-policies/approval-policies.service.js';
import { requireCoherentApprovalPolicy } from '../approval-policies/approval-policies.rules.js';
import { requestOf, requestVisibility, requireRiskEvidence } from './request-context.js';
import type {
  createRequestSchema,
  listRequestsSchema,
  cancelRequestSchema,
} from './deployment-requests.validation.js';

export class DeploymentRequestsService {
  constructor(private readonly transactions: BusinessTransactions) {}
  list(identity: AuthenticatedRequest, input: z.infer<typeof listRequestsSchema>, pending = false) {
    return this.transactions.run(identity, 'request.read', false, async (context) => {
      const { tx } = context;
      if (input.projectId) missing(await tx.projects.findFirst({ where: { id: input.projectId } }));
      if (input.environmentId)
        missing(await tx.environments.findFirst({ where: { id: input.environmentId } }));
      const where: Prisma.deployment_requestsWhereInput = {
        AND: [
          requestVisibility(context),
          {
            ...(input.projectId ? { project_id: input.projectId } : {}),
            ...(input.environmentId ? { environment_id: input.environmentId } : {}),
            ...(input.status ? { status: input.status } : {}),
            ...(input.q ? { title: { contains: input.q, mode: 'insensitive' } } : {}),
          },
          ...(pending ? [{ status: 'PENDING_APPROVAL' as const }] : []),
        ],
      };
      const [items, total] = await Promise.all([
        tx.deployment_requests.findMany({
          where,
          ...pageArgs(input),
          orderBy: [{ submitted_at: 'desc' }, { id: 'desc' }],
        }),
        tx.deployment_requests.count({ where }),
      ]);
      return pageResult(items, total, input);
    });
  }
  detail(identity: AuthenticatedRequest, id: string) {
    return this.transactions.run(identity, 'request.read', false, (context) =>
      requestOf(context, id),
    );
  }
  approvals(identity: AuthenticatedRequest, id: string, input: Page) {
    return this.transactions.run(identity, 'request.read', false, async (context) => {
      await requestOf(context, id);
      const where = { deployment_request_id: id };
      const [items, total] = await Promise.all([
        context.tx.approvals.findMany({
          where,
          ...pageArgs(input),
          orderBy: [{ decided_at: 'asc' }, { id: 'asc' }],
        }),
        context.tx.approvals.count({ where }),
      ]);
      return pageResult(items, total, input);
    });
  }
  create(identity: AuthenticatedRequest, input: z.infer<typeof createRequestSchema>) {
    return this.transactions.run(identity, 'request.create', true, async (context) => {
      const { tx, organizationId, actor } = context;
      const existing = await tx.deployment_requests.findFirst({
        where: { requested_by_membership_id: actor.id, idempotency_key: input.idempotencyKey },
      });
      if (existing) {
        if (
          existing.project_id !== input.projectId ||
          existing.environment_id !== input.environmentId ||
          existing.version_id !== input.versionId ||
          existing.workflow_id !== input.workflowId ||
          existing.title !== input.title ||
          existing.justification !== input.justification
        )
          conflict('La clave de idempotencia ya identifica otra solicitud.');
        return existing;
      }
      await activeProject(context, input.projectId);
      const environment = missing(
        await tx.environments.findFirst({
          where: { id: input.environmentId, project_id: input.projectId },
        }),
      );
      if (!environment.is_active) conflict('El ambiente debe estar activo.');
      await tx.$queryRaw`SELECT id FROM public.versions WHERE id=${input.versionId}::uuid FOR UPDATE`;
      const version = missing(
        await tx.versions.findFirst({
          where: { id: input.versionId, project_id: input.projectId },
        }),
      );
      if (version.verification_status !== 'VERIFIED')
        conflict('La versión requiere verificación remota antes del envío.');
      if (
        !createVersionSchema
          .pick({ commitSha: true, sourceRef: true })
          .safeParse({ commitSha: version.commit_sha, sourceRef: version.source_ref }).success
      )
        conflict('La identidad Git persistida no es válida.');
      const repository = missing(
        await tx.github_repositories.findFirst({
          where: { id: version.repository_id, project_id: input.projectId },
          include: { github_installations: { select: { status: true } } },
        }),
      );
      if (repository.status !== 'ACTIVE' || repository.github_installations.status !== 'ACTIVE')
        conflict('El repositorio y su instalación deben estar activos.');
      const workflow = missing(
        await tx.github_workflows.findFirst({
          where: { id: input.workflowId, repository_id: repository.id },
        }),
      );
      if (
        workflow.github_state !== 'active' ||
        !workflow.is_authorized ||
        !workflow.supports_dispatch
      )
        conflict('El workflow no está habilitado para solicitudes.');
      const permission = missing(
        await tx.workflow_environment_permissions.findFirst({
          where: { workflow_id: workflow.id, environment_id: environment.id },
        }),
      );
      if (!permission.is_enabled)
        conflict('El permiso de workflow para el ambiente está deshabilitado.');
      const policy = missing(
        await tx.approval_policies.findFirst({
          where: { environment_id: environment.id, is_active: true },
        }),
      );
      if (!policy.prevent_self_approval) conflict('La política debe impedir autoaprobaciones.');
      requireCoherentApprovalPolicy(policy);
      await requireRiskPlan(context, policy);
      const snapshot = policySnapshotSchema.parse({
        schemaVersion: 1,
        policyId: policy.id,
        policyUpdatedAt: policy.updated_at.toISOString(),
        requiredApprovals: policy.required_approvals,
        preventSelfApproval: policy.prevent_self_approval,
        requireOperator: policy.require_operator,
        riskThreshold: policy.risk_threshold,
        blockHighRisk: policy.block_high_risk,
        workflowPermissionId: permission.id,
        verificationStatus: 'VERIFIED',
      });
      // authorize_business holds the organization's PostgreSQL row lock until commit.
      const last = await tx.deployment_requests.aggregate({ _max: { request_number: true } });
      const number = (last._max.request_number ?? 0) + 1;
      if (number > 2147483647) conflict('Se agotó el rango de folios de la organización.');
      let request = await tx.deployment_requests.create({
        data: {
          organization_id: organizationId,
          project_id: input.projectId,
          environment_id: environment.id,
          version_id: version.id,
          workflow_id: workflow.id,
          requested_by_membership_id: actor.id,
          idempotency_key: input.idempotencyKey,
          request_number: number,
          title: input.title,
          justification: input.justification,
          target_commit_sha: version.commit_sha,
          target_ref: version.source_ref,
          required_approvals_snapshot: policy.required_approvals,
          policy_snapshot: snapshot,
          status: 'PENDING_APPROVAL',
          submitted_at: new Date(),
        },
      });
      await event(context, 'deployment_request', request.id, 'submit', {
        requestNumber: number,
        policyId: policy.id,
        status: 'PENDING_APPROVAL',
        requiredApprovals: policy.required_approvals,
      });
      // Zero is an explicit configured policy (the historical DEVELOPMENT seed uses it).
      if (policy.required_approvals === 0) {
        await requireRiskEvidence(context, request, snapshot);
        request = await tx.deployment_requests.update({
          where: { id: request.id },
          data: { status: 'APPROVED', decided_at: new Date() },
        });
        await event(context, 'deployment_request', request.id, 'approve', {
          previousStatus: 'PENDING_APPROVAL',
          status: 'APPROVED',
          requiredApprovals: 0,
        });
      }
      return request;
    });
  }
  cancel(identity: AuthenticatedRequest, id: string, input: z.infer<typeof cancelRequestSchema>) {
    return this.transactions.run(identity, 'request.cancel', true, async (context) => {
      const request = await requestOf(context, id, true);
      if (request.requested_by_membership_id !== context.actor.id)
        throw new HttpError(403, 'FORBIDDEN', 'Solo el solicitante puede cancelar.');
      if (request.status !== 'PENDING_APPROVAL')
        conflict('Solo se puede cancelar una solicitud pendiente.');
      const updated = await context.tx.deployment_requests.update({
        where: { id },
        data: { status: 'CANCELLED', decided_at: new Date() },
      });
      await event(context, 'deployment_request', id, 'cancel', {
        previousStatus: request.status,
        status: 'CANCELLED',
        reason: input.reason,
      });
      return updated;
    });
  }
}
