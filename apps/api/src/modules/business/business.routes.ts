import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { membershipRoles } from '@releasevantra/shared';
import type { AuthConfig } from '../../config/auth.js';
import type { IdentityService } from '../identity/identity-service.js';
import { authenticate } from '../identity/authenticate.js';
import { identityOf, requireCapability, type Capability } from '../identity/rbac.js';
import { RateLimiter, requireCsrf } from '../identity/http-security.js';
import { getBusinessServices, type BusinessServices } from './services.js';
import { emptySchema, idSchema, pageSchema, text } from './validation.js';
import {
  startConnectionSchema,
  callbackSchema,
  linkRepositorySchema,
  environmentPermissionSchema,
} from '../github/github.validation.js';
import {
  createPolicySchema,
  editPolicySchema,
  listPoliciesSchema,
} from '../approval-policies/approval-policies.validation.js';
import {
  createRequestSchema,
  listRequestsSchema,
  cancelRequestSchema,
} from '../deployment-requests/deployment-requests.validation.js';
import { approveSchema, rejectSchema } from '../approvals/approvals.validation.js';
import {
  createProjectSchema,
  editProjectSchema,
  projectStatusSchema,
  listProjectsSchema,
  createEnvironmentSchema,
  editEnvironmentSchema,
} from '../projects/projects.validation.js';
import {
  createVersionSchema,
  editVersionSchema,
  listVersionsSchema,
} from '../versions/versions.validation.js';
import {
  createIncidentSchema,
  editIncidentSchema,
  incidentStatusSchema,
  resolveIncidentSchema,
  listIncidentsSchema,
} from '../incidents/incidents.validation.js';

