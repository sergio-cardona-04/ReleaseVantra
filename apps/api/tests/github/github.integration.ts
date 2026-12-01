import { RemoteFixture, testConfig, sha } from './remote-fixture.js';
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

const name = process.env.A3_TEST_DATABASE;
if (!name || !/^releasevantra_test_[a-f0-9]{32}$/.test(name))
  throw new Error('Usa test:github; fixtures prohibidos en desarrollo.');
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
const remote = new RemoteFixture();
const githubClient = remote.client();
const business = createBusinessServices(transactions, store, githubClient);
const origin = 'http://127.0.0.1:5173';
const app = createApp({
  identity,
  business,
  authConfig: readAuthConfig({ NODE_ENV: 'test', AUTH_ORIGINS: origin }),
  limiter: new RateLimiter(Date.now, 1000),
});
const password = 'A7 isolated integration passphrase!';
const unique = () => randomUUID().replaceAll('-', '');
function client() {
  const agent = request.agent(app);
  return {
    agent,
    async send(method: 'post' | 'patch' | 'put', path: string, body: object) {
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
  firstName: 'A7',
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
      name: 'A7 fixture',
      slug: 'a7-' + unique(),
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

async function start(who: Actor, externalId: string) {
  const result = await ok(
    who.c.send('post', '/api/github/connect/start', { installationId: externalId }),
  );
  return { ...result, state: new URL(result.authorizationUrl).searchParams.get('state')! };
}
const callback = (who: Actor, state: string) =>
  who.c.agent
    .get('/api/github/connect/callback')
    .query({ state, code: 'fixture-authorization-code' });
async function installation(who = owner, type: 'User' | 'Organization' = 'User') {
  const external = remote.addInstallation(type),
    attempt = await start(who, external.id);
  const local = await ok(callback(who, attempt.state));
  return { external, local };
}
async function project(who = owner) {
  return ok(
    who.c.send('post', '/api/projects', { name: 'A7 fixture', slug: 'github-' + unique() }),
    201,
  );
}
async function graph(who = owner) {
  const i = await installation(who),
    external = remote.addRepository(i.external.id),
    p = await project(who);
  const repository = await ok(
    who.c.send('post', `/api/projects/${p.id}/github-repository`, {
      installationId: i.local.id,
      repositoryId: external.id,
    }),
  );
  const environment = await ok(
    who.c.send('post', `/api/projects/${p.id}/environments`, { name: 'Staging', code: 'STAGING' }),
    201,
  );
  const version = await ok(
    who.c.send('post', `/api/projects/${p.id}/versions`, {
      repositoryId: repository.id,
      versionLabel: 'v-' + unique(),
      commitSha: sha,
      sourceRef: 'refs/heads/main',
    }),
    201,
  );
  return { i, external, project: p, repository, environment, version };
}
const sync = (f: Awaited<ReturnType<typeof graph>>) =>
  owner.c.send('post', `/api/github/repositories/${f.repository.id}/workflows/sync`, {});
const events = async (id: string) =>
  (
    await admin.query('SELECT * FROM outbox_events WHERE resource_id=$1 ORDER BY created_at,id', [
      id,
    ])
  ).rows;
const storedVersion = async (id: string) =>
  (await admin.query('SELECT * FROM versions WHERE id=$1', [id])).rows[0];

test('OAuth y endpoints requieren sesión, ADMIN, CSRF y configuración sin filtrar secretos', async () => {
  await request(app).get('/api/github/installations').expect(401);
  for (const who of [developer, approver, operator, auditor])
    expect(
      (await who.c.send('post', '/api/github/connect/start', { installationId: '123' })).status,
    ).toBe(403);
  await owner.c.agent.post('/api/github/connect/start').send({ installationId: '123' }).expect(403);
  const missingApp = createApp({
    identity,
    business: createBusinessServices(transactions, store),
    authConfig: readAuthConfig({ NODE_ENV: 'test', AUTH_ORIGINS: origin }),
  });
  const response = await request(missingApp)
    .post('/api/github/connect/start')
    .set('Cookie', 'rv_session=' + owner.context.token)
    .set('Origin', origin)
    .set('X-CSRF-Token', (await owner.c.agent.get('/api/auth/csrf')).body.csrfToken)
    .send({ installationId: '123' });
  expect(response.status).toBe(503);
  expect(JSON.stringify(response.body)).not.toContain(testConfig.clientSecret);
});
test('OAuth válido vincula autoridad personal, usa PKCE, consume estado y no persiste tokens', async () => {
  const i = await installation();
  expect(i.local.github_installation_id).toBe(i.external.id);
  const rows = await admin.query(
    'SELECT pkce_ciphertext,consumed_at,session_digest FROM github_connection_attempts WHERE installation_external_id=$1',
    [i.external.id],
  );
  expect(rows.rows[0].pkce_ciphertext).toBeNull();
  expect(rows.rows[0].consumed_at).not.toBeNull();
  const serialized = JSON.stringify(await events(i.local.id));
  expect(serialized).not.toMatch(
    /fixture-oauth-token|fixture-installation-token|fixture-authorization-code|pkce|session_digest/,
  );
  expect(serialized).not.toContain(testConfig.clientSecret);
  expect((await events(i.local.id))[0]).toMatchObject({
    status: 'PENDING',
    actor_membership_id: member(owner),
  });
});
test.each(['invalid', 'expired', 'reused', 'different-session', 'different-organization'])(
  'OAuth state %s no vincula ni llama a GitHub',
  async (mode) => {
    const external = remote.addInstallation(),
      attempt = await start(owner, external.id);
    if (mode === 'expired')
      await admin.query(
        "UPDATE github_connection_attempts SET expires_at=created_at-interval '59 minutes',created_at=created_at-interval '1 hour' WHERE state_digest=$1",
        [(await import('../../src/modules/identity/tokens.js')).tokenHash(attempt.state)],
      );
    if (mode === 'reused') await ok(callback(owner, attempt.state));
    let who = owner;
    if (mode === 'different-session') {
      // Same user, new session: the original state is bound to the prior token.
      const email = owner.profile.user.email,
        c = client();
      const login = await c.send('post', '/api/auth/login', { email, password });
      who = actor(c, login);
      await ok(c.send('post', `/api/organizations/${org(owner)}/activate`, {}));
    }
    if (mode === 'different-organization') who = other;
    const calls = remote.calls.length;
    expect((await callback(who, mode === 'invalid' ? 'a'.repeat(43) : attempt.state)).status).toBe(
      403,
    );
    expect(remote.calls).toHaveLength(calls);
  },
);
test('cambio de organización activa de la misma sesión invalida el estado', async () => {
  const a = await register(),
    external = remote.addInstallation(),
    attempt = await start(a, external.id);
  await ok(
    a.c.send('post', '/api/organizations', {
      name: 'Second A7',
      slug: 'second-' + unique(),
      industry: 'Software',
      timezone: 'UTC',
      plan: 'ENTERPRISE',
    }),
    201,
  );
  expect((await callback(a, attempt.state)).status).toBe(403);
});
test.each(['other-app', 'not-owner', 'suspended', 'org-member', 'org-pending'])(
  'autoridad insuficiente %s no reclama instalación',
  async (mode) => {
    const external = remote.addInstallation(mode.startsWith('org-') ? 'Organization' : 'User');
    if (mode === 'other-app') external.app_id = '111';
    if (mode === 'suspended') external.suspended_at = new Date().toISOString();
    if (mode === 'not-owner') remote.oauthUserId = '999';
    if (mode === 'org-member') remote.membershipRole = 'member';
    if (mode === 'org-pending') remote.membershipState = 'pending';
    try {
      const attempt = await start(owner, external.id);
      expect((await callback(owner, attempt.state)).status).toBe(403);
    } finally {
      remote.oauthUserId = '777';
      remote.membershipRole = 'admin';
      remote.membershipState = 'active';
    }
    expect(
      (
        await admin.query('SELECT id FROM github_installations WHERE github_installation_id=$1', [
          external.id,
        ])
      ).rows,
    ).toHaveLength(0);
  },
);
test('propietario de organización GitHub confirmado puede vincular', async () => {
  expect((await installation(owner, 'Organization')).local.github_account_type).toBe(
    'ORGANIZATION',
  );
});
test('claim global y callbacks concurrentes no duplican instalaciones o eventos', async () => {
  const external = remote.addInstallation(),
    a = await start(owner, external.id),
    b = await start(other, external.id);
  const results = await Promise.all([callback(owner, a.state), callback(other, b.state)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const id = results.find((r) => r.status === 200)!.body.id;
  expect(await events(id)).toHaveLength(1);
});
test('nueva autorización de instalación propia ya activa es idempotente', async () => {
  const i = await installation(),
    before = await events(i.local.id),
    state = await start(owner, i.external.id);
  expect((await ok(callback(owner, state.state))).id).toBe(i.local.id);
  expect(await events(i.local.id)).toEqual(before);
});
test('consultas propias son accesibles a cinco roles y ajenas permanecen ocultas', async () => {
  const i = await installation();
  for (const who of [owner, developer, developer2, approver, approver2, operator, auditor])
    await who.c.agent.get('/api/github/installations/' + i.local.id).expect(200);
  await other.c.agent.get('/api/github/installations/' + i.local.id).expect(404);
  expect(
    (await other.c.send('post', `/api/github/installations/${i.local.id}/sync`, {})).status,
  ).toBe(404);
});
test('descubrimiento y enlace verifican pertenencia, metadata y cuota sin duplicar vínculos', async () => {
  const f = await graph(),
    discovered = await ok(
      owner.c.agent.get(`/api/github/installations/${f.i.local.id}/repositories`),
    );
  expect(discovered.items.map((r: { id: string }) => r.id)).toContain(f.external.id);
  const before = await events(f.repository.id);
  await ok(
    owner.c.send('post', `/api/projects/${f.project.id}/github-repository`, {
      installationId: f.i.local.id,
      repositoryId: f.external.id,
    }),
  );
  expect(await events(f.repository.id)).toEqual(before);
  const alien = await installation(),
    external = remote.addRepository(alien.external.id);
  expect(
    (
      await owner.c.send('post', `/api/projects/${f.project.id}/github-repository`, {
        installationId: f.i.local.id,
        repositoryId: external.id,
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await other.c.send('post', `/api/projects/${f.project.id}/github-repository`, {
        installationId: f.i.local.id,
        repositoryId: f.external.id,
      })
    ).status,
  ).toBe(404);
});
test.each(['DEVELOPER', 'APPROVER', 'OPERATOR', 'AUDITOR'] as const)(
  '%s no administra integración ni permisos',
  async (role) => {
    const who = { DEVELOPER: developer, APPROVER: approver, OPERATOR: operator, AUDITOR: auditor }[
        role
      ],
      f = await graph();
    expect(
      (await who.c.send('post', `/api/github/repositories/${f.repository.id}/unlink`, {})).status,
    ).toBe(403);
    expect(
      (await who.c.send('post', `/api/github/repositories/${f.repository.id}/workflows/sync`, {}))
        .status,
    ).toBe(403);
  },
);
test('sync metadata mantiene identidad ante rename/owner/default branch/visibilidad y no duplica evento idéntico', async () => {
  const f = await graph();
  f.external.name = 'renamed';
  f.external.owner.login = 'renamed-owner';
  f.external.full_name = 'renamed-owner/renamed';
  f.external.default_branch = 'release';
  f.external.visibility = 'public';
  const update = await ok(
    owner.c.send('post', `/api/github/repositories/${f.repository.id}/sync`, {}),
  );
  expect(update).toMatchObject({
    id: f.repository.id,
    name: 'renamed',
    owner_login: 'renamed-owner',
    default_branch: 'release',
    visibility: 'PUBLIC',
  });
  const before = await events(f.repository.id);
  await ok(owner.c.send('post', `/api/github/repositories/${f.repository.id}/sync`, {}));
  expect(await events(f.repository.id)).toEqual(before);
});
test('pérdida de acceso confirmada bloquea, recuperación sincroniza y timeout no elimina evidencia', async () => {
  const f = await graph();
  remote.repositories.delete(f.external.id);
  expect(
    (await ok(owner.c.send('post', `/api/github/repositories/${f.repository.id}/sync`, {}))).status,
  ).toBe('INACCESSIBLE');
  remote.repositories.set(f.external.id, f.external);
  expect(
    (await ok(owner.c.send('post', `/api/github/repositories/${f.repository.id}/sync`, {}))).status,
  ).toBe('ACTIVE');
  const before = await events(f.repository.id);
  remote.failures.set('/installation/repositories', { status: 503 });
  try {
    expect(
      (await owner.c.send('post', `/api/github/repositories/${f.repository.id}/sync`, {})).status,
    ).toBe(503);
  } finally {
    remote.failures.clear();
  }
  expect(await events(f.repository.id)).toEqual(before);
});
test('instalación suspendida/retirada se conserva y requiere nueva autorización para vincularse', async () => {
  const f = await graph();
  f.i.external.suspended_at = new Date().toISOString();
  expect(
    (await ok(owner.c.send('post', `/api/github/installations/${f.i.local.id}/sync`, {}))).status,
  ).toBe('SUSPENDED');
  expect((await owner.c.send('post', `/api/versions/${f.version.id}/verify`, {})).status).toBe(409);
  f.i.external.suspended_at = null;
  expect(
    (await ok(owner.c.send('post', `/api/github/installations/${f.i.local.id}/sync`, {}))).status,
  ).toBe('ACTIVE');
  remote.installations.delete(f.i.external.id);
  expect(
    (await ok(owner.c.send('post', `/api/github/installations/${f.i.local.id}/sync`, {}))).status,
  ).toBe('REMOVED');
  expect(
    (await admin.query('SELECT id FROM versions WHERE id=$1', [f.version.id])).rows,
  ).toHaveLength(1);
});
test('cuota Team: dos enlaces por última plaza se serializan y desvincular libera capacidad', async () => {
  const a = await register('TEAM'),
    f = await graph(a),
    second = await project(a);
  await ok(a.c.send('post', `/api/projects/${f.project.id}/status`, { status: 'INACTIVE' }));
  const third = await project(a);
  const r2 = remote.addRepository(f.i.external.id),
    r3 = remote.addRepository(f.i.external.id);
  const results = await Promise.all(
    [r2, r3].map((r, index) =>
      a.c.send('post', `/api/projects/${index === 0 ? second.id : third.id}/github-repository`, {
        installationId: f.i.local.id,
        repositoryId: r.id,
      }),
    ),
  );
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await ok(a.c.agent.get('/api/quotas'))).repositories.used).toBe(2);
  await ok(a.c.send('post', `/api/github/repositories/${f.repository.id}/unlink`, {}));
  expect((await ok(a.c.agent.get('/api/quotas'))).repositories.used).toBe(1);
  await ok(a.c.send('post', `/api/projects/${second.id}/archive`, {}));
  await ok(a.c.send('post', `/api/projects/${f.project.id}/status`, { status: 'ACTIVE' }));
  await ok(
    a.c.send('post', `/api/projects/${f.project.id}/github-repository`, {
      installationId: f.i.local.id,
      repositoryId: f.external.id,
    }),
  );
  expect((await ok(a.c.agent.get('/api/quotas'))).repositories.used).toBe(2);
});
test('repositorio histórico no se traslada ni se reemplaza al desvincular', async () => {
  const f = await graph(),
    p2 = await project(),
    r2 = remote.addRepository(f.i.external.id);
  expect(
    (
      await owner.c.send('post', `/api/projects/${p2.id}/github-repository`, {
        installationId: f.i.local.id,
        repositoryId: f.external.id,
      })
    ).status,
  ).toBe(409);
  await ok(owner.c.send('post', `/api/github/repositories/${f.repository.id}/unlink`, {}));
  expect(
    (
      await owner.c.send('post', `/api/projects/${f.project.id}/github-repository`, {
        installationId: f.i.local.id,
        repositoryId: r2.id,
      })
    ).status,
  ).toBe(409);
  await expect(
    admin.query('UPDATE github_repositories SET github_repository_id=$1 WHERE id=$2', [
      '54321',
      f.repository.id,
    ]),
  ).rejects.toMatchObject({ code: '23514' });
});
test('workflows necesitan YAML real, autorización ADMIN y permiso propio antes de A6', async () => {
  const f = await graph();
  await ok(sync(f));
  const w = (await ok(owner.c.agent.get(`/api/github/repositories/${f.repository.id}/workflows`)))
    .items[0];
  expect(w).toMatchObject({ supports_dispatch: true, is_authorized: false });
  expect(
    (
      await owner.c.send('put', `/api/github/workflows/${w.id}/environments/${f.environment.id}`, {
        isEnabled: true,
      })
    ).status,
  ).toBe(409);
  await ok(owner.c.send('post', `/api/github/workflows/${w.id}/authorize`, {}));
  await ok(
    owner.c.send('put', `/api/github/workflows/${w.id}/environments/${f.environment.id}`, {
      isEnabled: true,
    }),
  );
  const before = await events(w.id);
  await ok(sync(f));
  expect(await events(w.id)).toEqual(before);
  expect(
    (await ok(developer.c.send('post', `/api/versions/${f.version.id}/verify`, {})))
      .verification_status,
  ).toBe('VERIFIED');
  await ok(
    owner.c.send('post', '/api/approval-policies', {
      environmentId: f.environment.id,
      requiredApprovals: 1,
    }),
    201,
  );
  const sent = await ok(
    developer.c.send('post', '/api/deployment-requests', {
      projectId: f.project.id,
      environmentId: f.environment.id,
      versionId: f.version.id,
      workflowId: w.id,
      idempotencyKey: randomUUID(),
      title: 'A7 fixture request',
      justification: 'Proof of persisted A7 resources used by A6',
    }),
    201,
  );
  expect(sent.status).toBe('PENDING_APPROVAL');
  await ok(
    owner.c.send('put', `/api/github/workflows/${w.id}/environments/${f.environment.id}`, {
      isEnabled: false,
    }),
  );
  expect(
    (await admin.query('SELECT policy_snapshot FROM deployment_requests WHERE id=$1', [sent.id]))
      .rows[0].policy_snapshot,
  ).toEqual(sent.policy_snapshot);
  // A ref advances after approval evidence: verification may change, identity/snapshot must not.
  f.external.refSha = 'b'.repeat(40);
  expect(
    (await ok(developer.c.send('post', `/api/versions/${f.version.id}/verify`, {})))
      .verification_status,
  ).toBe('INVALID');
  expect(
    (await admin.query('SELECT policy_snapshot FROM deployment_requests WHERE id=$1', [sent.id]))
      .rows[0].policy_snapshot,
  ).toEqual(sent.policy_snapshot);
  expect((await storedVersion(f.version.id)).commit_sha).toBe(sha);
});
test.each(['disabled', 'no-dispatch', 'invalid-yaml', 'missing-file', 'deleted'])(
  'workflow %s no habilita nuevas solicitudes',
  async (mode) => {
    const f = await graph();
    await ok(sync(f));
    const w = (await ok(owner.c.agent.get(`/api/github/repositories/${f.repository.id}/workflows`)))
      .items[0];
    await ok(owner.c.send('post', `/api/github/workflows/${w.id}/authorize`, {}));
    if (mode === 'disabled') f.external.workflows[0]!.state = 'disabled_manually';
    if (mode === 'no-dispatch') f.external.yaml = 'on: push';
    if (mode === 'invalid-yaml') f.external.yaml = 'on: [';
    if (mode === 'missing-file') f.external.fileMissing = true;
    if (mode === 'deleted') f.external.workflows = [];
    await ok(sync(f));
    expect((await owner.c.send('post', `/api/github/workflows/${w.id}/authorize`, {})).status).toBe(
      409,
    );
  },
);
test('permiso de ambiente ajeno al proyecto o tenant no cruza las FK ni la autorización', async () => {
  const f = await graph(),
    otherGraph = await graph();
  await ok(sync(f));
  const w = (await ok(owner.c.agent.get(`/api/github/repositories/${f.repository.id}/workflows`)))
    .items[0];
  await ok(owner.c.send('post', `/api/github/workflows/${w.id}/authorize`, {}));
  expect(
    (
      await owner.c.send(
        'put',
        `/api/github/workflows/${w.id}/environments/${otherGraph.environment.id}`,
        { isEnabled: true },
      )
    ).status,
  ).toBe(404);
  expect((await other.c.send('post', `/api/github/workflows/${w.id}/authorize`, {})).status).toBe(
    404,
  );
});
test.each([500, 429, 403])(
  'fallo remoto %s conserva verificación anterior y Outbox',
  async (status) => {
    const f = await graph();
    await ok(developer.c.send('post', `/api/versions/${f.version.id}/verify`, {}));
    const before = await storedVersion(f.version.id),
      oldEvents = await events(f.version.id);
    remote.failures.set(`/repos/${f.external.owner.login}/${f.external.name}/commits`, {
      status,
      ...(status === 429 ? { headers: { 'retry-after': '37' } } : {}),
    });
    try {
      const response = await developer.c.send('post', `/api/versions/${f.version.id}/verify`, {});
      expect(response.status).toBe(status === 500 ? 503 : status);
      if (status === 429) expect(response.headers['retry-after']).toBe('37');
    } finally {
      remote.failures.clear();
    }
    expect(await storedVersion(f.version.id)).toEqual(before);
    expect(await events(f.version.id)).toEqual(oldEvents);
  },
);
test('verificación concurrente emite un resultado, conserva evidencia y repetición idéntica no duplica', async () => {
  const f = await graph();
  const results = await Promise.all([
    developer.c.send('post', `/api/versions/${f.version.id}/verify`, {}),
    developer.c.send('post', `/api/versions/${f.version.id}/verify`, {}),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const before = await events(f.version.id);
  await ok(developer.c.send('post', `/api/versions/${f.version.id}/verify`, {}));
  expect(await events(f.version.id)).toEqual(before);
  await expect(
    admin.query('UPDATE versions SET source_ref=$1 WHERE id=$2', ['rewritten', f.version.id]),
  ).rejects.toMatchObject({ code: '23514' });
  for (const who of [auditor, operator, approver])
    expect((await who.c.send('post', `/api/versions/${f.version.id}/verify`, {})).status).toBe(403);
});
test('revocación durante OAuth no espera a GitHub y evita confirmar vinculación', async () => {
  const a = await register(),
    temporaryAdmin = await invite(a, 'ADMIN'),
    ext = remote.addInstallation(),
    attempt = await start(temporaryAdmin, ext.id);
  let release!: () => void, reached!: () => void;
  const gate = new Promise<void>((resolve) => {
      release = resolve;
    }),
    seen = new Promise<void>((resolve) => {
      reached = resolve;
    });
  remote.before = async (path) => {
    if (path === '/login/oauth/access_token') {
      reached();
      await gate;
    }
  };
  const inFlight = callback(temporaryAdmin, attempt.state).then((r) => r);
  await seen;
  try {
    await ok(a.c.send('post', `/api/members/${member(temporaryAdmin)}/revoke`, {}));
  } finally {
    release();
    remote.before = undefined;
  }
  expect((await inFlight).status).toBe(403);
  expect(
    (
      await admin.query('SELECT id FROM github_installations WHERE github_installation_id=$1', [
        ext.id,
      ])
    ).rows,
  ).toHaveLength(0);
});
test('unlink durante sincronización invalida el resultado remoto sin reactivar el repositorio', async () => {
  const f = await graph();
  let release!: () => void, reached!: () => void;
  const gate = new Promise<void>((resolve) => {
      release = resolve;
    }),
    seen = new Promise<void>((resolve) => {
      reached = resolve;
    });
  remote.before = async (path) => {
    if (path === '/repositories/' + f.external.id) {
      reached();
      await gate;
    }
  };
  const inFlight = owner.c.send('post', `/api/github/repositories/${f.repository.id}/sync`, {});
  await seen;
  try {
    await ok(owner.c.send('post', `/api/github/repositories/${f.repository.id}/unlink`, {}));
  } finally {
    release();
    remote.before = undefined;
  }
  expect((await inFlight).status).toBe(409);
  expect(
    (await admin.query('SELECT status FROM github_repositories WHERE id=$1', [f.repository.id]))
      .rows[0].status,
  ).toBe('UNLINKED');
});
test('RLS y privilegios impiden leer/alterar intentos OAuth de otra organización', async () => {
  const ext = remote.addInstallation();
  await start(owner, ext.id);
  const c = await normal.connect();
  try {
    await c.query('BEGIN');
    await c.query("SELECT set_config('app.organization_id',$1,true)", [org(other)]);
    expect(
      (
        await c.query('SELECT id FROM github_connection_attempts WHERE organization_id=$1', [
          org(owner),
        ])
      ).rows,
    ).toHaveLength(0);
    await expect(c.query('DELETE FROM github_connection_attempts')).rejects.toMatchObject({
      code: '42501',
    });
  } finally {
    await c.query('ROLLBACK');
    c.release();
  }
});
test('rollback de verificación tras Outbox conserva versión y evento previos', async () => {
  const f = await graph(),
    before = await storedVersion(f.version.id),
    oldEvents = await events(f.version.id);
  let saw = false;
  class FailingTransactions extends BusinessTransactions {
    override run<T>(
      identity: AuthenticatedRequest,
      capability: Capability,
      write: boolean,
      work: (context: BusinessContext) => Promise<T>,
    ) {
      return super.run(identity, capability, write, async (context) => {
        const result = await work(context);
        if (
          (await context.tx.versions.findFirst({ where: { id: f.version.id } }))
            ?.verification_status === 'VERIFIED'
        ) {
          saw = true;
          conflict('Forced rollback after verification event');
        }
        return result;
      });
    }
  }
  const failing = createBusinessServices(new FailingTransactions(orm), store, githubClient);
  await expect(failing.github.verifyVersion(developer.context, f.version.id)).rejects.toMatchObject(
    { status: 409 },
  );
  expect(saw).toBe(true);
  expect(await storedVersion(f.version.id)).toEqual(before);
  expect(await events(f.version.id)).toEqual(oldEvents);
});
test('ID externos BIGINT y entradas maliciosas no permiten URLs o autoridad del cliente', async () => {
  expect(
    (
      await owner.c.send('post', '/api/github/connect/start', {
        installationId: 'https://hostile.example',
      })
    ).status,
  ).toBe(422);
  expect(
    (
      await owner.c.send('post', '/api/github/connect/start', {
        installationId: '123',
        organization_id: org(other),
      })
    ).status,
  ).toBe(422);
  const c = await admin.connect();
  try {
    const id = await insert(c, 'github_installations', {
      organization_id: org(owner),
      github_installation_id: '9007199254740993',
      github_account_id: '9007199254740995',
      github_account_login: 'precision-fixture',
      github_account_type: 'USER',
      status: 'ACTIVE',
      installed_at: new Date(),
    });
    expect(
      (await ok(owner.c.agent.get('/api/github/installations/' + id))).github_installation_id,
    ).toBe('9007199254740993');
  } finally {
    c.release();
  }
});

test.each(['BUSINESS', 'ENTERPRISE'])(
  'cuotas de repositorios provienen de plans: %s',
  async (plan) => {
    const a = await register(plan),
      i = await installation(a);
    const link = async () => {
      const p = await project(a),
        r = remote.addRepository(i.external.id);
      const response = await a.c.send('post', `/api/projects/${p.id}/github-repository`, {
        installationId: i.local.id,
        repositoryId: r.id,
      });
      await ok(a.c.send('post', `/api/projects/${p.id}/archive`, {}));
      return response;
    };
    for (let n = 0; n < 8; n++) expect((await link()).status).toBe(200);
    const p = await project(a),
      r = remote.addRepository(i.external.id);
    const before = await events(p.id);
    const ninth = await a.c.send('post', `/api/projects/${p.id}/github-repository`, {
      installationId: i.local.id,
      repositoryId: r.id,
    });
    expect(ninth.status).toBe(plan === 'BUSINESS' ? 409 : 200);
    expect((await ok(a.c.agent.get('/api/quotas'))).repositories.used).toBe(
      plan === 'BUSINESS' ? 8 : 9,
    );
    if (plan === 'BUSINESS') expect(await events(p.id)).toEqual(before);
  },
);

test('callback concurrente del mismo estado consume una sola vez', async () => {
  const external = remote.addInstallation(),
    attempt = await start(owner, external.id);
  const calls = remote.calls.filter((c) => c.path === '/login/oauth/access_token').length;
  const responses = await Promise.all([
    callback(owner, attempt.state),
    callback(owner, attempt.state),
  ]);
  expect(responses.map((r) => r.status).sort()).toEqual([200, 403]);
  expect(remote.calls.filter((c) => c.path === '/login/oauth/access_token')).toHaveLength(
    calls + 1,
  );
  expect(await events(responses.find((r) => r.status === 200)!.body.id)).toHaveLength(1);
});

test('permiso GitHub revocado bloquea instalación incluso con token cacheado', async () => {
  const f = await graph();
  f.i.external.permissions.actions = 'none';
  const before = await storedVersion(f.version.id);
  expect((await developer.c.send('post', `/api/versions/${f.version.id}/verify`, {})).status).toBe(
    403,
  );
  expect((await ok(owner.c.agent.get('/api/github/installations/' + f.i.local.id))).status).toBe(
    'SUSPENDED',
  );
  expect(await storedVersion(f.version.id)).toEqual(before);
});

test.each(['missing-commit', 'missing-ref', 'mismatch'])(
  'evidencia negativa concluyente actualiza INVALID con un evento: %s',
  async (mode) => {
    const f = await graph();
    if (mode === 'missing-commit') f.external.commits.clear();
    if (mode === 'missing-ref') f.external.refsExist = false;
    if (mode === 'mismatch') f.external.refSha = 'b'.repeat(40);
    const before = (await events(f.version.id)).length;
    const result = await ok(developer.c.send('post', `/api/versions/${f.version.id}/verify`, {}));
    expect(result.verification_status).toBe('INVALID');
    expect(result.verification_evidence.reason).toBe(
      {
        'missing-commit': 'COMMIT_NOT_FOUND',
        'missing-ref': 'REF_NOT_FOUND',
        mismatch: 'REF_COMMIT_MISMATCH',
      }[mode],
    );
    expect(await events(f.version.id)).toHaveLength(before + 1);
    expect((await events(f.version.id)).at(-1)).toMatchObject({
      status: 'PENDING',
      event_type: 'version.invalidate',
    });
    expect(result.commit_sha).toBe(sha);
  },
);

test('RBAC y RLS de verificación se aplican antes de llamadas remotas', async () => {
  const f = await graph(),
    calls = remote.calls.length;
  for (const who of [approver, operator, auditor])
    expect((await who.c.send('post', `/api/versions/${f.version.id}/verify`, {})).status).toBe(403);
  expect((await other.c.send('post', `/api/versions/${f.version.id}/verify`, {})).status).toBe(404);
  await other.c.agent.get(`/api/versions/${f.version.id}/verification`).expect(404);
  for (const who of [owner, developer, approver, operator, auditor])
    await who.c.agent.get(`/api/versions/${f.version.id}/verification`).expect(200);
  expect(remote.calls).toHaveLength(calls);
});

test('rename durante verificación evita INVALID por consultar el nombre anterior', async () => {
  const f = await graph(),
    before = await storedVersion(f.version.id),
    beforeEvents = await events(f.version.id);
  remote.before = async (path) => {
    if (path.includes(`/repos/${f.external.full_name}/commits/`)) {
      f.external.name = 'renamed-' + f.external.id;
      f.external.full_name = f.external.owner.login + '/' + f.external.name;
    }
  };
  try {
    expect(
      (await developer.c.send('post', `/api/versions/${f.version.id}/verify`, {})).status,
    ).toBe(409);
  } finally {
    remote.before = undefined;
  }
  expect(await storedVersion(f.version.id)).toEqual(before);
  expect(await events(f.version.id)).toEqual(beforeEvents);
});
