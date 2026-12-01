import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthenticatedRequest, Capability } from '../identity/rbac.js';
import {
  BusinessTransactions,
  activeProject,
  conflict,
  event,
  missing,
} from '../business/context.js';
import { pageArgs, pageResult, type Page } from '../business/validation.js';
import { requireCapacity } from '../quotas/quotas.service.js';
import { GitHubClient, getGitHubClient } from './github.client.js';
import { GitHubFailure } from './github.http.js';
import { GitHubConnectionService } from './github.connection.js';
import {
  installationOf,
  repositoryOf,
  confirmInstallation,
  confirmRepository,
  wire,
  type Installation,
  type Repository,
} from './github.context.js';
import type { RemoteRepository, RemoteInstallation } from './github.validation.js';

const repositoryData = (remote: RemoteRepository) => ({
  owner_login: remote.owner.login,
  name: remote.name,
  full_name: remote.full_name,
  default_branch: remote.default_branch,
  visibility: remote.visibility.toUpperCase() as 'PUBLIC' | 'PRIVATE' | 'INTERNAL',
  status: remote.archived || remote.disabled ? ('INACCESSIBLE' as const) : ('ACTIVE' as const),
});
export class GitHubService {
  readonly connection: GitHubConnectionService;
  private cachedClient: GitHubClient | undefined;
  constructor(
    private readonly transactions: BusinessTransactions,
    private readonly provider: () => GitHubClient = getGitHubClient,
  ) {
    this.connection = new GitHubConnectionService(transactions, () => this.client());
  }
  private client() {
    return (this.cachedClient ??= this.provider());
  }
  listInstallations(identity: AuthenticatedRequest, page: Page) {
    return this.transactions.run(identity, 'github.read', false, async ({ tx }) => {
      const [items, total] = await Promise.all([
        tx.github_installations.findMany({
          ...pageArgs(page),
          orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        }),
        tx.github_installations.count(),
      ]);
      return wire(pageResult(items, total, page));
    });
  }
  detailInstallation(identity: AuthenticatedRequest, id: string) {
    return this.transactions.run(identity, 'github.read', false, async (context) =>
      wire(await installationOf(context, id)),
    );
  }
  async syncInstallation(identity: AuthenticatedRequest, id: string) {
    const before = await this.transactions.run(identity, 'github.manage', true, (context) =>
      installationOf(context, id),
    );
    if (before.status === 'REMOVED') conflict('Vuelve a autorizar la instalación mediante OAuth.');
    let remote: RemoteInstallation | undefined;
    try {
      remote = await this.client().installation(before.github_installation_id.toString());
    } catch (error) {
      if (!(error instanceof GitHubFailure && error.remoteStatus === 404)) throw error;
    }
    const permitted =
      remote &&
      ['metadata', 'contents', 'actions'].every((p) =>
        ['read', 'write'].includes(remote.permissions[p] ?? ''),
      );
    const status = !remote ? 'REMOVED' : remote.suspended_at || !permitted ? 'SUSPENDED' : 'ACTIVE';
    const result = await this.transactions.run(identity, 'github.manage', true, async (context) => {
      const current = await confirmInstallation(context, before);
      if (
        remote &&
        (remote.account.id !== current.github_account_id.toString() ||
          remote.account.type.toUpperCase() !== current.github_account_type)
      )
        conflict('La identidad de la instalación cambió.');
      const data = {
        status,
        github_account_login: remote?.account.login ?? current.github_account_login,
        suspended_at: remote?.suspended_at ? new Date(remote.suspended_at) : null,
      } as const;
      const changed =
        current.status !== status ||
        current.github_account_login !== data.github_account_login ||
        current.suspended_at?.getTime() !== data.suspended_at?.getTime();
      const updated = await context.tx.github_installations.update({
        where: { id },
        data: { ...data, integration_revision: { increment: 1 }, last_sync_at: new Date() },
      });
      if (changed)
        await event(context, 'github_installation', id, 'sync', {
          externalId: current.github_installation_id.toString(),
          previousStatus: current.status,
          status,
          reason: remote
            ? permitted
              ? 'REMOTE_STATE'
              : 'PERMISSIONS_MISSING'
            : 'REMOTE_NOT_ACCESSIBLE',
        });
      return updated;
    });
    this.client().evict(before.github_installation_id.toString());
    return wire(result);
  }
  unlinkInstallation(identity: AuthenticatedRequest, id: string) {
    return this.transactions.run(identity, 'github.manage', true, async (context) => {
      const row = await installationOf(context, id);
      if (row.status === 'REMOVED') return wire(row);
      const updated = await context.tx.github_installations.update({
        where: { id },
        data: { status: 'REMOVED', integration_revision: { increment: 1 } },
      });
      this.cachedClient?.evict(row.github_installation_id.toString());
      await event(context, 'github_installation', id, 'unlink', {
        previousStatus: row.status,
        status: 'REMOVED',
      });
      return wire(updated);
    });
  }
  async discoverRepositories(identity: AuthenticatedRequest, id: string) {
    const before = await this.transactions.run(identity, 'github.read', false, (context) =>
      installationOf(context, id, true),
    );
    const items = await this.client().repositories(before.github_installation_id.toString());
    await this.transactions.run(identity, 'github.read', false, (context) =>
      confirmInstallation(context, before),
    );
    return {
      items: items.map((r) => ({
        id: r.id,
        name: r.name,
        owner: r.owner.login,
        fullName: r.full_name,
        defaultBranch: r.default_branch,
        visibility: r.visibility,
        accessible: !r.archived && !r.disabled,
      })),
      total: items.length,
    };
  }
  listRepositories(identity: AuthenticatedRequest, page: Page) {
    return this.transactions.run(identity, 'github.read', false, async ({ tx }) => {
      const [items, total] = await Promise.all([
        tx.github_repositories.findMany({
          ...pageArgs(page),
          orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        }),
        tx.github_repositories.count(),
      ]);
      return wire(pageResult(items, total, page));
    });
  }
  projectRepository(identity: AuthenticatedRequest, projectId: string) {
    return this.transactions.run(identity, 'github.read', false, async ({ tx }) => {
      missing(await tx.projects.findFirst({ where: { id: projectId } }));
      return {
        repository: wire(
          await tx.github_repositories.findFirst({ where: { project_id: projectId } }),
        ),
      };
    });
  }
  async linkRepository(
    identity: AuthenticatedRequest,
    projectId: string,
    installationId: string,
    externalId: string,
  ) {
    const before = await this.transactions.run(identity, 'github.manage', true, async (context) => {
      await activeProject(context, projectId);
      return installationOf(context, installationId, true);
    });
    const remote = await this.client().repository(
      before.github_installation_id.toString(),
      externalId,
    );
    const data = repositoryData(remote);
    if (data.status !== 'ACTIVE') conflict('El repositorio remoto no está operativo.');
    return this.transactions.run(identity, 'github.manage', true, async (context) => {
      await activeProject(context, projectId);
      await confirmInstallation(context, before);
      const existing = await context.tx.github_repositories.findFirst({
        where: { OR: [{ project_id: projectId }, { github_repository_id: BigInt(externalId) }] },
      });
      if (
        existing &&
        (existing.project_id !== projectId ||
          existing.github_repository_id.toString() !== externalId ||
          existing.installation_id !== installationId)
      )
        conflict('El repositorio o el proyecto ya conservan otra vinculación histórica.');
      if (existing && existing.status !== 'UNLINKED') return wire(existing);
      await requireCapacity(context, 'repositories');
      const repository = existing
        ? await context.tx.github_repositories.update({
            where: { id: existing.id },
            data: { ...data, last_sync_at: new Date(), integration_revision: { increment: 1 } },
          })
        : await context.tx.github_repositories.create({
            data: {
              ...data,
              organization_id: context.organizationId,
              project_id: projectId,
              installation_id: installationId,
              github_repository_id: BigInt(externalId),
              last_sync_at: new Date(),
            },
          });
      await event(context, 'github_repository', repository.id, 'link', {
        externalId,
        projectId,
        previousStatus: existing?.status ?? null,
        status: 'ACTIVE',
      });
      return wire(repository);
    });
  }
  private async remoteRepository(
    identity: AuthenticatedRequest,
    before: Repository,
    capability: Capability = 'github.manage',
  ) {
    try {
      const installation = await this.client().installation(
        before.github_installations.github_installation_id.toString(),
      );
      if (installation.account.id !== before.github_installations.github_account_id.toString())
        conflict('La identidad de la instalación cambió.');
      const permitted = ['metadata', 'contents', 'actions'].every((key) =>
        ['read', 'write'].includes(installation.permissions[key] ?? ''),
      );
      if (installation.suspended_at || !permitted) {
        await this.blockInstallation(
          identity,
          before.github_installations,
          'SUSPENDED',
          capability,
        );
        throw new GitHubFailure(403);
      }
    } catch (error) {
      if (error instanceof GitHubFailure && error.remoteStatus === 404)
        await this.blockInstallation(identity, before.github_installations, 'REMOVED', capability);
      throw error;
    }
    try {
      const remote = await this.client().repository(
        before.github_installations.github_installation_id.toString(),
        before.github_repository_id.toString(),
      );
      if (remote.archived || remote.disabled) {
        await this.blockRepository(identity, before, capability);
        throw new GitHubFailure(403);
      }
      return remote;
    } catch (error) {
      if (error instanceof GitHubFailure && error.remoteStatus === 404)
        await this.blockRepository(identity, before, capability);
      throw error;
    }
  }
  private async blockRepository(
    identity: AuthenticatedRequest,
    before: Repository,
    capability: Capability,
  ) {
    await this.transactions.run(identity, capability, true, async (context) => {
      const current = await confirmRepository(context, before);
      if (current.status === 'INACCESSIBLE') return;
      await context.tx.github_repositories.update({
        where: { id: before.id },
        data: {
          status: 'INACCESSIBLE',
          integration_revision: { increment: 1 },
          last_sync_at: new Date(),
        },
      });
      await event(context, 'github_repository', before.id, 'sync', {
        previousStatus: current.status,
        status: 'INACCESSIBLE',
        reason: 'REMOTE_NOT_ACCESSIBLE',
      });
    });
  }
  private async blockInstallation(
    identity: AuthenticatedRequest,
    before: Installation,
    status: 'REMOVED' | 'SUSPENDED',
    capability: Capability = 'github.manage',
  ) {
    await this.transactions.run(identity, capability, true, async (context) => {
      await confirmInstallation(context, before);
      await context.tx.github_installations.update({
        where: { id: before.id },
        data: { status, integration_revision: { increment: 1 } },
      });
      await event(context, 'github_installation', before.id, 'sync', {
        previousStatus: before.status,
        status,
        reason: 'REMOTE_STATE',
      });
    });
    this.client().evict(before.github_installation_id.toString());
  }
  async syncRepository(identity: AuthenticatedRequest, id: string) {
    const before = await this.transactions.run(identity, 'github.manage', true, async (context) => {
      const row = await repositoryOf(context, id);
      if (row.status === 'UNLINKED' || row.github_installations.status !== 'ACTIVE')
        conflict('Vuelve a vincular o sincronizar la instalación.');
      return row;
    });
    let remote: RemoteRepository | undefined;
    try {
      remote = await this.remoteRepository(identity, before);
    } catch (error) {
      if (!(error instanceof GitHubFailure && error.remoteStatus === 404)) throw error;
      return this.transactions.run(identity, 'github.manage', true, async ({ tx }) =>
        wire(missing(await tx.github_repositories.findFirst({ where: { id } }))),
      );
    }
    return this.transactions.run(identity, 'github.manage', true, async (context) => {
      const row = await confirmRepository(context, before);
      const data = remote ? repositoryData(remote) : { status: 'INACCESSIBLE' as const };
      const changed = Object.entries(data).some(
        ([key, value]) => row[key as keyof typeof row] !== value,
      );
      const updated = await context.tx.github_repositories.update({
        where: { id },
        data: { ...data, last_sync_at: new Date(), integration_revision: { increment: 1 } },
      });
      if (changed)
        await event(context, 'github_repository', id, 'sync', {
          externalId: row.github_repository_id.toString(),
          previousStatus: row.status,
          status: updated.status,
          changedFields: Object.keys(data).filter(
            (key) => row[key as keyof typeof row] !== data[key as keyof typeof data],
          ),
        });
      return wire(updated);
    });
  }
  unlinkRepository(identity: AuthenticatedRequest, id: string) {
    return this.transactions.run(identity, 'github.manage', true, async (context) => {
      const row = await repositoryOf(context, id);
      if (row.status === 'UNLINKED') {
        return wire(
          Object.fromEntries(
            Object.entries(row).filter(
              ([key]) => !['github_installations', 'projects'].includes(key),
            ),
          ),
        );
      }
      const updated = await context.tx.github_repositories.update({
        where: { id },
        data: { status: 'UNLINKED', integration_revision: { increment: 1 } },
      });
      await event(context, 'github_repository', id, 'unlink', {
        previousStatus: row.status,
        status: 'UNLINKED',
      });
      return wire(updated);
    });
  }
  workflows(identity: AuthenticatedRequest, id: string, page: Page) {
    return this.transactions.run(identity, 'github.read', false, async (context) => {
      await repositoryOf(context, id);
      const where = { repository_id: id };
      const [items, total] = await Promise.all([
        context.tx.github_workflows.findMany({
          where,
          ...pageArgs(page),
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        }),
        context.tx.github_workflows.count({ where }),
      ]);
      return wire(pageResult(items, total, page));
    });
  }
  async syncWorkflows(identity: AuthenticatedRequest, id: string) {
    const before = await this.transactions.run(identity, 'github.manage', true, (context) =>
      repositoryOf(context, id, true),
    );
    const remote = await this.remoteRepository(identity, before);
    const rows = await this.client().workflows(
      before.github_installations.github_installation_id.toString(),
      remote,
    );
    return this.transactions.run(identity, 'github.manage', true, async (context) => {
      await confirmRepository(context, before);
      const previous = await context.tx.github_workflows.findMany({ where: { repository_id: id } });
      const seen = new Set(rows.map((r) => r.id));
      for (const row of rows) {
        const old = previous.find((p) => p.github_workflow_id.toString() === row.id);
        const data = {
          name: row.name,
          file_path: row.path,
          github_state: row.state,
          supports_dispatch: row.support.supported,
        };
        const changed =
          !old ||
          old.name !== data.name ||
          old.file_path !== data.file_path ||
          old.github_state !== data.github_state ||
          old.supports_dispatch !== data.supports_dispatch;
        const evidence = {
          reason: row.support.reason,
          branchCommit: row.branchCommit,
          checkedAt: new Date().toISOString(),
        };
        const workflow = old
          ? await context.tx.github_workflows.update({
              where: { id: old.id },
              data: {
                ...data,
                last_sync_at: new Date(),
                dispatch_evidence: evidence,
                integration_revision: { increment: 1 },
              },
            })
          : await context.tx.github_workflows.create({
              data: {
                ...data,
                organization_id: context.organizationId,
                repository_id: id,
                github_workflow_id: BigInt(row.id),
                is_authorized: false,
                last_sync_at: new Date(),
                dispatch_evidence: evidence,
              },
            });
        if (changed)
          await event(context, 'github_workflow', workflow.id, 'sync', {
            externalId: row.id,
            repositoryId: id,
            previousState: old?.github_state ?? null,
            state: workflow.github_state,
            supportsDispatch: workflow.supports_dispatch,
          });
      }
      for (const old of previous)
        if (!seen.has(old.github_workflow_id.toString()) && old.github_state !== 'deleted') {
          await context.tx.github_workflows.update({
            where: { id: old.id },
            data: {
              github_state: 'deleted',
              supports_dispatch: false,
              dispatch_evidence: { reason: 'REMOTE_NOT_FOUND' },
              integration_revision: { increment: 1 },
              last_sync_at: new Date(),
            },
          });
          await event(context, 'github_workflow', old.id, 'sync', {
            previousState: old.github_state,
            state: 'deleted',
            supportsDispatch: false,
          });
        }
      await context.tx.github_repositories.update({
        where: { id },
        data: { integration_revision: { increment: 1 } },
      });
      return { synchronized: rows.length };
    });
  }
  authorizeWorkflow(identity: AuthenticatedRequest, id: string, authorized: boolean) {
    return this.transactions.run(identity, 'github.manage', true, async (context) => {
      const row = missing(await context.tx.github_workflows.findFirst({ where: { id } }));
      const repo = await repositoryOf(context, row.repository_id, authorized);
      if (
        authorized &&
        (!row.supports_dispatch ||
          row.github_state !== 'active' ||
          repo.projects.status !== 'ACTIVE')
      )
        conflict('El workflow no es compatible o no está activo.');
      if (row.is_authorized === authorized) return wire(row);
      const updated = await context.tx.github_workflows.update({
        where: { id },
        data: { is_authorized: authorized, integration_revision: { increment: 1 } },
      });
      // A racing workflow synchronization must not overwrite a new authorization decision.
      await context.tx.github_repositories.update({
        where: { id: row.repository_id },
        data: { integration_revision: { increment: 1 } },
      });
      await event(context, 'github_workflow', id, authorized ? 'authorize' : 'deauthorize', {
        previousAuthorized: row.is_authorized,
        isAuthorized: authorized,
      });
      return wire(updated);
    });
  }
  environments(identity: AuthenticatedRequest, id: string, page: Page) {
    return this.transactions.run(identity, 'github.read', false, async ({ tx }) => {
      missing(await tx.github_workflows.findFirst({ where: { id } }));
      const where = { workflow_id: id };
      const [items, total] = await Promise.all([
        tx.workflow_environment_permissions.findMany({
          where,
          ...pageArgs(page),
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
        }),
        tx.workflow_environment_permissions.count({ where }),
      ]);
      return pageResult(items, total, page);
    });
  }
  setEnvironment(
    identity: AuthenticatedRequest,
    id: string,
    environmentId: string,
    enabled: boolean,
  ) {
    return this.transactions.run(identity, 'github.manage', true, async (context) => {
      const workflow = missing(await context.tx.github_workflows.findFirst({ where: { id } }));
      const repo = await repositoryOf(context, workflow.repository_id, enabled);
      const environment = missing(
        await context.tx.environments.findFirst({
          where: { id: environmentId, project_id: repo.project_id },
        }),
      );
      if (
        enabled &&
        (!environment.is_active ||
          repo.projects.status !== 'ACTIVE' ||
          !workflow.is_authorized ||
          !workflow.supports_dispatch ||
          workflow.github_state !== 'active')
      )
        conflict('El workflow y el ambiente deben estar habilitados.');
      const current = await context.tx.workflow_environment_permissions.findFirst({
        where: { workflow_id: id, environment_id: environmentId },
      });
      if (current?.is_enabled === enabled) return current;
      const permission = current
        ? await context.tx.workflow_environment_permissions.update({
            where: { id: current.id },
            data: { is_enabled: enabled },
          })
        : await context.tx.workflow_environment_permissions.create({
            data: {
              organization_id: context.organizationId,
              workflow_id: id,
              environment_id: environmentId,
              is_enabled: enabled,
            },
          });
      await event(context, 'github_workflow_environment', permission.id, 'update', {
        workflowId: id,
        environmentId,
        previousEnabled: current?.is_enabled ?? null,
        isEnabled: enabled,
      });
      return permission;
    });
  }
  verification(identity: AuthenticatedRequest, id: string) {
    return this.transactions.run(identity, 'version.read', false, async ({ tx }) => {
      const row = missing(
        await tx.versions.findFirst({
          where: { id },
          select: { id: true, verification_status: true, verification_evidence: true },
        }),
      );
      return row;
    });
  }
  async verifyVersion(identity: AuthenticatedRequest, id: string) {
    const before = await this.transactions.run(
      identity,
      'version.verify',
      true,
      async (context) => {
        const version = missing(await context.tx.versions.findFirst({ where: { id } }));
        await activeProject(context, version.project_id);
        return { version, repo: await repositoryOf(context, version.repository_id, true) };
      },
    );
    const remote = await this.remoteRepository(identity, before.repo, 'version.verify');
    const proof = await this.client().verify(
      before.repo.github_installations.github_installation_id.toString(),
      remote,
      before.version.commit_sha,
      before.version.source_ref,
    );
    // A 404 commit/ref is meaningful only if repository access still exists after that response.
    const confirmedRemote = await this.remoteRepository(identity, before.repo, 'version.verify');
    if (confirmedRemote.full_name !== remote.full_name)
      conflict('El repositorio cambió de nombre o propietario durante la verificación. Reintenta.');
    return this.transactions.run(identity, 'version.verify', true, async (context) => {
      await confirmRepository(context, before.repo);
      await activeProject(context, before.version.project_id);
      await context.tx.$queryRaw`SELECT id FROM public.versions WHERE id=${id}::uuid FOR UPDATE`;
      const version = missing(await context.tx.versions.findFirst({ where: { id } }));
      if (
        version.verification_revision !== before.version.verification_revision ||
        version.commit_sha !== before.version.commit_sha ||
        version.source_ref !== before.version.source_ref ||
        version.repository_id !== before.version.repository_id
      )
        conflict('La versión cambió durante la verificación.');
      const evidence: Prisma.InputJsonObject = {
        policy: 'EXACT_REF_V1',
        checkedAt: new Date().toISOString(),
        repositoryId: remote.id,
        commitSha: version.commit_sha,
        sourceRef: version.source_ref,
        resolvedSha: proof.resolvedSha,
        reason: proof.reason,
      };
      const previous = version.verification_evidence as Record<string, unknown> | null;
      const changed =
        version.verification_status !== proof.status ||
        !previous ||
        previous.reason !== proof.reason ||
        previous.resolvedSha !== proof.resolvedSha;
      const updated = await context.tx.versions.update({
        where: { id },
        data: {
          verification_status: proof.status,
          verification_evidence: evidence,
          verification_revision: { increment: 1 },
        },
      });
      if (changed)
        await event(context, 'version', id, proof.status === 'VERIFIED' ? 'verify' : 'invalidate', {
          externalRepositoryId: remote.id,
          previousStatus: version.verification_status,
          status: proof.status,
          reason: proof.reason,
        });
      return updated;
    });
  }
}