export function businessRouter(
  config: AuthConfig,
  identity?: IdentityService,
  provided?: BusinessServices,
  limiter = new RateLimiter(),
) {
  const router = Router();
  const service = () => provided ?? getBusinessServices();
  const id = (request: Request) => idSchema.parse(request.params.id);
  function route(
    method: 'get' | 'post' | 'patch' | 'put',
    path: string,
    capability: Capability,
    handler: (request: Request, response: Response) => Promise<unknown>,
  ) {
    router[method](
      path,
      authenticate(config, identity),
      requireCapability(capability),
      limiter.middleware(
        method === 'get' ? 'business-read' : 'business-write',
        method === 'get' ? 240 : 90,
        60000,
      ),
      ...(method === 'get' ? [] : [requireCsrf(config)]),
      async (request, response) => {
        const params = z.strictObject(
          Object.fromEntries(Object.keys(request.params).map((key) => [key, idSchema])),
        );
        params.parse(request.params);
        if (method !== 'get') z.strictObject({}).parse(request.query);
        const result = await handler(request, response);
        if (!response.headersSent) response.json(result);
      },
    );
  }
  route('get', '/members', 'member.read', (r) =>
    service().members.list(identityOf(r), pageSchema.parse(r.query)),
  );
  route('get', '/members/:id', 'member.read', async (r) => {
    emptySchema.parse(r.query);
    return {
      member: (await service().members.list(identityOf(r), { page: 1, limit: 1 }, id(r))).items[0],
    };
  });
  route('patch', '/members/:id/role', 'membership.manage', (r) =>
    service().members.change(
      identityOf(r),
      id(r),
      'role',
      z.strictObject({ role: z.enum(membershipRoles) }).parse(r.body).role,
    ),
  );
  for (const action of ['revoke', 'reactivate'] as const)
    route('post', `/members/:id/${action}`, 'membership.manage', (r) => {
      emptySchema.parse(r.body);
      return service().members.change(identityOf(r), id(r), action);
    });
  route('get', '/invitations', 'invitation.create', (r) =>
    service().members.list(identityOf(r), pageSchema.parse(r.query), null, true),
  );
  route('get', '/subscription', 'subscription.read', (r) => {
    emptySchema.parse(r.query);
    return service().subscriptions.read(identityOf(r));
  });
  route('get', '/subscription/history', 'subscription.read', (r) =>
    service().subscriptions.history(identityOf(r), pageSchema.parse(r.query)),
  );
  const reason = text(1, 1000).optional();
  route('post', '/subscription/change-plan', 'subscription.manage', (r) => {
    const data = z
      .strictObject({ plan: z.enum(['TEAM', 'BUSINESS', 'ENTERPRISE']), reason })
      .parse(r.body);
    return service().subscriptions.change(
      identityOf(r),
      'change-plan',
      data.plan,
      data.reason ?? null,
    );
  });
  for (const action of ['suspend', 'reactivate'] as const)
    route('post', `/subscription/${action}`, 'subscription.manage', (r) => {
      const data = z.strictObject({ reason }).parse(r.body);
      return service().subscriptions.change(identityOf(r), action, null, data.reason ?? null);
    });
  route('get', '/quotas', 'quota.read', (r) => {
    emptySchema.parse(r.query);
    return service().quotas.read(identityOf(r));
  });
  route('get', '/projects', 'project.read', (r) =>
    service().projects.list(identityOf(r), listProjectsSchema.parse(r.query)),
  );
  route('post', '/projects', 'project.manage', async (r, s) =>
    s
      .status(201)
      .json(await service().projects.create(identityOf(r), createProjectSchema.parse(r.body))),
  );
  route('get', '/projects/:id', 'project.read', (r) => {
    emptySchema.parse(r.query);
    return service().projects.detail(identityOf(r), id(r));
  });
  route('patch', '/projects/:id', 'project.manage', (r) =>
    service().projects.edit(identityOf(r), id(r), editProjectSchema.parse(r.body)),
  );
  route('post', '/projects/:id/status', 'project.manage', (r) =>
    service().projects.status(identityOf(r), id(r), projectStatusSchema.parse(r.body).status),
  );
  route('post', '/projects/:id/archive', 'project.manage', (r) => {
    emptySchema.parse(r.body);
    return service().projects.status(identityOf(r), id(r), 'ARCHIVED');
  });
  route('get', '/projects/:id/environments', 'project.read', (r) =>
    service().projects.environments(identityOf(r), id(r), pageSchema.parse(r.query)),
  );
  route('post', '/projects/:id/environments', 'project.manage', async (r, s) =>
    s
      .status(201)
      .json(
        await service().projects.createEnvironment(
          identityOf(r),
          id(r),
          createEnvironmentSchema.parse(r.body),
        ),
      ),
  );
  route('patch', '/projects/:id/environments/:environmentId', 'project.manage', (r) =>
    service().projects.editEnvironment(
      identityOf(r),
      id(r),
      idSchema.parse(r.params.environmentId),
      editEnvironmentSchema.parse(r.body),
    ),
  );
  route('get', '/projects/:id/versions', 'version.read', (r) =>
    service().versions.list(identityOf(r), id(r), listVersionsSchema.parse(r.query)),
  );
  route('post', '/projects/:id/versions', 'version.write', async (r, s) =>
    s
      .status(201)
      .json(
        await service().versions.create(identityOf(r), id(r), createVersionSchema.parse(r.body)),
      ),
  );
  route('get', '/versions/:id', 'version.read', (r) => {
    emptySchema.parse(r.query);
    return service().versions.detail(identityOf(r), id(r));
  });
  route('get', '/versions/:id/requests', 'version.read', (r) =>
    service().versions.references(identityOf(r), id(r), pageSchema.parse(r.query)),
  );
  route('patch', '/versions/:id', 'version.write', (r) =>
    service().versions.edit(identityOf(r), id(r), editVersionSchema.parse(r.body)),
  );
  route('get', '/incidents', 'incident.read', (r) =>
    service().incidents.list(identityOf(r), listIncidentsSchema.parse(r.query)),
  );
  route('post', '/incidents', 'incident.write', async (r, s) =>
    s
      .status(201)
      .json(await service().incidents.create(identityOf(r), createIncidentSchema.parse(r.body))),
  );
  route('get', '/incidents/:id', 'incident.read', (r) => {
    emptySchema.parse(r.query);
    return service().incidents.detail(identityOf(r), id(r));
  });
  route('patch', '/incidents/:id', 'incident.write', (r) =>
    service().incidents.edit(identityOf(r), id(r), editIncidentSchema.parse(r.body)),
  );
  route('post', '/incidents/:id/status', 'incident.write', (r) =>
    service().incidents.transition(identityOf(r), id(r), incidentStatusSchema.parse(r.body).status),
  );
  route('post', '/incidents/:id/resolve', 'incident.write', (r) =>
    service().incidents.transition(
      identityOf(r),
      id(r),
      'RESOLVED',
      resolveIncidentSchema.parse(r.body).resolutionNotes,
    ),
  );
  route('post', '/incidents/:id/close', 'incident.write', (r) => {
    emptySchema.parse(r.body);
    return service().incidents.transition(identityOf(r), id(r), 'CLOSED');
  });
  route('get', '/approval-policies', 'policy.read', (r) =>
    service().policies.list(identityOf(r), listPoliciesSchema.parse(r.query)),
  );
  route('post', '/approval-policies', 'policy.manage', async (r, s) =>
    s
      .status(201)
      .json(await service().policies.create(identityOf(r), createPolicySchema.parse(r.body))),
  );
  route('get', '/approval-policies/:id', 'policy.read', (r) => {
    emptySchema.parse(r.query);
    return service().policies.detail(identityOf(r), id(r));
  });
  route('patch', '/approval-policies/:id', 'policy.manage', (r) =>
    service().policies.edit(identityOf(r), id(r), editPolicySchema.parse(r.body)),
  );
  for (const action of ['activate', 'deactivate'] as const)
    route('post', `/approval-policies/:id/${action}`, 'policy.manage', (r) => {
      emptySchema.parse(r.body);
      return service().policies.activate(identityOf(r), id(r), action === 'activate');
    });
  route('get', '/projects/:id/environments/:environmentId/approval-policy', 'policy.read', (r) => {
    emptySchema.parse(r.query);
    return service().policies.current(identityOf(r), id(r), idSchema.parse(r.params.environmentId));
  });
  route('get', '/deployment-requests', 'request.read', (r) =>
    service().requests.list(identityOf(r), listRequestsSchema.parse(r.query)),
  );
  route('get', '/deployment-requests/pending', 'request.read', (r) =>
    service().requests.list(identityOf(r), listRequestsSchema.parse(r.query), true),
  );
  route('post', '/deployment-requests', 'request.create', async (r, s) =>
    s
      .status(201)
      .json(await service().requests.create(identityOf(r), createRequestSchema.parse(r.body))),
  );
  route('get', '/deployment-requests/:id', 'request.read', (r) => {
    emptySchema.parse(r.query);
    return service().requests.detail(identityOf(r), id(r));
  });
  route('get', '/deployment-requests/:id/approvals', 'request.read', (r) =>
    service().requests.approvals(identityOf(r), id(r), pageSchema.parse(r.query)),
  );
  route('post', '/deployment-requests/:id/cancel', 'request.cancel', (r) =>
    service().requests.cancel(identityOf(r), id(r), cancelRequestSchema.parse(r.body)),
  );
  route('post', '/deployment-requests/:id/approve', 'approval.decide', (r) =>
    service().approvals.decide(
      identityOf(r),
      id(r),
      'APPROVED',
      approveSchema.parse(r.body).comment ?? null,
    ),
  );
  route('post', '/deployment-requests/:id/reject', 'approval.decide', (r) =>
    service().approvals.decide(
      identityOf(r),
      id(r),
      'REJECTED',
      rejectSchema.parse(r.body).comment,
    ),
  );
  route('post', '/github/connect/start', 'github.manage', (r) =>
    service().github.connection.start(
      identityOf(r),
      startConnectionSchema.parse(r.body).installationId,
    ),
  );
  // OAuth GET is protected by the one-use state + PKCE, not a custom CSRF header from GitHub.
  router.get(
    '/github/connect/callback',
    authenticate(config, identity),
    requireCapability('github.manage'),
    limiter.middleware('github-callback', 30, 60000),
    async (r, s) => {
      const input = callbackSchema.parse(r.query);
      s.json(await service().github.connection.callback(identityOf(r), input.state, input.code));
    },
  );
  route('get', '/github/installations', 'github.read', (r) =>
    service().github.listInstallations(identityOf(r), pageSchema.parse(r.query)),
  );
  route('get', '/github/installations/:id', 'github.read', (r) => {
    emptySchema.parse(r.query);
    return service().github.detailInstallation(identityOf(r), id(r));
  });
  route('post', '/github/installations/:id/sync', 'github.manage', (r) => {
    emptySchema.parse(r.body);
    return service().github.syncInstallation(identityOf(r), id(r));
  });
  route('post', '/github/installations/:id/unlink', 'github.manage', (r) => {
    emptySchema.parse(r.body);
    return service().github.unlinkInstallation(identityOf(r), id(r));
  });
  route('get', '/github/installations/:id/repositories', 'github.read', (r) => {
    emptySchema.parse(r.query);
    return service().github.discoverRepositories(identityOf(r), id(r));
  });
  route('get', '/github/repositories', 'github.read', (r) =>
    service().github.listRepositories(identityOf(r), pageSchema.parse(r.query)),
  );
  route('get', '/projects/:id/github-repository', 'github.read', (r) => {
    emptySchema.parse(r.query);
    return service().github.projectRepository(identityOf(r), id(r));
  });
  route('post', '/projects/:id/github-repository', 'github.manage', (r) => {
    const input = linkRepositorySchema.parse(r.body);
    return service().github.linkRepository(
      identityOf(r),
      id(r),
      input.installationId,
      input.repositoryId,
    );
  });
  route('post', '/github/repositories/:id/sync', 'github.manage', (r) => {
    emptySchema.parse(r.body);
    return service().github.syncRepository(identityOf(r), id(r));
  });
  route('post', '/github/repositories/:id/unlink', 'github.manage', (r) => {
    emptySchema.parse(r.body);
    return service().github.unlinkRepository(identityOf(r), id(r));
  });
  route('get', '/github/repositories/:id/workflows', 'github.read', (r) =>
    service().github.workflows(identityOf(r), id(r), pageSchema.parse(r.query)),
  );
  route('post', '/github/repositories/:id/workflows/sync', 'github.manage', (r) => {
    emptySchema.parse(r.body);
    return service().github.syncWorkflows(identityOf(r), id(r));
  });
  for (const action of ['authorize', 'deauthorize'] as const)
    route('post', `/github/workflows/:id/${action}`, 'github.manage', (r) => {
      emptySchema.parse(r.body);
      return service().github.authorizeWorkflow(identityOf(r), id(r), action === 'authorize');
    });
  route('get', '/github/workflows/:id/environments', 'github.read', (r) => {
    return service().github.environments(identityOf(r), id(r), pageSchema.parse(r.query));
  });
  route('put', '/github/workflows/:id/environments/:environmentId', 'github.manage', (r) =>
    service().github.setEnvironment(
      identityOf(r),
      id(r),
      idSchema.parse(r.params.environmentId),
      environmentPermissionSchema.parse(r.body).isEnabled,
    ),
  );
  route('post', '/versions/:id/verify', 'version.verify', (r) => {
    emptySchema.parse(r.body);
    return service().github.verifyVersion(identityOf(r), id(r));
  });
  route('get', '/versions/:id/verification', 'version.read', (r) => {
    emptySchema.parse(r.query);
    return service().github.verification(identityOf(r), id(r));
  });
  return router;
}
