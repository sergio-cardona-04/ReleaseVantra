import { afterAll, beforeAll, expect, test } from 'vitest';
import request from 'supertest';
import { Pool } from 'pg';
import { randomUUID } from 'node:crypto';
import type { AuthProfile, MembershipRole } from '@releasevantra/shared';
import { createApp } from '../../src/app.js';
import { readAuthConfig } from '../../src/config/auth.js';
import { createDatabaseClient } from '../../src/infrastructure/database/client.js';
import { IdentityStore } from '../../src/modules/identity/identity-store.js';
import { IdentityService } from '../../src/modules/identity/identity-service.js';
import { RateLimiter } from '../../src/modules/identity/http-security.js';
import type { AuthenticatedRequest, Capability } from '../../src/modules/identity/rbac.js';
import {
  BusinessTransactions,
  conflict,
  type BusinessContext,
} from '../../src/modules/business/context.js';
import { createBusinessServices } from '../../src/modules/business/services.js';
import { insert } from '../persistence/fixtures.js';
import { seedDatabase } from '../../prisma/seed-data.js';
import { createPolicySchema } from '../../src/modules/approval-policies/approval-policies.validation.js';

const name = process.env.A3_TEST_DATABASE;
if (!name || !/^releasevantra_test_[a-f0-9]{32}$/.test(name))
  throw new Error('Usa test:approvals; fixtures prohibidos en desarrollo.');
const checked = (key: string) => {
  const url = process.env[key];
  if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/' + name)
    throw new Error('Base temporal no autorizada.');
  return url;
};
const admin = new Pool({ connectionString: checked('A3_TEST_ADMIN_URL'), max: 4 });
const normal = new Pool({ connectionString: checked('A3_TEST_APP_URL'), max: 2 });
const orm = createDatabaseClient(checked('A3_TEST_APP_URL'), 5);
const seed = createDatabaseClient(checked('A3_TEST_ADMIN_URL'), 1);
const store = new IdentityStore(checked('A4_TEST_AUTH_URL'));
const identity = new IdentityService(store, orm);
const transactions = new BusinessTransactions(orm);
const business = createBusinessServices(transactions, store);
const origin = 'http://127.0.0.1:5173';
const app = createApp({
  identity,
  business,
  authConfig: readAuthConfig({ NODE_ENV: 'test', AUTH_ORIGINS: origin }),
  limiter: new RateLimiter(Date.now, 1000),
});
const password = 'A6 isolated integration passphrase!';
const unique = () => randomUUID().replaceAll('-', '');
function client() {
  const agent = request.agent(app);
  return {
    agent,
    async send(method: 'post' | 'patch', path: string, body: object) {
      const csrf = await agent.get('/api/auth/csrf').expect(200);
      return agent[method](path)
        .set('Origin', origin)
        .set('X-CSRF-Token', String(csrf.body.csrfToken))
        .send(body);
    },
  };
}
type Actor = { c: ReturnType<typeof client>; profile: AuthProfile; context: AuthenticatedRequest };
const ok = async (response: Promise<request.Response>, status = 200) => {
  const r = await response;
  expect(r.status, JSON.stringify(r.body)).toBe(status);
  return r.body;
};
function actor(c: ReturnType<typeof client>, response: request.Response): Actor {
  const cookie = (response.headers['set-cookie'] as unknown as string[]).find((v) =>
    v.startsWith('rv_session='),
  )!;
  const profile = response.body as AuthProfile;
  return { c, profile, context: { profile, token: cookie.split(';')[0]!.slice(11) } };
}
const person = () => ({
  firstName: 'A6',
  lastName: 'Fixture',
  email: unique() + '@tests.example',
  password,
  confirmation: password,
});
const org = (a: Actor) => a.profile.activeOrganization!.id;
const member = (a: Actor) => a.profile.activeOrganization!.membershipId;
async function register(plan = 'ENTERPRISE') {
  const c = client();
  const r = await c.send('post', '/api/auth/register', {
    person: person(),
    organization: {
      name: 'A6 fixture',
      slug: 'a6-' + unique(),
      industry: 'Software',
      timezone: 'UTC',
      plan,
    },
  });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return actor(c, r);
}
async function invite(owner: Actor, role: MembershipRole) {
  const p = person(),
    c = client();
  const invitation = await ok(
    owner.c.send('post', `/api/organizations/${org(owner)}/invitations`, { email: p.email, role }),
    201,
  );
  const token = new URL(invitation.invitationUrl).pathname.split('/').at(-1)!;
  const r = await c.send('post', '/api/invitations/accept', { token, person: p });
  expect(r.status, JSON.stringify(r.body)).toBe(201);
  return actor(c, r);
}
let owner: Actor,
  developer: Actor,
  developer2: Actor,
  approver: Actor,
  approver2: Actor,
  operator: Actor,
  auditor: Actor,
  other: Actor;
beforeAll(async () => {
  const seedPassword = randomUUID();
  await seedDatabase(seed, seedPassword);
  await seedDatabase(seed, seedPassword);
  owner = await register();
  developer = await invite(owner, 'DEVELOPER');
  developer2 = await invite(owner, 'DEVELOPER');
  approver = await invite(owner, 'APPROVER');
  approver2 = await invite(owner, 'APPROVER');
  operator = await invite(owner, 'OPERATOR');
  auditor = await invite(owner, 'AUDITOR');
  other = await register();
});
afterAll(async () => {
  await identity.close();
  await seed.$disconnect();
  await admin.end();
  await normal.end();
});

