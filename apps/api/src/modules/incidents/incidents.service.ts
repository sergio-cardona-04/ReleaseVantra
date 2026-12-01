import type { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthenticatedRequest } from '../identity/rbac.js';
import {
  BusinessTransactions,
  activeProject,
  assignee,
  conflict,
  event,
  missing,
} from '../business/context.js';
import { pageArgs, pageResult } from '../business/validation.js';
import { patchChanges } from '../business/patch.js';
import type {
  createIncidentSchema,
  editIncidentSchema,
  listIncidentsSchema,
} from './incidents.validation.js';
export class IncidentsService {
  constructor(private readonly transactions: BusinessTransactions) {}
  list(identity: AuthenticatedRequest, input: z.infer<typeof listIncidentsSchema>) {
    return this.transactions.run(identity, 'incident.read', false, async ({ tx }) => {
      if (input.projectId) missing(await tx.projects.findFirst({ where: { id: input.projectId } }));
      const where: Prisma.incidentsWhereInput = {
        ...(input.projectId ? { project_id: input.projectId } : {}),
        ...(input.status ? { status: input.status } : {}),
        ...(input.severity ? { severity: input.severity } : {}),
        ...(input.q ? { title: { contains: input.q, mode: 'insensitive' } } : {}),
      };
      const [items, total] = await Promise.all([
        tx.incidents.findMany({
          where,
          ...pageArgs(input),
          orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        }),
        tx.incidents.count({ where }),
      ]);
      return pageResult(items, total, input);
    });
  }
  detail(identity: AuthenticatedRequest, id: string) {
    return this.transactions.run(identity, 'incident.read', false, async ({ tx }) => {
      const incident = missing(
        await tx.incidents.findFirst({
          where: { id },
          include: {
            memberships_incidents_organization_id_assigned_to_membership_idTomemberships: {
              select: { id: true, role: true, status: true },
            },
            pipeline_executions: {
              select: {
                id: true,
                deployment_request_id: true,
                status: true,
                github_run_id: true,
                github_run_url: true,
              },
            },
          },
        }),
      );
      return {
        ...incident,
        assignedNeedsReassignment:
          !!incident.memberships_incidents_organization_id_assigned_to_membership_idTomemberships &&
          (incident.memberships_incidents_organization_id_assigned_to_membership_idTomemberships
            .status !== 'ACTIVE' ||
            !['ADMIN', 'OPERATOR'].includes(
              incident.memberships_incidents_organization_id_assigned_to_membership_idTomemberships
                .role,
            )),
        pipeline_executions: incident.pipeline_executions
          ? {
              ...incident.pipeline_executions,
              github_run_id: incident.pipeline_executions.github_run_id?.toString() ?? null,
            }
          : null,
      };
    });
  }
  create(identity: AuthenticatedRequest, input: z.infer<typeof createIncidentSchema>) {
    return this.transactions.run(identity, 'incident.write', true, async (context) => {
      await activeProject(context, input.projectId);
      await assignee(context, input.assignedToMembershipId, ['ADMIN', 'OPERATOR']);
      if (input.pipelineExecutionId)
        missing(
          await context.tx.pipeline_executions.findFirst({
            where: {
              id: input.pipelineExecutionId,
              deployment_requests: { project_id: input.projectId },
            },
          }),
        );
      const incident = await context.tx.incidents.create({
        data: {
          organization_id: context.organizationId,
          project_id: input.projectId,
          pipeline_execution_id: input.pipelineExecutionId ?? null,
          title: input.title,
          description: input.description,
          severity: input.severity,
          assigned_to_membership_id: input.assignedToMembershipId ?? null,
          created_by_membership_id: context.actor.id,
          status: 'OPEN',
        },
      });
      await event(context, 'incident', incident.id, 'create');
      return incident;
    });
  }
  edit(identity: AuthenticatedRequest, id: string, input: z.infer<typeof editIncidentSchema>) {
    return this.transactions.run(identity, 'incident.write', true, async (context) => {
      const incident = missing(await context.tx.incidents.findFirst({ where: { id } }));
      if (['RESOLVED', 'CLOSED'].includes(incident.status))
        conflict('El incidente resuelto conserva sus metadatos.');
      await assignee(context, input.assignedToMembershipId, ['ADMIN', 'OPERATOR']);
      const { data, metadata, hasChanges } = patchChanges(
        incident,
        {
          title: input.title,
          description: input.description,
          severity: input.severity,
          assigned_to_membership_id:
            typeof input.assignedToMembershipId === 'string'
              ? input.assignedToMembershipId.toLowerCase()
              : input.assignedToMembershipId,
        },
        ['severity', 'assigned_to_membership_id'],
      );
      if (!hasChanges) return incident;
      const updated = await context.tx.incidents.update({
        where: { id },
        data,
      });
      await event(context, 'incident', id, 'edit', metadata);
      return updated;
    });
  }
  transition(
    identity: AuthenticatedRequest,
    id: string,
    status: 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'CLOSED',
    notes?: string,
  ) {
    return this.transactions.run(identity, 'incident.write', true, async (context) => {
      const incident = missing(await context.tx.incidents.findFirst({ where: { id } }));
      const allowed: Record<string, readonly string[]> = {
        OPEN: ['INVESTIGATING', 'RESOLVED'],
        INVESTIGATING: ['OPEN', 'RESOLVED'],
        RESOLVED: ['CLOSED'],
        CLOSED: [],
      };
      if (!allowed[incident.status]?.includes(status))
        conflict('Transición de incidente no permitida.');
      if (status === 'RESOLVED' && (!notes || notes.trim().length < 10))
        conflict('La resolución requiere notas suficientes.');
      const updated = await context.tx.incidents.update({
        where: { id },
        data: {
          status,
          ...(status === 'RESOLVED' ? { resolution_notes: notes!, resolved_at: new Date() } : {}),
        },
      });
      await event(context, 'incident', id, status.toLowerCase());
      return updated;
    });
  }
}
