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
import { pageArgs, pageResult, type Page } from '../business/validation.js';
import { requireCapacity } from '../quotas/quotas.service.js';
import { patchChanges } from '../business/patch.js';
import type {
  CreateProject,
  EditProject,
  createEnvironmentSchema,
  editEnvironmentSchema,
  listProjectsSchema,
} from './projects.validation.js';

export class ProjectsService {
  constructor(private readonly transactions: BusinessTransactions) {}
  list(identity: AuthenticatedRequest, input: z.infer<typeof listProjectsSchema>) {
    return this.transactions.run(identity, 'project.read', false, async ({ tx }) => {
      const where: Prisma.projectsWhereInput = {
        ...(input.status ? { status: input.status } : {}),
        ...(input.q
          ? {
              OR: [
                { name: { contains: input.q, mode: 'insensitive' } },
                { slug: { contains: input.q, mode: 'insensitive' } },
              ],
            }
          : {}),
      };
      const [items, total] = await Promise.all([
        tx.projects.findMany({
          where,
          ...pageArgs(input),
          orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        }),
        tx.projects.count({ where }),
      ]);
      return pageResult(items, total, input);
    });
  }
  detail(identity: AuthenticatedRequest, id: string) {
    return this.transactions.run(identity, 'project.read', false, async ({ tx }) => {
      const project = missing(
        await tx.projects.findFirst({
          where: { id },
          include: {
            memberships: { select: { id: true, status: true, role: true } },
            _count: {
              select: {
                environments: true,
                versions: true,
                incidents: true,
                deployment_requests: true,
              },
            },
          },
        }),
      );
      return {
        ...project,
        responsibleNeedsReassignment:
          !!project.memberships &&
          (project.memberships.status !== 'ACTIVE' ||
            !['ADMIN', 'DEVELOPER'].includes(project.memberships.role)),
      };
    });
  }
  create(identity: AuthenticatedRequest, input: CreateProject) {
    return this.transactions.run(identity, 'project.manage', true, async (context) => {
      await requireCapacity(context, 'projects');
      await assignee(context, input.responsibleMembershipId, ['ADMIN', 'DEVELOPER']);
      const project = await context.tx.projects.create({
        data: {
          organization_id: context.organizationId,
          name: input.name,
          slug: input.slug,
          description: input.description ?? null,
          technology: input.technology ?? null,
          responsible_membership_id: input.responsibleMembershipId ?? null,
          status: 'ACTIVE',
        },
      });
      await event(context, 'project', project.id, 'create');
      return project;
    });
  }
  edit(identity: AuthenticatedRequest, id: string, input: EditProject) {
    return this.transactions.run(identity, 'project.manage', true, async (context) => {
      const current = missing(await context.tx.projects.findFirst({ where: { id } }));
      if (current.status === 'ARCHIVED') conflict('El proyecto archivado es de solo consulta.');
      await assignee(context, input.responsibleMembershipId, ['ADMIN', 'DEVELOPER']);
      const { data, metadata, hasChanges } = patchChanges(
        current,
        {
          name: input.name,
          slug: input.slug,
          description: input.description,
          technology: input.technology,
          responsible_membership_id:
            typeof input.responsibleMembershipId === 'string'
              ? input.responsibleMembershipId.toLowerCase()
              : input.responsibleMembershipId,
        },
        ['responsible_membership_id'],
      );
      if (!hasChanges) return current;
      const updated = await context.tx.projects.update({ where: { id }, data });
      await event(context, 'project', id, 'edit', metadata);
      return updated;
    });
  }
  status(identity: AuthenticatedRequest, id: string, status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED') {
    return this.transactions.run(identity, 'project.manage', true, async (context) => {
      const project = missing(await context.tx.projects.findFirst({ where: { id } }));
      if (project.status === status) return project;
      if (project.status === 'ARCHIVED')
        conflict('El archivado es terminal; se conserva el historial.');
      if (status === 'ACTIVE') {
        await requireCapacity(context, 'projects');
        await assignee(context, project.responsible_membership_id, ['ADMIN', 'DEVELOPER']);
      }
      const updated = await context.tx.projects.update({ where: { id }, data: { status } });
      await event(context, 'project', id, status.toLowerCase());
      return updated;
    });
  }
  environments(identity: AuthenticatedRequest, id: string, page: Page) {
    return this.transactions.run(identity, 'project.read', false, async ({ tx }) => {
      missing(await tx.projects.findFirst({ where: { id } }));
      const where = { project_id: id };
      const [items, total] = await Promise.all([
        tx.environments.findMany({
          where,
          ...pageArgs(page),
          orderBy: [{ code: 'asc' }, { id: 'asc' }],
        }),
        tx.environments.count({ where }),
      ]);
      return pageResult(items, total, page);
    });
  }
  createEnvironment(
    identity: AuthenticatedRequest,
    id: string,
    input: z.infer<typeof createEnvironmentSchema>,
  ) {
    return this.transactions.run(identity, 'project.manage', true, async (context) => {
      await activeProject(context, id);
      const environment = await context.tx.environments.create({
        data: {
          organization_id: context.organizationId,
          project_id: id,
          name: input.name,
          code: input.code,
          github_environment_name: input.githubEnvironmentName ?? null,
          is_active: true,
        },
      });
      await event(context, 'environment', environment.id, 'create');
      return environment;
    });
  }
  editEnvironment(
    identity: AuthenticatedRequest,
    id: string,
    environmentId: string,
    input: z.infer<typeof editEnvironmentSchema>,
  ) {
    return this.transactions.run(identity, 'project.manage', true, async (context) => {
      await activeProject(context, id);
      const current = missing(
        await context.tx.environments.findFirst({ where: { id: environmentId, project_id: id } }),
      );
      const { data, metadata, hasChanges } = patchChanges(
        current,
        {
          name: input.name,
          github_environment_name: input.githubEnvironmentName,
          is_active: input.isActive,
        },
        ['is_active'],
      );
      if (!hasChanges) return current;
      const environment = await context.tx.environments.update({
        where: { id: environmentId },
        data,
      });
      await event(context, 'environment', environmentId, 'edit', metadata);
      return environment;
    });
  }
}