// Every synthetic GitHub resource below is confined to this runner's temporary database.
async function graph(requiredApprovals = 2, actor = owner, policySettings: object = {}) {
  const project = await ok(
    actor.c.send('post', '/api/projects', { name: 'A6 project', slug: 'p-' + unique() }),
    201,
  );
  const environment = await ok(
    actor.c.send('post', `/api/projects/${project.id}/environments`, {
      name: 'Staging',
      code: 'STAGING',
    }),
    201,
  );
  const connection = await admin.connect();
  let repository: string,
    installation: string,
    workflow: string,
    permission: string,
    version: string;
  try {
    const organization_id = org(actor),
      external = BigInt('0x' + unique().slice(0, 12)).toString();
    installation = await insert(connection, 'github_installations', {
      organization_id,
      github_installation_id: external,
      github_account_id: external,
      github_account_login: 'fixture-only',
      github_account_type: 'ORGANIZATION',
      status: 'ACTIVE',
      installed_at: new Date(),
    });
    repository = await insert(connection, 'github_repositories', {
      organization_id,
      project_id: project.id,
      installation_id: installation,
      github_repository_id: external,
      owner_login: 'fixture-only',
      name: 'a6',
      full_name: 'fixture-only/a6',
      default_branch: 'main',
      visibility: 'PRIVATE',
      status: 'ACTIVE',
    });
    workflow = await insert(connection, 'github_workflows', {
      organization_id,
      repository_id: repository,
      github_workflow_id: external,
      name: 'Fixture workflow',
      file_path: '.github/workflows/fixture.yml',
      github_state: 'active',
      supports_dispatch: true,
      is_authorized: true,
    });
    permission = await insert(connection, 'workflow_environment_permissions', {
      organization_id,
      workflow_id: workflow,
      environment_id: environment.id,
      is_enabled: true,
    });
    version = await insert(connection, 'versions', {
      organization_id,
      project_id: project.id,
      repository_id: repository,
      version_label: 'fixture-v1',
      commit_sha: 'a'.repeat(40),
      source_ref: 'refs/heads/main',
      verification_status: 'VERIFIED',
      created_by_membership_id: member(actor),
    });
  } finally {
    connection.release();
  }
  const policy = await ok(
    actor.c.send('post', '/api/approval-policies', {
      environmentId: environment.id,
      requiredApprovals,
      ...policySettings,
    }),
    201,
  );
  return {
    project,
    environment,
    repository,
    installation,
    workflow,
    permission,
    version,
    policy,
    body: {
      projectId: project.id as string,
      environmentId: environment.id as string,
      versionId: version,
      workflowId: workflow,
      idempotencyKey: randomUUID(),
      title: 'A6 deployment',
      justification: 'Controlled fixture deployment request',
    },
  };
}
const submit = async (f: Awaited<ReturnType<typeof graph>>, who = developer) =>
  ok(
    who.c.send('post', '/api/deployment-requests', { ...f.body, idempotencyKey: randomUUID() }),
    201,
  );
const decide = (who: Actor, id: string, action = 'approve', body: object = {}) =>
  who.c.send('post', `/api/deployment-requests/${id}/${action}`, body);
const cancel = (who: Actor, id: string) =>
  who.c.send('post', `/api/deployment-requests/${id}/cancel`, { reason: 'SUPERSEDED' });
const events = async (id: string) =>
  (
    await admin.query('SELECT * FROM outbox_events WHERE resource_id=$1 ORDER BY created_at,id', [
      id,
    ])
  ).rows;
const row = async (id: string) =>
  (await admin.query('SELECT * FROM deployment_requests WHERE id=$1', [id])).rows[0];

test('API A6 exige sesión, CSRF y origen autorizado', async () => {
  for (const path of ['/approval-policies', '/deployment-requests', '/deployment-requests/pending'])
    await request(app)
      .get('/api' + path)
      .expect(401);
  await developer.c.agent.post('/api/deployment-requests').send({}).expect(403);
  const csrf = await developer.c.agent.get('/api/auth/csrf').expect(200);
  await developer.c.agent
    .post('/api/deployment-requests')
    .set('Origin', 'https://hostile.example')
    .set('X-CSRF-Token', csrf.body.csrfToken)
    .send({})
    .expect(403);
});

