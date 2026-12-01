import type { z } from 'zod';
import type { AuthenticatedRequest } from '../identity/rbac.js';
import {
  BusinessTransactions,
  activeProject,
  conflict,
  event,
  missing,
} from '../business/context.js';
import { pageArgs, pageResult, type Page } from '../business/validation.js';
import { patchChanges } from '../business/patch.js';
import type {
  createVersionSchema,
  editVersionSchema,
  listVersionsSchema,
} from './versions.validation.js';
export class VersionsService {
  constructor(private readonly transactions: BusinessTransactions) {}
  list(identity: AuthenticatedRequest, id: string, input: z.infer<typeof listVersionsSchema>) {
    return this.transactions.run(identity, 'version.read', false, async ({ tx }) => {
      missing(await tx.projects.findFirst({ where: { id } }));
      const where = {
        project_id: id,
        ...(input.verificationStatus ? { verification_status: input.verificationStatus } : {}),
      };
      const [items, total] = await Promise.all([
        tx.versions.findMany({
          where,
          ...pageArgs(input),
          orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        }),
        tx.versions.count({ where }),
      ]);
      return pageResult(items, total, input);
    });
  }
  detail(identity: AuthenticatedRequest, id: string) {
    return this.transactions.run(identity, 'version.read', false, async ({ tx }) =>
      missing(
        await tx.versions.findFirst({
          where: { id },
          include: { _count: { select: { deployment_requests: true } } },
        }),
      ),
    );
  }
  references(identity: AuthenticatedRequest, id: string, page: Page) {
    return this.transactions.run(identity, 'version.read', false, async ({ tx }) => {
      missing(await tx.versions.findFirst({ where: { id } }));
      const where = { version_id: id };
      const [items, total] = await Promise.all([
        tx.deployment_requests.findMany({
          where,
          ...pageArgs(page),
          orderBy: [{ submitted_at: 'desc' }, { id: 'desc' }],
          select: { id: true, request_number: true, title: true, status: true, submitted_at: true },
        }),
        tx.deployment_requests.count({ where }),
      ]);
      return pageResult(items, total, page);
    });
  }
  create(
    identity: AuthenticatedRequest,
    projectId: string,
    input: z.infer<typeof createVersionSchema>,
  ) {
    return this.transactions.run(identity, 'version.write', true, async (context) => {
      await activeProject(context, projectId);
      const repository = missing(
        await context.tx.github_repositories.findFirst({
          where: { id: input.repositoryId, project_id: projectId },
          include: { github_installations: { select: { status: true } } },
        }),
      );
      if (repository.status !== 'ACTIVE' || repository.github_installations.status !== 'ACTIVE')
        conflict('El repositorio y su instalación deben estar activos.');
      const version = await context.tx.versions.create({
        data: {
          organization_id: context.organizationId,
          project_id: projectId,
          repository_id: repository.id,
          version_label: input.versionLabel,
          commit_sha: input.commitSha,
          source_ref: input.sourceRef,
          release_notes: input.releaseNotes ?? null,
          verification_status: 'PENDING',
          created_by_membership_id: context.actor.id,
        },
      });
      await event(context, 'version', version.id, 'create', { verification: 'PENDING' });
      return version;
    });
  }
  edit(identity: AuthenticatedRequest, id: string, input: z.infer<typeof editVersionSchema>) {
    return this.transactions.run(identity, 'version.write', true, async (context) => {
      await context.tx.$queryRaw`SELECT id FROM public.versions WHERE id=${id}::uuid FOR UPDATE`;
      const version = missing(await context.tx.versions.findFirst({ where: { id } }));
      await activeProject(context, version.project_id);
      if (await context.tx.deployment_requests.count({ where: { version_id: id } }))
        conflict('Una versión utilizada conserva sus metadatos históricos.');
      const { data, metadata, hasChanges } = patchChanges(
        { release_notes: version.release_notes },
        {
          release_notes: input.releaseNotes ?? null,
        },
      );
      if (!hasChanges) return version;
      const result = await context.tx.versions.update({
        where: { id },
        data,
      });
      await event(context, 'version', id, 'edit-notes', metadata);
      return result;
    });
  }
}