test('ADMIN configura y consulta política; edición y activación repetidas no escriben eventos', async () => {
  const f = await graph();
  expect(f.policy.prevent_self_approval).toBe(true);
  const initial = await events(f.policy.id);
  expect(
    await ok(
      owner.c.send('patch', '/api/approval-policies/' + f.policy.id, { requiredApprovals: 2 }),
    ),
  ).toEqual(f.policy);
  await ok(owner.c.send('post', `/api/approval-policies/${f.policy.id}/activate`, {}));
  expect(await events(f.policy.id)).toEqual(initial);
  const changed = await ok(
    owner.c.send('patch', '/api/approval-policies/' + f.policy.id, { requiredApprovals: 3 }),
  );
  expect(changed.required_approvals).toBe(3);
  const emitted = await events(f.policy.id);
  expect(emitted).toHaveLength(initial.length + 1);
  expect(emitted.at(-1)).toMatchObject({
    status: 'PENDING',
    payload: {
      metadata: {
        changedFields: ['required_approvals'],
        changes: { required_approvals: { before: 2, after: 3 } },
      },
    },
  });
  const current = await ok(
    developer.c.agent.get(
      `/api/projects/${f.project.id}/environments/${f.environment.id}/approval-policy`,
    ),
  );
  expect(current.policy.id).toBe(f.policy.id);
  await auditor.c.agent.get('/api/approval-policies?limit=1&page=1&isActive=true').expect(200);
});
test.each(['DEVELOPER', 'APPROVER', 'OPERATOR', 'AUDITOR'] as const)(
  '%s no administra políticas',
  async (role) => {
    const who = { DEVELOPER: developer, APPROVER: approver, OPERATOR: operator, AUDITOR: auditor }[
      role
    ];
    const f = await graph();
    expect(
      (await who.c.send('patch', `/api/approval-policies/${f.policy.id}`, { requiredApprovals: 1 }))
        .status,
    ).toBe(403);
    expect(
      (
        await who.c.send('post', '/api/approval-policies', {
          environmentId: f.environment.id,
          requiredApprovals: 1,
        })
      ).status,
    ).toBe(403);
    expect(
      (await who.c.send('post', `/api/approval-policies/${f.policy.id}/deactivate`, {})).status,
    ).toBe(403);
  },
);
test.each([
  { requiredApprovals: -1 },
  { requiredApprovals: 1.5 },
  { requiredApprovals: '2' },
  { riskThreshold: 101 },
  { riskThreshold: -1 },
  { preventSelfApproval: false },
  { organization_id: randomUUID() },
  { environmentId: randomUUID() },
])('PATCH política rechaza entrada inválida %j', async (body) => {
  const f = await graph();
  expect((await owner.c.send('patch', '/api/approval-policies/' + f.policy.id, body)).status).toBe(
    422,
  );
});
test('políticas ajenas y ambiente que no pertenece al proyecto permanecen inaccesibles', async () => {
  const f = await graph(),
    foreign = await graph(2, other);
  await other.c.agent.get('/api/approval-policies/' + f.policy.id).expect(404);
  expect(
    (
      await owner.c.send('post', '/api/approval-policies', {
        environmentId: foreign.environment.id,
        requiredApprovals: 2,
      })
    ).status,
  ).toBe(404);
  await owner.c.agent
    .get(`/api/projects/${foreign.project.id}/environments/${f.environment.id}/approval-policy`)
    .expect(404);
});
test('una única política activa: crear/activar otra falla sin desactivar la vigente', async () => {
  const f = await graph();
  expect(
    (
      await owner.c.send('post', '/api/approval-policies', {
        environmentId: f.environment.id,
        requiredApprovals: 3,
      })
    ).status,
  ).toBe(409);
  const next = await ok(
    owner.c.send('post', '/api/approval-policies', {
      environmentId: f.environment.id,
      requiredApprovals: 3,
      isActive: false,
    }),
    201,
  );
  expect(
    (await owner.c.send('post', `/api/approval-policies/${next.id}/activate`, {})).status,
  ).toBe(409);
  expect((await ok(owner.c.agent.get('/api/approval-policies/' + f.policy.id))).is_active).toBe(
    true,
  );
  await ok(owner.c.send('post', `/api/approval-policies/${f.policy.id}/deactivate`, {}));
  await ok(owner.c.send('post', `/api/approval-policies/${next.id}/activate`, {}));
});
test('política ausente o inactiva nunca significa aprobación automática', async () => {
  const f = await graph();
  await ok(owner.c.send('post', `/api/approval-policies/${f.policy.id}/deactivate`, {}));
  const absent = await owner.c.send('post', '/api/deployment-requests', f.body);
  expect(absent.status).toBe(403); // ADMIN does not inherit request.create.
  expect((await developer.c.send('post', '/api/deployment-requests', f.body)).status).toBe(404);
  expect(
    (
      await ok(
        owner.c.agent.get(
          `/api/projects/${f.project.id}/environments/${f.environment.id}/approval-policy`,
        ),
      )
    ).policy,
  ).toBeNull();
  expect(
    (
      await admin.query('SELECT count(*) FROM deployment_requests WHERE project_id=$1', [
        f.project.id,
      ])
    ).rows[0].count,
  ).toBe('0');
});
test('solo DEVELOPER envía; folio, actor, snapshot, SHA y ref vienen del servidor', async () => {
  const f = await graph();
  for (const who of [owner, approver, operator, auditor])
    expect((await who.c.send('post', '/api/deployment-requests', f.body)).status).toBe(403);
  const r = await submit(f);
  expect(r).toMatchObject({
    organization_id: org(owner),
    requested_by_membership_id: member(developer),
    status: 'PENDING_APPROVAL',
    target_commit_sha: 'a'.repeat(40),
    target_ref: 'refs/heads/main',
    required_approvals_snapshot: 2,
    decided_at: null,
  });
  expect(r.policy_snapshot).toMatchObject({
    schemaVersion: 1,
    policyId: f.policy.id,
    requiredApprovals: 2,
    requireOperator: true,
    preventSelfApproval: true,
    verificationStatus: 'VERIFIED',
    workflowPermissionId: f.permission,
  });
  expect((await events(r.id))[0]).toMatchObject({
    status: 'PENDING',
    actor_membership_id: member(developer),
    payload: { metadata: { status: 'PENDING_APPROVAL' } },
  });
  await owner.c.agent.get(`/api/deployment-requests/${r.id}`).expect(200);
  await auditor.c.agent.get(`/api/deployment-requests/${r.id}/approvals`).expect(200);
  await developer2.c.agent.get(`/api/deployment-requests/${r.id}`).expect(404);
  await operator.c.agent.get(`/api/deployment-requests/${r.id}`).expect(404);
  await other.c.agent.get(`/api/deployment-requests/${r.id}`).expect(404);
  await approver.c.agent.get('/api/deployment-requests/pending').expect(200);
});
test.each([
  'organization_id',
  'requested_by_membership_id',
  'target_commit_sha',
  'target_ref',
  'policy_snapshot',
  'required_approvals_snapshot',
  'status',
  'request_number',
])('no se acepta autoridad del cliente: %s', async (key) => {
  const f = await graph();
  expect(
    (await developer.c.send('post', '/api/deployment-requests', { ...f.body, [key]: 'forged' }))
      .status,
  ).toBe(422);
});
test.each([
  ['projects', 'status', 'INACTIVE', 'project'],
  ['projects', 'status', 'ARCHIVED', 'project'],
  ['environments', 'is_active', false, 'environment'],
  ['versions', 'verification_status', 'PENDING', 'version'],
  ['versions', 'verification_status', 'INVALID', 'version'],
  ['github_repositories', 'status', 'INACCESSIBLE', 'repository'],
  ['github_repositories', 'status', 'UNLINKED', 'repository'],
  ['github_installations', 'status', 'SUSPENDED', 'installation'],
  ['github_workflows', 'github_state', 'disabled_manually', 'workflow'],
  ['github_workflows', 'is_authorized', false, 'workflow'],
  ['github_workflows', 'supports_dispatch', false, 'workflow'],
  ['workflow_environment_permissions', 'is_enabled', false, 'permission'],
] as const)(
  'recurso no operativo bloquea envío: %s.%s=%s',
  async (table, field, value, resource) => {
    const f = await graph();
    const id =
      resource === 'project'
        ? f.project.id
        : resource === 'environment'
          ? f.environment.id
          : f[resource];
    await admin.query(`UPDATE ${table} SET ${field}=$1 WHERE id=$2`, [value, id]);
    expect((await developer.c.send('post', '/api/deployment-requests', f.body)).status).toBe(409);
    expect(
      (
        await admin.query('SELECT count(*) FROM deployment_requests WHERE project_id=$1', [
          f.project.id,
        ])
      ).rows[0].count,
    ).toBe('0');
  },
);
test.each(['environmentId', 'versionId', 'workflowId'] as const)(
  'UUID de otro proyecto se rechaza: %s',
  async (field) => {
    const f = await graph(),
      g = await graph();
    expect(
      (
        await developer.c.send('post', '/api/deployment-requests', {
          ...f.body,
          [field]: g.body[field],
        })
      ).status,
    ).toBe(404);
  },
);
test('recursos de otra empresa, permiso ausente y ref persistida inválida no se aceptan', async () => {
  const f = await graph(),
    g = await graph(2, other);
  expect(
    (
      await developer.c.send('post', '/api/deployment-requests', {
        ...f.body,
        versionId: g.version,
      })
    ).status,
  ).toBe(404);
  await admin.query('DELETE FROM workflow_environment_permissions WHERE id=$1', [f.permission]);
  expect((await developer.c.send('post', '/api/deployment-requests', f.body)).status).toBe(404);
  const h = await graph();
  await admin.query('UPDATE versions SET source_ref=$1 WHERE id=$2', [
    'refs/heads/../bad',
    h.version,
  ]);
  expect((await developer.c.send('post', '/api/deployment-requests', h.body)).status).toBe(409);
});
test('reintento concurrente de envío confirma un folio, un recurso y un solo evento', async () => {
  const f = await graph();
  const result = await Promise.all([
    developer.c.send('post', '/api/deployment-requests', f.body),
    developer.c.send('post', '/api/deployment-requests', f.body),
  ]);
  result.forEach((r) => expect(r.status, JSON.stringify(r.body)).toBe(201));
  expect(result[0]!.body).toEqual(result[1]!.body);
  expect(await events(result[0]!.body.id)).toHaveLength(1);
  expect(
    (
      await developer.c.send('post', '/api/deployment-requests', {
        ...f.body,
        title: 'Conflicting retry',
      })
    ).status,
  ).toBe(409);
  const secondActor = await ok(developer2.c.send('post', '/api/deployment-requests', f.body), 201);
  expect(secondActor.id).not.toBe(result[0]!.body.id);
});
test('folios concurrentes son únicos, crecientes y aislados por empresa', async () => {
  const f = await graph(),
    foreign = await graph(2, other),
    foreignDeveloper = await invite(other, 'DEVELOPER');
  const results = await Promise.all(Array.from({ length: 5 }, () => submit(f)));
  const numbers = results.map((r) => r.request_number as number).sort((a, b) => a - b);
  expect(new Set(numbers).size).toBe(5);
  expect(numbers).toEqual(Array.from({ length: 5 }, (_, i) => numbers[0]! + i));
  const otherRequest = await submit(foreign, foreignDeveloper);
  expect(otherRequest.request_number).toBe(1);
});
test('una aprobación no basta; dos aprueban sin crear ejecución ni consumir cuota', async () => {
  const f = await graph(),
    r = await submit(f);
  const first = await ok(decide(approver, r.id, 'approve', { comment: 'First safe comment' }));
  expect(first.request.status).toBe('PENDING_APPROVAL');
  expect(first.request.decided_at).toBeNull();
  const final = await ok(decide(approver2, r.id));
  expect(final.request.status).toBe('APPROVED');
  expect(final.request.decided_at).not.toBeNull();
  const decisions = await ok(
    auditor.c.agent.get(`/api/deployment-requests/${r.id}/approvals?limit=1&page=2`),
  );
  expect(decisions.total).toBe(2);
  expect(decisions.items).toHaveLength(1);
  await operator.c.agent.get('/api/deployment-requests/' + r.id).expect(200);
  expect(
    (
      await admin.query('SELECT count(*) FROM pipeline_executions WHERE deployment_request_id=$1', [
        r.id,
      ])
    ).rows[0].count,
  ).toBe('0');
  expect(
    (await admin.query('SELECT count(*) FROM execution_quota_reservations')).rows[0].count,
  ).toBe('0');
  const approvalEvents = await events(first.approval.id);
  expect(JSON.stringify(approvalEvents)).not.toContain('First safe comment');
});
test.each(['ADMIN', 'DEVELOPER', 'OPERATOR', 'AUDITOR'] as const)(
  '%s no decide solicitudes',
  async (role) => {
    const who = { ADMIN: owner, DEVELOPER: developer, OPERATOR: operator, AUDITOR: auditor }[role];
    const r = await submit(await graph());
    expect((await decide(who, r.id)).status).toBe(403);
  },
);
test('cambiar al solicitante a APPROVER nunca habilita autoaprobación ni autorrechazo', async () => {
  const r = await submit(await graph());
  await ok(owner.c.send('patch', `/api/members/${member(developer)}/role`, { role: 'APPROVER' }));
  try {
    expect((await decide(developer, r.id)).status).toBe(403);
    expect(
      (await decide(developer, r.id, 'reject', { comment: 'Self rejection forbidden' })).status,
    ).toBe(403);
  } finally {
    await ok(
      owner.c.send('patch', `/api/members/${member(developer)}/role`, { role: 'DEVELOPER' }),
    );
  }
});
test('rechazo con comentario cierra, conserva votos previos y bloquea nuevos', async () => {
  const r = await submit(await graph());
  await ok(decide(approver, r.id));
  expect((await decide(approver2, r.id, 'reject', { comment: 'short' })).status).toBe(422);
  const rejected = await ok(
    decide(approver2, r.id, 'reject', { comment: 'Rejected with sufficient context' }),
  );
  expect(rejected.request.status).toBe('REJECTED');
  expect(
    (await admin.query('SELECT count(*) FROM approvals WHERE deployment_request_id=$1', [r.id]))
      .rows[0].count,
  ).toBe('2');
  expect((await cancel(developer, r.id)).status).toBe(409);
  expect(
    (await decide(approver, r.id, 'reject', { comment: 'Attempt to replace prior decision' }))
      .status,
  ).toBe(409);
});
test('decisión repetida idéntica es idempotente; comentario distinto no reemplaza evidencia', async () => {
  const r = await submit(await graph(1));
  const first = await ok(decide(approver, r.id, 'approve', { comment: 'Original decision' }));
  const initial = await events(first.approval.id),
    requestEvents = await events(r.id);
  expect(await ok(decide(approver, r.id, 'approve', { comment: 'Original decision' }))).toEqual(
    first,
  );
  expect(await events(first.approval.id)).toEqual(initial);
  expect(await events(r.id)).toEqual(requestEvents);
  expect(
    (await decide(approver, r.id, 'approve', { comment: 'Different decision text' })).status,
  ).toBe(409);
  expect((await decide(approver2, r.id)).status).toBe(409);
});
test('cancelación del solicitante conserva actor, fecha y motivo permitido en Outbox', async () => {
  const r = await submit(await graph());
  expect((await cancel(owner, r.id)).status).toBe(403);
  expect((await cancel(developer2, r.id)).status).toBe(404);
  const cancelled = await ok(cancel(developer, r.id));
  expect(cancelled.status).toBe('CANCELLED');
  expect(cancelled.decided_at).not.toBeNull();
  expect((await events(r.id)).at(-1)).toMatchObject({
    status: 'PENDING',
    actor_membership_id: member(developer),
    payload: {
      metadata: { previousStatus: 'PENDING_APPROVAL', status: 'CANCELLED', reason: 'SUPERSEDED' },
    },
  });
  expect((await cancel(developer, r.id)).status).toBe(409);
  expect((await decide(approver, r.id)).status).toBe(409);
});
test('dos aprobadores simultáneos dejan exactamente dos votos y APPROVED', async () => {
  const r = await submit(await graph());
  const responses = await Promise.all([decide(approver, r.id), decide(approver2, r.id)]);
  expect(responses.map((r) => r.status)).toEqual([200, 200]);
  expect((await row(r.id)).status).toBe('APPROVED');
  expect(
    (await admin.query('SELECT count(*) FROM approvals WHERE deployment_request_id=$1', [r.id]))
      .rows[0].count,
  ).toBe('2');
});
test('doble clic concurrente no suma dos votos ni emite dos eventos', async () => {
  const r = await submit(await graph());
  const responses = await Promise.all([decide(approver, r.id), decide(approver, r.id)]);
  expect(responses.map((r) => r.status)).toEqual([200, 200]);
  expect(responses[0]!.body.approval.id).toBe(responses[1]!.body.approval.id);
  expect(await events(responses[0]!.body.approval.id)).toHaveLength(1);
  expect((await row(r.id)).status).toBe('PENDING_APPROVAL');
});
test('aprobación y rechazo concurrentes conservan el orden serializado y estado coherente', async () => {
  const r = await submit(await graph(1));
  const responses = await Promise.all([
    decide(approver, r.id),
    decide(approver2, r.id, 'reject', { comment: 'Concurrent rejection context' }),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
  const stored = await row(r.id);
  const votes = (
    await admin.query('SELECT decision FROM approvals WHERE deployment_request_id=$1', [r.id])
  ).rows;
  expect(votes).toHaveLength(1);
  expect(votes[0].decision).toBe(stored.status);
});
test('cancelación frente a última aprobación confirma una sola transición terminal', async () => {
  const r = await submit(await graph(1));
  const responses = await Promise.all([decide(approver, r.id), cancel(developer, r.id)]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 409]);
  const stored = await row(r.id),
    count = Number(
      (await admin.query('SELECT count(*) FROM approvals WHERE deployment_request_id=$1', [r.id]))
        .rows[0].count,
    );
  expect(['APPROVED', 'CANCELLED']).toContain(stored.status);
  expect(count).toBe(stored.status === 'APPROVED' ? 1 : 0);
});
test('cambio de política concurrente congela una versión completa y no altera solicitudes anteriores', async () => {
  const f = await graph(),
    old = await submit(f);
  const [created] = await Promise.all([
    submit(f),
    ok(
      owner.c.send('patch', `/api/approval-policies/${f.policy.id}`, {
        requiredApprovals: 3,
        requireOperator: false,
      }),
    ),
  ]);
  expect([
    [2, true],
    [3, false],
  ]).toContainEqual([created.required_approvals_snapshot, created.policy_snapshot.requireOperator]);
  const fresh = await submit(f);
  expect(fresh.required_approvals_snapshot).toBe(3);
  expect((await row(old.id)).policy_snapshot).toEqual(old.policy_snapshot);
  await ok(decide(approver, old.id));
  expect((await ok(decide(approver2, old.id))).request.status).toBe('APPROVED');
});
test('revocación concurrente revalida el rol en PostgreSQL y bloquea decisiones posteriores', async () => {
  const voter = await invite(owner, 'APPROVER'),
    r = await submit(await graph());
  const [decision, revoke] = await Promise.all([
    decide(voter, r.id),
    owner.c.send('post', `/api/members/${member(voter)}/revoke`, {}),
  ]);
  expect(revoke.status).toBe(200);
  expect([200, 403]).toContain(decision.status);
  const count = Number(
    (await admin.query('SELECT count(*) FROM approvals WHERE deployment_request_id=$1', [r.id]))
      .rows[0].count,
  );
  expect(count).toBe(decision.status === 200 ? 1 : 0);
  expect((await decide(voter, r.id)).status).toBe(403);
});
test('rol degradado, aprobador ajeno y suscripción suspendida no conceden decisiones', async () => {
  const foreign = await invite(other, 'APPROVER'),
    voter = await invite(owner, 'APPROVER'),
    r = await submit(await graph());
  expect((await decide(foreign, r.id)).status).toBe(404);
  await ok(owner.c.send('patch', `/api/members/${member(voter)}/role`, { role: 'AUDITOR' }));
  expect((await decide(voter, r.id)).status).toBe(403);
  await ok(owner.c.send('post', '/api/subscription/suspend', {}));
  try {
    expect((await decide(approver, r.id)).status).toBe(409);
    expect(
      (await developer.c.send('post', '/api/deployment-requests', await graphBodyWithoutWrites(r)))
        .status,
    ).toBe(409);
    await auditor.c.agent.get('/api/deployment-requests/' + r.id).expect(200);
  } finally {
    await ok(owner.c.send('post', '/api/subscription/reactivate', {}));
  }
});
async function graphBodyWithoutWrites(r: {
  project_id: string;
  environment_id: string;
  version_id: string;
  workflow_id: string;
}) {
  return {
    projectId: r.project_id,
    environmentId: r.environment_id,
    versionId: r.version_id,
    workflowId: r.workflow_id,
    idempotencyKey: randomUUID(),
    title: 'Suspended',
    justification: 'Must remain blocked by subscription',
  };
}
test('cero aprobaciones solo aprueba mediante política explícita y recursos VERIFIED, sin ejecutar', async () => {
  const r = await submit(await graph(0));
  expect(r.status).toBe('APPROVED');
  expect(r.decided_at).not.toBeNull();
  expect(await events(r.id)).toHaveLength(2);
  expect((await decide(approver, r.id)).status).toBe(409);
});

const coherenceMessage =
  'Las políticas con cero aprobaciones no pueden exigir evaluación de riesgo.';
const riskConfigurations = [
  { riskThreshold: null, blockHighRisk: false },
  { riskThreshold: 0, blockHighRisk: false },
  { riskThreshold: 50, blockHighRisk: false },
  { riskThreshold: null, blockHighRisk: true },
  { riskThreshold: 0, blockHighRisk: true },
] as const;
const policyRow = async (id: string) =>
  (await admin.query('SELECT * FROM approval_policies WHERE id=$1', [id])).rows[0];
const policyAndEventCounts = async () =>
  (
    await admin.query(
      'SELECT (SELECT count(*) FROM approval_policies) policies,(SELECT count(*) FROM outbox_events) events',
    )
  ).rows[0];

test.each(
  [0, 1].flatMap((requiredApprovals) =>
    [true, false].flatMap((isActive) =>
      riskConfigurations.map((risk) => ({ requiredApprovals, isActive, ...risk })),
    ),
  ),
)('coherencia al crear políticas activas/inactivas: %j', async (configuration) => {
  const f = await graph();
  await ok(owner.c.send('post', `/api/approval-policies/${f.policy.id}/deactivate`, {}));
  const before = await policyAndEventCounts();
  const response = await owner.c.send('post', '/api/approval-policies', {
    environmentId: f.environment.id,
    ...configuration,
  });
  const coherent =
    configuration.requiredApprovals > 0 ||
    (configuration.riskThreshold === null && !configuration.blockHighRisk);
  expect(response.status, JSON.stringify(response.body)).toBe(coherent ? 201 : 409);
  if (!coherent) {
    expect(response.body.error).toMatchObject({ code: 'CONFLICT', message: coherenceMessage });
    expect(await policyAndEventCounts()).toEqual(before);
    return;
  }
  expect(response.body).toMatchObject({
    required_approvals: configuration.requiredApprovals,
    risk_threshold: configuration.riskThreshold,
    block_high_risk: configuration.blockHighRisk,
    is_active: configuration.isActive,
  });
  expect(await events(response.body.id)).toHaveLength(1);
  expect((await events(response.body.id))[0]).toMatchObject({ status: 'PENDING' });
  await ok(owner.c.send('post', `/api/approval-policies/${response.body.id}/activate`, {}));
});

test.each([
  { initial: 0, risk: {}, patch: { riskThreshold: 0 }, expected: 409 },
  { initial: 0, risk: {}, patch: { blockHighRisk: true }, expected: 409 },
  { initial: 1, risk: { riskThreshold: 0 }, patch: { requiredApprovals: 0 }, expected: 409 },
  { initial: 1, risk: { blockHighRisk: true }, patch: { requiredApprovals: 0 }, expected: 409 },
  {
    initial: 1,
    risk: { riskThreshold: 50, blockHighRisk: true },
    patch: { requiredApprovals: 0, riskThreshold: null },
    expected: 409,
  },
  {
    initial: 0,
    risk: {},
    patch: { requiredApprovals: 1, riskThreshold: 0, blockHighRisk: true },
    expected: 200,
  },
  {
    initial: 1,
    risk: { riskThreshold: 0, blockHighRisk: true },
    patch: { requiredApprovals: 0, riskThreshold: null, blockHighRisk: false },
    expected: 200,
  },
  { initial: 1, risk: {}, patch: { requiredApprovals: 0 }, expected: 200 },
  { initial: 0, risk: {}, patch: { riskThreshold: null, blockHighRisk: false }, expected: 200 },
])('coherencia de PATCH con estado combinado: %j', async ({ initial, risk, patch, expected }) => {
  const f = await graph(initial, owner, risk),
    historicalRequest = await submit(f);
  const before = await policyRow(f.policy.id),
    previousEvents = await events(f.policy.id);
  const previousRequest = await row(historicalRequest.id),
    previousRequestEvents = await events(historicalRequest.id);
  const response = await owner.c.send('patch', `/api/approval-policies/${f.policy.id}`, patch);
  expect(response.status, JSON.stringify(response.body)).toBe(expected);
  if (expected === 409) {
    expect(response.body.error.message).toBe(coherenceMessage);
    expect(await policyRow(f.policy.id)).toEqual(before);
    expect(await events(f.policy.id)).toEqual(previousEvents);
  } else {
    const updated = await policyRow(f.policy.id);
    expect(
      updated.required_approvals > 0 ||
        (updated.risk_threshold === null && !updated.block_high_risk),
    ).toBe(true);
    // Repeating the complete valid PATCH must still avoid writes and events.
    const updatedEvents = await events(f.policy.id);
    expect(
      (await owner.c.send('patch', `/api/approval-policies/${f.policy.id}`, patch)).status,
    ).toBe(200);
    expect(await policyRow(f.policy.id)).toEqual(updated);
    expect(await events(f.policy.id)).toEqual(updatedEvents);
    expect(updatedEvents.every((event) => event.status === 'PENDING')).toBe(true);
  }
  expect(await row(historicalRequest.id)).toEqual(previousRequest);
  expect(await events(historicalRequest.id)).toEqual(previousRequestEvents);
});

test.each(
  riskConfigurations
    .slice(1)
    .flatMap((risk) => [true, false].map((isActive) => ({ ...risk, isActive }))),
)(
  'coherencia histórica: consultar/desactivar/reparar sin activar ni utilizar configuración inválida %j',
  async ({ riskThreshold, blockHighRisk, isActive }) => {
    const f = await graph(0),
      oldRequest = await submit(f);
    const oldSnapshot = await row(oldRequest.id);
    // Legacy rows are simulated only in this isolated database; no migration or development UPDATE.
    await admin.query(
      'UPDATE approval_policies SET risk_threshold=$1,block_high_risk=$2,is_active=$3 WHERE id=$4',
      [riskThreshold, blockHighRisk, isActive, f.policy.id],
    );
    const before = await policyRow(f.policy.id),
      previousEvents = await events(f.policy.id);
    await owner.c.agent.get('/api/approval-policies/' + f.policy.id).expect(200);
    for (const response of [
      await owner.c.send('post', `/api/approval-policies/${f.policy.id}/activate`, {}),
      await owner.c.send('patch', `/api/approval-policies/${f.policy.id}`, {
        requireOperator: false,
      }),
      await owner.c.send('patch', `/api/approval-policies/${f.policy.id}`, {
        requiredApprovals: 0,
      }),
    ]) {
      expect(response.status).toBe(409);
      expect(response.body.error.message).toBe(coherenceMessage);
    }
    expect(await policyRow(f.policy.id)).toEqual(before);
    expect(await events(f.policy.id)).toEqual(previousEvents);
    if (isActive) {
      const counts = (
        await admin.query(
          'SELECT (SELECT count(*) FROM deployment_requests) requests,(SELECT count(*) FROM outbox_events) events',
        )
      ).rows[0];
      const response = await developer.c.send('post', '/api/deployment-requests', f.body);
      expect(response.status).toBe(409);
      expect(response.body.error.message).toBe(coherenceMessage);
      expect(
        (
          await admin.query(
            'SELECT (SELECT count(*) FROM deployment_requests) requests,(SELECT count(*) FROM outbox_events) events',
          )
        ).rows[0],
      ).toEqual(counts);
    }
    await ok(owner.c.send('post', `/api/approval-policies/${f.policy.id}/deactivate`, {}));
    await ok(
      owner.c.send('patch', `/api/approval-policies/${f.policy.id}`, { requiredApprovals: 1 }),
    );
    await ok(owner.c.send('post', `/api/approval-policies/${f.policy.id}/activate`, {}));
    expect((await submit(f)).status).toBe('PENDING_APPROVAL');
    expect(await row(oldRequest.id)).toEqual(oldSnapshot);
  },
);

test('coherencia histórica: limpiar ambas condiciones permite conservar cero y aprobar sin riesgo', async () => {
  const f = await graph(0);
  await admin.query(
    'UPDATE approval_policies SET risk_threshold=0,block_high_risk=true WHERE id=$1',
    [f.policy.id],
  );
  expect(
    (await owner.c.send('patch', `/api/approval-policies/${f.policy.id}`, { riskThreshold: null }))
      .status,
  ).toBe(409);
  const repaired = await ok(
    owner.c.send('patch', `/api/approval-policies/${f.policy.id}`, {
      riskThreshold: null,
      blockHighRisk: false,
    }),
  );
  expect(repaired.required_approvals).toBe(0);
  const request = await submit(f);
  expect(request.status).toBe('APPROVED');
  expect(await events(request.id)).toHaveLength(2);
  expect(
    (
      await admin.query('SELECT count(*) FROM risk_assessments WHERE deployment_request_id=$1', [
        request.id,
      ])
    ).rows[0].count,
  ).toBe('0');
});
test('riesgo sin evidencia bloquea aprobación final sin inventar evaluaciones', async () => {
  const f = await graph(1, owner, { riskThreshold: 50, blockHighRisk: true }),
    r = await submit(f);
  expect((await decide(approver, r.id)).status).toBe(409);
  expect((await row(r.id)).status).toBe('PENDING_APPROVAL');
  expect(
    (
      await admin.query('SELECT count(*) FROM risk_assessments WHERE deployment_request_id=$1', [
        r.id,
      ])
    ).rows[0].count,
  ).toBe('0');
  expect(
    (await admin.query('SELECT count(*) FROM approvals WHERE deployment_request_id=$1', [r.id]))
      .rows[0].count,
  ).toBe('0');
});
test.each([
  [20, 'LOW', 'ALLOW', 200],
  [80, 'HIGH', 'BLOCK', 409],
  [80, 'HIGH', 'ALLOW', 409],
] as const)(
  'evidencia sintética explícita de riesgo score=%s level=%s action=%s',
  async (score, level, action, expected) => {
    const f = await graph(1, owner, { riskThreshold: 50, blockHighRisk: true }),
      r = await submit(f);
    const c = await admin.connect();
    try {
      await insert(c, 'risk_assessments', {
        organization_id: org(owner),
        deployment_request_id: r.id,
        score,
        risk_level: level,
        factors: {},
        algorithm_version: 'fixture-only',
        recommendation: 'Fixture only, not a real risk assessment',
        policy_action: action,
        evaluated_at: new Date(),
      });
    } finally {
      c.release();
    }
    expect((await decide(approver, r.id)).status).toBe(expected);
  },
);
test('Team no habilita políticas de riesgo Enterprise', async () => {
  const team = await register('TEAM'),
    f = await graph(1, team);
  expect(
    (await team.c.send('patch', `/api/approval-policies/${f.policy.id}`, { riskThreshold: 50 }))
      .status,
  ).toBe(409);
});
test('revocar permiso no reescribe snapshot ni invalida votos históricos; A8 deberá revalidar operación', async () => {
  const f = await graph(1),
    r = await submit(f);
  await admin.query('UPDATE workflow_environment_permissions SET is_enabled=false WHERE id=$1', [
    f.permission,
  ]);
  const decision = await ok(decide(approver, r.id));
  expect(decision.request.status).toBe('APPROVED');
  expect(decision.request.policy_snapshot).toEqual(r.policy_snapshot);
  expect(
    (
      await developer.c.send('post', '/api/deployment-requests', {
        ...f.body,
        idempotencyKey: randomUUID(),
      })
    ).status,
  ).toBe(409);
});

test.each([
  'target_commit_sha',
  'target_ref',
  'version_id',
  'environment_id',
  'project_id',
  'workflow_id',
  'requested_by_membership_id',
  'request_number',
  'policy_snapshot',
  'submitted_at',
  'title',
  'justification',
  'idempotency_key',
] as const)('SQL no reescribe evidencia enviada: %s', async (field) => {
  const r = await submit(await graph());
  const value =
    field === 'target_commit_sha'
      ? 'b'.repeat(40)
      : field === 'request_number'
        ? 99999
        : field === 'policy_snapshot'
          ? '{}'
          : field === 'submitted_at'
            ? new Date(0)
            : field.endsWith('_id') || field === 'idempotency_key'
              ? randomUUID()
              : 'Different historic value';
  await expect(
    admin.query(`UPDATE deployment_requests SET ${field}=$1 WHERE id=$2`, [value, r.id]),
  ).rejects.toMatchObject({ code: '23514' });
});
test('SQL impide cambiar identidad de política, aprobaciones insuficientes y estados terminales', async () => {
  const f = await graph(),
    r = await submit(f);
  await expect(
    admin.query('UPDATE approval_policies SET environment_id=$1 WHERE id=$2', [
      randomUUID(),
      f.policy.id,
    ]),
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    admin.query(
      "UPDATE deployment_requests SET status='APPROVED',decided_at=clock_timestamp() WHERE id=$1",
      [r.id],
    ),
  ).rejects.toMatchObject({ code: '23514' });
  await ok(cancel(developer, r.id));
  await expect(
    admin.query(
      "UPDATE deployment_requests SET status='PENDING_APPROVAL',decided_at=NULL WHERE id=$1",
      [r.id],
    ),
  ).rejects.toMatchObject({ code: '23514' });
  const c = await admin.connect();
  try {
    await expect(
      insert(c, 'approvals', {
        organization_id: org(owner),
        deployment_request_id: r.id,
        approver_membership_id: member(approver),
        decision: 'APPROVED',
        decided_at: new Date(),
      }),
    ).rejects.toMatchObject({ code: '23514' });
  } finally {
    c.release();
  }
});
test('SQL ordinario respeta RLS y no edita ni elimina decisiones, solicitudes o políticas', async () => {
  const f = await graph(),
    r = await submit(f),
    vote = await ok(decide(approver, r.id));
  const c = await normal.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.organization_id',$1,true)", [org(other)]);
    expect(
      (await c.query('SELECT id FROM deployment_requests WHERE id=$1', [r.id])).rows,
    ).toHaveLength(0);
    expect(
      (await c.query('SELECT id FROM approvals WHERE id=$1', [vote.approval.id])).rows,
    ).toHaveLength(0);
    await c.query('ROLLBACK');
    for (const sql of [
      "UPDATE approvals SET decision='REJECTED' WHERE id=$1",
      'DELETE FROM approvals WHERE id=$1',
      'DELETE FROM deployment_requests WHERE id=$1',
      'DELETE FROM approval_policies WHERE id=$1',
    ]) {
      await c.query('BEGIN');
      await c.query("SELECT set_config('app.organization_id',$1,true)", [org(owner)]);
      await expect(c.query(sql, [vote.approval.id])).rejects.toMatchObject({ code: '42501' });
      await c.query('ROLLBACK');
    }
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
  await expect(
    admin.query('DELETE FROM approvals WHERE id=$1', [vote.approval.id]),
  ).rejects.toMatchObject({ code: '23514' });
});
test.each(['policy', 'request', 'decision', 'cancel'] as const)(
  'rollback después del Outbox revierte negocio y evidencia: %s',
  async (operation) => {
    const f = await graph(operation === 'decision' ? 1 : 2),
      r = await submit(f);
    const counts = async () =>
      (
        await admin.query(
          'SELECT (SELECT count(*) FROM deployment_requests) requests,(SELECT count(*) FROM approvals) decisions,(SELECT count(*) FROM approval_policies) policies,(SELECT count(*) FROM outbox_events) events',
        )
      ).rows[0];
    const before = await counts(),
      previous = await row(r.id);
    let sawEvent = false;
    class FailingTransactions extends BusinessTransactions {
      override run<T>(
        identity: AuthenticatedRequest,
        capability: Capability,
        write: boolean,
        work: (context: BusinessContext) => Promise<T>,
      ) {
        return super.run(identity, capability, write, async (context) => {
          const initial = await context.tx.outbox_events.count();
          await work(context);
          expect(await context.tx.outbox_events.count()).toBeGreaterThan(initial);
          sawEvent = true;
          conflict('Forced A6 business rollback after Outbox insert');
        });
      }
    }
    const failing = createBusinessServices(new FailingTransactions(orm), store);
    const action =
      operation === 'policy'
        ? failing.policies.create(
            owner.context,
            createPolicySchema.parse({
              environmentId: f.environment.id,
              requiredApprovals: 1,
              isActive: false,
            }),
          )
        : operation === 'request'
          ? failing.requests.create(developer.context, { ...f.body, idempotencyKey: randomUUID() })
          : operation === 'decision'
            ? failing.approvals.decide(approver.context, r.id, 'APPROVED')
            : failing.requests.cancel(developer.context, r.id, { reason: 'SUPERSEDED' });
    await expect(action).rejects.toMatchObject({ status: 409 });
    expect(sawEvent).toBe(true);
    expect(await counts()).toEqual(before);
    expect(await row(r.id)).toEqual(previous);
  },
);

test('filtros paginados, rutas pending y datos de autoridad inválidos mantienen contrato estricto', async () => {
  const f = await graph(),
    r = await submit(f);
  const response = await ok(
    developer.c.agent.get(
      `/api/deployment-requests?projectId=${f.project.id}&status=PENDING_APPROVAL&limit=1&page=1&q=A6`,
    ),
  );
  expect(response).toMatchObject({ total: 1, page: 1, limit: 1 });
  expect(response.items[0].id).toBe(r.id);
  for (const query of [
    '?page=0',
    '?limit=101',
    '?status=DISPATCHING',
    '?organization_id=' + org(other),
  ])
    await developer.c.agent.get('/api/deployment-requests' + query).expect(422);
  await developer.c.agent.get('/api/deployment-requests/pending?status=APPROVED').expect(200);
  expect(
    (await decide(approver, r.id, 'approve', { approverMembershipId: member(approver2) })).status,
  ).toBe(422);
  expect(
    (
      await developer.c.send('post', `/api/deployment-requests/${r.id}/cancel`, {
        reason: 'arbitrary secret text',
      })
    ).status,
  ).toBe(422);
});
