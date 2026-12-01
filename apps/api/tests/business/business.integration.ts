import { afterAll, beforeAll, expect, test } from 'vitest';
import request from 'supertest';
import { Pool } from 'pg';
import { randomBytes, randomUUID } from 'node:crypto';
import type { AuthProfile, MembershipRole } from '@releasevantra/shared';
import { createApp } from '../../src/app.js';
import { readAuthConfig } from '../../src/config/auth.js';
import { createDatabaseClient } from '../../src/infrastructure/database/client.js';
import { IdentityService } from '../../src/modules/identity/identity-service.js';
import { IdentityStore } from '../../src/modules/identity/identity-store.js';
import { RateLimiter } from '../../src/modules/identity/http-security.js';
import {
  createBusinessServices,
  type BusinessServices,
} from '../../src/modules/business/services.js';
import {
  BusinessTransactions,
  conflict,
  type BusinessContext,
} from '../../src/modules/business/context.js';
import { tokenHash } from '../../src/modules/identity/tokens.js';
import type { AuthenticatedRequest, Capability } from '../../src/modules/identity/rbac.js';
import { utcMonth, requireCapacity } from '../../src/modules/quotas/quotas.service.js';
import { seedDatabase } from '../../prisma/seed-data.js';
import { fixture, executionData, insert } from '../persistence/fixtures.js';

const name = process.env.A3_TEST_DATABASE;
if (!name || !/^releasevantra_test_[a-f0-9]{32}$/.test(name))
  throw new Error('Usa test:business; fixtures prohibidos en desarrollo.');
const checked = (key: string) => {
  const url = process.env[key];
  if (!url || new URL(url).hostname !== '127.0.0.1' || new URL(url).pathname !== '/' + name)
    throw new Error('Base temporal no autorizada.');
  return url;
};
const admin = new Pool({ connectionString: checked('A3_TEST_ADMIN_URL'), max: 4 });
const normal = new Pool({ connectionString: checked('A3_TEST_APP_URL') });
const auth = new Pool({ connectionString: checked('A4_TEST_AUTH_URL') });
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
const password = 'A5 isolated passphrase 2026!';
const demoPassword = randomBytes(32).toString('hex');
const unique = () => randomUUID().replaceAll('-', '');
function client() {
  const agent = request.agent(app);
  return {
    agent,
    send: async (method: 'post' | 'patch', path: string, body: object) => {
      const csrf = await agent.get('/api/auth/csrf').expect(200);
      return agent[method](path)
        .set('Origin', origin)
        .set('X-CSRF-Token', String(csrf.body.csrfToken))
        .send(body);
    },
  };
}
type Client = ReturnType<typeof client>;
type Actor = { c: Client; profile: AuthProfile; context: AuthenticatedRequest; slug: string };
const person = () => ({
  firstName: 'A5',
  lastName: 'Integration',
  email: 'a5-' + unique() + '@tests.example',
  password,
  confirmation: password,
});
async function register(plan = 'BUSINESS'): Promise<Actor> {
  const c = client(),
    slug = 'a5-' + unique();
  const response = await c.send('post', '/api/auth/register', {
    person: person(),
    organization: { name: 'A5 isolated', slug, industry: 'Software', timezone: 'UTC', plan },
  });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  const profile = response.body as AuthProfile;
  const cookie = (response.headers['set-cookie'] as unknown as string[]).find((value) =>
    value.startsWith('rv_session='),
  )!;
  const token = cookie.split(';')[0]!.slice(11);
  return { c, profile, context: { token, profile }, slug };
}
async function invite(owner: Actor, role: MembershipRole): Promise<Actor> {
  const c = client(),
    p = person();
  const issued = await owner.c.send(
    'post',
    `/api/organizations/${owner.profile.activeOrganization!.id}/invitations`,
    { email: p.email, role },
  );
  expect(issued.status, JSON.stringify(issued.body)).toBe(201);
  const token = new URL(issued.body.invitationUrl).pathname.split('/').at(-1)!;
  const response = await c.send('post', '/api/invitations/accept', { token, person: p });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  const profile = response.body as AuthProfile;
  const cookie = (response.headers['set-cookie'] as unknown as string[]).find((value) =>
    value.startsWith('rv_session='),
  )!;
  return {
    c,
    profile,
    context: { token: cookie.split(';')[0]!.slice(11), profile },
    slug: owner.slug,
  };
}
const ok = async (promise: Promise<request.Response>, status = 200) => {
  const response = await promise;
  expect(response.status, JSON.stringify(response.body)).toBe(status);
  return response.body;
};
const memberId = (actor: Actor) => actor.profile.activeOrganization!.membershipId;
const orgId = (actor: Actor) => actor.profile.activeOrganization!.id;
async function project(owner: Actor, slug = 'project-' + unique()) {
  return ok(owner.c.send('post', '/api/projects', { name: 'Test project', slug }), 201);
}
let owner: Actor, developer: Actor, operator: Actor, auditor: Actor, approver: Actor, other: Actor;
let graph: Awaited<ReturnType<typeof fixture>>;
beforeAll(async () => {
  await seedDatabase(seed, demoPassword);
  await seedDatabase(seed, demoPassword);
  owner = await register('ENTERPRISE');
  developer = await invite(owner, 'DEVELOPER');
  operator = await invite(owner, 'OPERATOR');
  auditor = await invite(owner, 'AUDITOR');
  approver = await invite(owner, 'APPROVER');
  other = await register();
  const p = await project(owner);
  await ok(
    owner.c.send('post', `/api/projects/${p.id}/environments`, {
      name: 'Development',
      code: 'DEVELOPMENT',
    }),
    201,
  );
  const connection = await admin.connect();
  try {
    graph = await fixture(connection, owner.slug);
  } finally {
    connection.release();
  }
});
afterAll(async () => {
  await identity.close();
  await seed.$disconnect();
  await normal.end();
  await auth.end();
  await admin.end();
});

test('ADMIN lista y consulta únicamente miembros propios sin hashes ni tokens', async () => {
  const list = await owner.c.agent.get('/api/members').expect(200);
  expect(list.body.total).toBe(5);
  expect(list.body.items.map((m: { id: string }) => m.id)).toContain(memberId(auditor));
  expect(JSON.stringify(list.body)).not.toMatch(/password|token_hash/);
  for (const item of list.body.items)
    expect(Object.keys(item).sort()).toEqual([
      'email',
      'first_name',
      'id',
      'joined_at',
      'last_name',
      'revoked_at',
      'role',
      'status',
      'user_id',
      'user_status',
    ]);
  await owner.c.agent.get('/api/members/' + memberId(developer)).expect(200);
  await other.c.agent.get('/api/members/' + memberId(developer)).expect(404);
});
test.each([
  '/members',
  '/subscription',
  '/quotas',
  '/projects',
  '/incidents',
  '/versions/' + randomUUID(),
])('sin sesión %s devuelve 401', async (path) => {
  await request(app)
    .get('/api' + path)
    .expect(401);
});
test.each(['DEVELOPER', 'APPROVER', 'OPERATOR'] as const)(
  '%s no puede administrar ni consultar datos personales de miembros',
  async (role) => {
    const actor = { DEVELOPER: developer, APPROVER: approver, OPERATOR: operator }[role];
    await actor.c.agent.get('/api/members').expect(403);
    expect(
      (
        await actor.c.send('patch', '/api/members/' + memberId(auditor) + '/role', {
          role: 'ADMIN',
        })
      ).status,
    ).toBe(403);
  },
);
test('AUDITOR lee miembros pero no cambia roles, planes, proyectos, versiones ni incidentes', async () => {
  await auditor.c.agent.get('/api/members').expect(200);
  for (const [path, body] of [
    ['/members/' + memberId(developer) + '/role', { role: 'ADMIN' }],
    ['/subscription/change-plan', { plan: 'TEAM' }],
    ['/projects', { name: 'Denied', slug: 'denied' }],
    [
      '/incidents',
      {
        projectId: graph.project,
        title: 'Denied',
        description: 'Denied incident',
        severity: 'LOW',
      },
    ],
    [
      '/projects/' + graph.project + '/versions',
      {
        repositoryId: graph.repository,
        versionLabel: 'denied',
        commitSha: 'a'.repeat(40),
        sourceRef: 'main',
      },
    ],
  ] as const) {
    expect(
      (await auditor.c.send(path.includes('/role') ? 'patch' : 'post', '/api' + path, body)).status,
    ).toBe(403);
  }
});
test('cambio de rol se aplica en la siguiente solicitud y emite Outbox atómico', async () => {
  const o = await register();
  const d = await invite(o, 'DEVELOPER');
  await ok(o.c.send('patch', `/api/members/${memberId(d)}/role`, { role: 'AUDITOR' }));
  const me = await d.c.agent.get('/api/auth/me').expect(200);
  expect(me.body.activeOrganization.role).toBe('AUDITOR');
  expect((await d.c.send('post', '/api/projects/' + graph.project + '/versions', {})).status).toBe(
    403,
  );
  expect(
    (
      await admin.query(
        'SELECT count(*) FROM outbox_events WHERE resource_id=$1 AND event_type=$2',
        [memberId(d), 'membership.role'],
      )
    ).rows[0].count,
  ).toBe('1');
});
test.each(['revoke', 'role'])('último ADMIN protegido en %s', async (action) => {
  const o = await register();
  const response = await o.c.send(
    action === 'role' ? 'patch' : 'post',
    `/api/members/${memberId(o)}/${action}`,
    action === 'role' ? { role: 'AUDITOR' } : {},
  );
  expect(response.status).toBe(409);
  expect((await o.c.agent.get('/api/auth/me')).body.activeOrganization.role).toBe('ADMIN');
});
test('dos ADMIN intentan revocarse concurrentemente: permanece exactamente uno', async () => {
  const a = await register(),
    b = await invite(a, 'ADMIN');
  const results = await Promise.all([
    a.c.send('post', `/api/members/${memberId(b)}/revoke`, {}),
    b.c.send('post', `/api/members/${memberId(a)}/revoke`, {}),
  ]);
  expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  expect(results.every((r) => [200, 403, 409].includes(r.status))).toBe(true);
  expect(
    (
      await admin.query(
        "SELECT count(*) FROM memberships WHERE organization_id=$1 AND role='ADMIN' AND status='ACTIVE'",
        [orgId(a)],
      )
    ).rows[0].count,
  ).toBe('1');
});
test('revocar bloquea inmediatamente esa organización y preserva otras membresías', async () => {
  const a = await register(),
    d = await invite(a, 'DEVELOPER');
  const second = await ok(
    d.c.send('post', '/api/organizations', {
      name: 'Second',
      slug: 'second-' + unique(),
      industry: 'Software',
      timezone: 'UTC',
      plan: 'TEAM',
    }),
    201,
  );
  const secondId = second.activeOrganization.id;
  await ok(d.c.send('post', `/api/organizations/${orgId(a)}/activate`, {}));
  await ok(a.c.send('post', `/api/members/${memberId(d)}/revoke`, {}));
  await d.c.agent.get('/api/quotas').expect(403);
  await ok(d.c.send('post', `/api/organizations/${secondId}/activate`, {}));
  await d.c.agent.get('/api/quotas').expect(200);
  const row = (
    await admin.query('SELECT status,revoked_at FROM memberships WHERE id=$1', [memberId(d)])
  ).rows[0];
  expect(row.status).toBe('REVOKED');
  expect(row.revoked_at).not.toBeNull();
  await ok(a.c.send('post', `/api/members/${memberId(d)}/reactivate`, {}));
  expect(
    (await admin.query('SELECT revoked_at FROM memberships WHERE id=$1', [memberId(d)])).rows[0]
      .revoked_at,
  ).toEqual(row.revoked_at);
});
test('reactivar cuenta plazas pendientes y no permite reactivar mediante invitación', async () => {
  const a = await register('TEAM'),
    d = await invite(a, 'DEVELOPER');
  await ok(a.c.send('post', `/api/members/${memberId(d)}/revoke`, {}));
  for (let i = 0; i < 4; i++)
    await ok(
      a.c.send('post', `/api/organizations/${orgId(a)}/invitations`, {
        email: person().email,
        role: 'AUDITOR',
      }),
      201,
    );
  expect((await a.c.send('post', `/api/members/${memberId(d)}/reactivate`, {})).status).toBe(409);
  expect(
    (
      await a.c.send('post', `/api/organizations/${orgId(a)}/invitations`, {
        email: d.profile.user.email,
        role: 'AUDITOR',
      })
    ).status,
  ).toBe(409);
  const invites = await a.c.agent.get('/api/invitations').expect(200);
  expect(invites.body.total).toBe(4);
  expect(JSON.stringify(invites.body)).not.toContain('token');
  for (const item of invites.body.items)
    expect(Object.keys(item).sort()).toEqual([
      'created_at',
      'email',
      'expires_at',
      'id',
      'role',
      'status',
    ]);
  await auditor.c.agent.get('/api/invitations').expect(403);
});
test('membresías no permiten trasladar empresa ni cambiar usuario por SQL', async () => {
  await expect(
    admin.query('UPDATE memberships SET user_id=$1 WHERE id=$2', [
      other.profile.user.id,
      memberId(developer),
    ]),
  ).rejects.toMatchObject({ code: '23514' });
  await expect(
    admin.query('UPDATE memberships SET organization_id=$1 WHERE id=$2', [
      orgId(other),
      memberId(developer),
    ]),
  ).rejects.toMatchObject({ code: '23514' });
  expect(
    (
      await owner.c.send('patch', `/api/members/${memberId(developer)}/role`, {
        role: 'DEVELOPER',
        organization_id: orgId(other),
      })
    ).status,
  ).toBe(422);
});

test.each([
  ['TEAM', 5, 2, 2, 30],
  ['BUSINESS', 15, 8, 8, 150],
  ['ENTERPRISE', null, null, null, null],
] as const)(
  'cuotas %s provienen del catálogo SQL',
  async (plan, users, projects, repositories, executions) => {
    const a = await register(plan);
    const result = await a.c.agent.get('/api/quotas').expect(200);
    expect([
      result.body.users.limit,
      result.body.projects.limit,
      result.body.repositories.limit,
      result.body.executions.limit,
    ]).toEqual([users, projects, repositories, executions]);
    expect(result.body.users.used).toBe(1);
    expect(result.body.executions.consumed).toBe(0);
  },
);
test('cambios Team → Business → Enterprise → Team y su historial son simulados', async () => {
  const a = await register('TEAM');
  for (const plan of ['BUSINESS', 'ENTERPRISE', 'TEAM'])
    expect(
      (
        await ok(
          a.c.send('post', '/api/subscription/change-plan', {
            plan,
            reason: 'Testing plan change',
          }),
        )
      ).simulated,
    ).toBe(true);
  const list = await a.c.agent.get('/api/subscription/history').expect(200);
  expect(list.body.total).toBe(3);
  expect(list.body.items.map((x: { change_type: string }) => x.change_type)).toEqual([
    'DOWNGRADE',
    'UPGRADE',
    'UPGRADE',
  ]);
  expect(JSON.stringify(list.body)).not.toMatch(/invoice|payment|bank/);
  await expect(
    admin.query('DELETE FROM subscription_changes WHERE organization_id=$1', [orgId(a)]),
  ).rejects.toMatchObject({ code: '23514' });
});
test('downgrade excedido conserva plan, proyectos e historial sin escribir eventos', async () => {
  const a = await register('ENTERPRISE');
  await project(a);
  await project(a);
  await project(a);
  const before = (await a.c.agent.get('/api/subscription/history')).body.total;
  expect((await a.c.send('post', '/api/subscription/change-plan', { plan: 'TEAM' })).status).toBe(
    409,
  );
  expect((await a.c.agent.get('/api/subscription')).body.subscription.plans.code).toBe(
    'ENTERPRISE',
  );
  expect((await a.c.agent.get('/api/projects')).body.total).toBe(3);
  expect((await a.c.agent.get('/api/subscription/history')).body.total).toBe(before);
});
test('suspensión permite lectura y recuperación ADMIN y bloquea escrituras e invitaciones', async () => {
  const a = await register();
  const p = await project(a);
  await ok(a.c.send('post', '/api/subscription/suspend', { reason: 'Administrative pause' }));
  expect((await a.c.agent.get('/api/quotas')).body.projects.state).toBe('SUSPENDED');
  await a.c.agent.get('/api/projects').expect(200);
  expect((await a.c.send('post', '/api/projects', { name: 'Denied', slug: 'denied' })).status).toBe(
    409,
  );
  expect((await a.c.send('patch', `/api/projects/${p.id}`, { name: 'Denied' })).status).toBe(409);
  expect(
    (
      await a.c.send('post', `/api/organizations/${orgId(a)}/invitations`, {
        email: person().email,
        role: 'AUDITOR',
      })
    ).status,
  ).toBe(409);
  expect((await a.c.send('post', '/api/subscription/change-plan', { plan: 'TEAM' })).status).toBe(
    409,
  );
  await ok(a.c.send('post', '/api/subscription/reactivate', {}));
  await project(a);
  expect(
    (await a.c.agent.get('/api/subscription/history')).body.items.map(
      (x: { change_type: string }) => x.change_type,
    ),
  ).toEqual(['REACTIVATE', 'SUSPEND']);
});
test('dos cambios concurrentes se serializan sin perder historial', async () => {
  const a = await register('TEAM');
  const results = await Promise.all(
    ['BUSINESS', 'ENTERPRISE'].map((plan) =>
      a.c.send('post', '/api/subscription/change-plan', { plan }),
    ),
  );
  expect(results.map((r) => r.status)).toEqual([200, 200]);
  const history = (await a.c.agent.get('/api/subscription/history')).body.items;
  expect(history).toHaveLength(2);
  expect(history[0].previous_plan_id).toBe(history[1].new_plan_id);
});
test('downgrade concurrente con alta de proyecto mantiene las cuotas', async () => {
  const a = await register('BUSINESS');
  await project(a);
  await project(a);
  const results = await Promise.all([
    a.c.send('post', '/api/subscription/change-plan', { plan: 'TEAM' }),
    a.c.send('post', '/api/projects', { name: 'Third', slug: 'third' }),
  ]);
  expect(results.filter((r) => r.status === 409)).toHaveLength(1);
  const quotas = (await a.c.agent.get('/api/quotas')).body;
  expect(quotas.projects.used).toBeLessThanOrEqual(quotas.projects.limit);
});

test('proyectos CRUD, ambientes básicos y archivado conservan relaciones', async () => {
  const a = await register();
  const p = await project(a);
  await a.c.agent.get('/api/projects/' + p.id).expect(200);
  await ok(
    a.c.send('patch', '/api/projects/' + p.id, {
      name: 'Updated',
      technology: 'Node.js',
      responsibleMembershipId: memberId(a),
    }),
  );
  const env = await ok(
    a.c.send('post', `/api/projects/${p.id}/environments`, { name: 'Staging', code: 'STAGING' }),
    201,
  );
  await ok(
    a.c.send('patch', `/api/projects/${p.id}/environments/${env.id}`, {
      name: 'Preproduction',
      isActive: false,
    }),
  );
  expect((await a.c.agent.get(`/api/projects/${p.id}/environments`)).body.total).toBe(1);
  expect(
    (await admin.query('SELECT count(*) FROM approval_policies WHERE environment_id=$1', [env.id]))
      .rows[0].count,
  ).toBe('0');
  await ok(a.c.send('post', `/api/projects/${p.id}/status`, { status: 'INACTIVE' }));
  await ok(a.c.send('post', `/api/projects/${p.id}/status`, { status: 'ACTIVE' }));
  await ok(a.c.send('post', `/api/projects/${p.id}/archive`, {}));
  expect(
    (await a.c.send('post', `/api/projects/${p.id}/status`, { status: 'ACTIVE' })).status,
  ).toBe(409);
  expect((await a.c.agent.get(`/api/projects/${p.id}/environments`)).body.total).toBe(1);
});
test('Team: dos altas por la última plaza, reactivación y estados no evaden la cuota', async () => {
  const a = await register('TEAM');
  const p = await project(a);
  const results = await Promise.all([projectAttempt(a, 'one'), projectAttempt(a, 'two')]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  await ok(a.c.send('post', `/api/projects/${p.id}/status`, { status: 'INACTIVE' }));
  await project(a);
  expect(
    (await a.c.send('post', `/api/projects/${p.id}/status`, { status: 'ACTIVE' })).status,
  ).toBe(409);
  await ok(a.c.send('post', `/api/projects/${p.id}/archive`, {}));
  expect((await a.c.agent.get('/api/quotas')).body.projects.used).toBe(2);
});
function projectAttempt(a: Actor, slug: string) {
  return a.c.send('post', '/api/projects', { name: 'Concurrent', slug });
}
test('slug duplicado, UUID ajeno y campos de tenant no se aceptan', async () => {
  const a = await register();
  const p = await project(a, 'unique-slug');
  expect((await projectAttempt(a, 'unique-slug')).status).toBe(409);
  await other.c.agent.get('/api/projects/' + p.id).expect(404);
  expect(
    (await a.c.send('patch', '/api/projects/' + p.id, { organization_id: orgId(other) })).status,
  ).toBe(422);
  await a.c.agent.get('/api/projects?organization_id=' + orgId(other)).expect(422);
  await a.c.agent.get('/api/projects/not-uuid').expect(422);
});
test('responsables ajenos, revocados y roles no técnicos se rechazan sin borrar referencia anterior', async () => {
  const a = await register();
  const d = await invite(a, 'DEVELOPER');
  const p = await project(a);
  expect(
    (await a.c.send('patch', '/api/projects/' + p.id, { responsibleMembershipId: memberId(other) }))
      .status,
  ).toBe(404);
  await ok(a.c.send('patch', '/api/projects/' + p.id, { responsibleMembershipId: memberId(d) }));
  await ok(a.c.send('post', `/api/members/${memberId(d)}/revoke`, {}));
  expect(
    (await a.c.send('patch', '/api/projects/' + p.id, { responsibleMembershipId: memberId(d) }))
      .status,
  ).toBe(409);
  const detail = (await a.c.agent.get('/api/projects/' + p.id)).body;
  expect(detail.responsible_membership_id).toBe(memberId(d));
  expect(detail.responsibleNeedsReassignment).toBe(true);
  expect(
    (
      await owner.c.send('patch', '/api/projects/' + graph.project, {
        responsibleMembershipId: memberId(auditor),
      })
    ).status,
  ).toBe(409);
});
test('FaroWare conserva dos proyectos y Team bloquea el tercero; Astera está aislada', async () => {
  const c = client();
  await ok(
    c.send('post', '/api/auth/login', {
      email: 'ricardo.solis@faroware.example',
      password: demoPassword,
    }),
  );
  const organizations = (await c.agent.get('/api/organizations')).body.organizations;
  await ok(c.send('post', `/api/organizations/${organizations[0].id}/activate`, {}));
  expect((await c.agent.get('/api/projects')).body.total).toBe(2);
  expect((await c.send('post', '/api/projects', { name: 'Third', slug: 'third' })).status).toBe(
    409,
  );
  const astera = (
    await admin.query(
      "SELECT id FROM projects WHERE organization_id=(SELECT id FROM organizations WHERE slug='org-astera') LIMIT 1",
    )
  ).rows[0].id;
  await c.agent.get('/api/projects/' + astera).expect(404);
});
test.each(['?limit=101', '?page=0', '?limit=-1', '?page=2&limit=1', '?status=ACTIVE&q=Test'])(
  'paginación y filtros validados: %s',
  async (query) => {
    const response = await owner.c.agent.get('/api/projects' + query);
    expect(response.status).toBe(
      query.includes('101') || query.includes('=0') || query.includes('=-1') ? 422 : 200,
    );
    if (response.status === 200) {
      expect(response.body.items.length).toBeLessThanOrEqual(response.body.limit);
      expect(response.body.total).toBeGreaterThanOrEqual(response.body.items.length);
    }
  },
);

const versionBody = () => ({
  repositoryId: graph.repository,
  versionLabel: 'v-' + unique(),
  commitSha: 'b'.repeat(40),
  sourceRef: 'refs/heads/main',
  releaseNotes: 'A5 pending remote verification',
});
test('DEVELOPER registra versión válida PENDING y edita notas antes de uso', async () => {
  const version = await ok(
    developer.c.send('post', `/api/projects/${graph.project}/versions`, versionBody()),
    201,
  );
  expect(version.verification_status).toBe('PENDING');
  expect(version.created_by_membership_id).toBe(memberId(developer));
  await ok(
    developer.c.send('patch', '/api/versions/' + version.id, { releaseNotes: 'Updated notes' }),
  );
  await developer.c.agent.get('/api/versions/' + version.id).expect(200);
  await developer.c.agent
    .get(`/api/projects/${graph.project}/versions?verificationStatus=PENDING`)
    .expect(200);
  await developer.c.agent.get(`/api/versions/${version.id}/requests`).expect(200);
});
test('versión requiere repositorio y rechaza otro proyecto o empresa', async () => {
  const data = versionBody();
  expect(
    (
      await developer.c.send('post', `/api/projects/${graph.project}/versions`, {
        ...data,
        repositoryId: randomUUID(),
      })
    ).status,
  ).toBe(404);
  const p = await project(owner);
  expect((await developer.c.send('post', `/api/projects/${p.id}/versions`, data)).status).toBe(404);
  expect((await other.c.send('post', `/api/projects/${graph.project}/versions`, data)).status).toBe(
    404,
  );
});
test('etiqueta duplicada produce conflicto sin duplicar versión ni evento', async () => {
  const data = versionBody();
  const created = await ok(
    developer.c.send('post', `/api/projects/${graph.project}/versions`, data),
    201,
  );
  expect(
    (await developer.c.send('post', `/api/projects/${graph.project}/versions`, data)).status,
  ).toBe(409);
  expect(
    (await admin.query('SELECT count(*) FROM outbox_events WHERE resource_id=$1', [created.id]))
      .rows[0].count,
  ).toBe('1');
});
test.each([
  { commitSha: 'bad' },
  { commitSha: 'a'.repeat(41) },
  { versionLabel: '../../etc' },
  { sourceRef: 'main; rm -rf /' },
  { verificationStatus: 'VERIFIED' },
  { sourceRef: 'refs/heads/../main' },
])('validación de versión impide formato o verificación inventada: %j', async (data) => {
  expect(
    (
      await developer.c.send('post', `/api/projects/${graph.project}/versions`, {
        ...versionBody(),
        ...data,
      })
    ).status,
  ).toBe(422);
});
test('versión histórica congela notas, etiqueta e identidad; lista referencias existentes', async () => {
  expect(
    (
      await developer.c.send('patch', '/api/versions/' + graph.version, {
        releaseNotes: 'Attempt rewrite',
      })
    ).status,
  ).toBe(409);
  await expect(
    admin.query('UPDATE versions SET version_label=$1 WHERE id=$2', ['rewritten', graph.version]),
  ).rejects.toMatchObject({ code: '23514' });
  expect(
    (
      await developer.c.send('patch', '/api/versions/' + graph.version, {
        commitSha: 'c'.repeat(40),
      })
    ).status,
  ).toBe(422);
  const refs = await developer.c.agent
    .get('/api/versions/' + graph.version + '/requests')
    .expect(200);
  expect(refs.body.items[0].id).toBe(graph.request);
  await other.c.agent.get('/api/versions/' + graph.version).expect(404);
});

const incidentBody = () => ({
  projectId: graph.project,
  title: 'Manual incident',
  description: 'Enough operational detail for this incident',
  severity: 'HIGH',
});
test('OPERATOR crea incidente manual, asigna, investiga, resuelve y cierra conservando notas', async () => {
  const incident = await ok(operator.c.send('post', '/api/incidents', incidentBody()), 201);
  expect(incident.pipeline_execution_id).toBeNull();
  expect(incident.created_by_membership_id).toBe(memberId(operator));
  await ok(
    operator.c.send('patch', '/api/incidents/' + incident.id, {
      assignedToMembershipId: memberId(operator),
      severity: 'CRITICAL',
    }),
  );
  await ok(
    operator.c.send('post', `/api/incidents/${incident.id}/status`, { status: 'INVESTIGATING' }),
  );
  await ok(
    operator.c.send('post', `/api/incidents/${incident.id}/resolve`, {
      resolutionNotes: 'Root cause fixed and validated.',
    }),
  );
  const closed = await ok(operator.c.send('post', `/api/incidents/${incident.id}/close`, {}));
  expect(closed.status).toBe('CLOSED');
  expect(closed.resolution_notes).toBe('Root cause fixed and validated.');
  expect(closed.resolved_at).not.toBeNull();
  await operator.c.agent.get('/api/incidents/' + incident.id).expect(200);
  const list = await auditor.c.agent
    .get(`/api/incidents?projectId=${graph.project}&status=CLOSED&severity=CRITICAL`)
    .expect(200);
  expect(list.body.items.some((i: { id: string }) => i.id === incident.id)).toBe(true);
});
test('incidente vinculado exige ejecución del mismo proyecto y organización', async () => {
  const connection = await admin.connect();
  let execution: string;
  try {
    execution = await insert(connection, 'pipeline_executions', executionData(graph));
  } finally {
    connection.release();
  }
  const good = await ok(
    operator.c.send('post', '/api/incidents', {
      ...incidentBody(),
      pipelineExecutionId: execution,
    }),
    201,
  );
  const p = await project(owner);
  expect(
    (
      await operator.c.send('post', '/api/incidents', {
        ...incidentBody(),
        projectId: p.id,
        pipelineExecutionId: execution,
      })
    ).status,
  ).toBe(404);
  const otherProject = await project(other);
  expect(
    (
      await other.c.send('post', '/api/incidents', {
        ...incidentBody(),
        projectId: otherProject.id,
        pipelineExecutionId: execution,
      })
    ).status,
  ).toBe(404);
  const detail = (await operator.c.agent.get('/api/incidents/' + good.id)).body;
  expect(detail.pipeline_executions.id).toBe(execution);
  await other.c.agent.get('/api/incidents/' + good.id).expect(404);
});
test('incidente rechaza responsable ajeno o rol inválido, estados y resolución insuficientes', async () => {
  expect(
    (
      await operator.c.send('post', '/api/incidents', {
        ...incidentBody(),
        assignedToMembershipId: memberId(other),
      })
    ).status,
  ).toBe(404);
  expect(
    (
      await operator.c.send('post', '/api/incidents', {
        ...incidentBody(),
        assignedToMembershipId: memberId(developer),
      })
    ).status,
  ).toBe(409);
  const incident = await ok(operator.c.send('post', '/api/incidents', incidentBody()), 201);
  expect((await operator.c.send('post', `/api/incidents/${incident.id}/close`, {})).status).toBe(
    409,
  );
  expect(
    (
      await operator.c.send('post', `/api/incidents/${incident.id}/resolve`, {
        resolutionNotes: 'bad',
      })
    ).status,
  ).toBe(422);
  expect(
    (await operator.c.send('patch', `/api/incidents/${incident.id}`, { projectId: randomUUID() }))
      .status,
  ).toBe(422);
  await ok(
    operator.c.send('post', `/api/incidents/${incident.id}/resolve`, {
      resolutionNotes: 'Resolution explained in sufficient detail',
    }),
  );
  expect(
    (await operator.c.send('post', `/api/incidents/${incident.id}/status`, { status: 'OPEN' }))
      .status,
  ).toBe(409);
  expect(
    (await operator.c.send('patch', `/api/incidents/${incident.id}`, { severity: 'LOW' })).status,
  ).toBe(409);
});
test.each(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'])('severidad %s válida', async (severity) => {
  await ok(operator.c.send('post', '/api/incidents', { ...incidentBody(), severity }), 201);
});
test('DEVELOPER consulta pero no administra incidentes según política del plan', async () => {
  await developer.c.agent.get('/api/incidents').expect(200);
  expect((await developer.c.send('post', '/api/incidents', incidentBody())).status).toBe(403);
});

test('mutaciones requieren CSRF y Origin y rechazan autoridad falsa en body/query/headers', async () => {
  await owner.c.agent.post('/api/projects').send({ name: 'Denied', slug: 'denied' }).expect(403);
  const p = await project(owner);
  const response = await other.c.agent
    .get('/api/projects/' + p.id)
    .set('X-Organization-Id', orgId(owner))
    .set('X-Role', 'ADMIN');
  expect(response.status).toBe(404);
  await owner.c.agent.get('/api/quotas?organizationId=' + orgId(other)).expect(422);
  expect(
    (
      await owner.c.send('patch', '/api/projects/' + p.id + '?organizationId=' + orgId(other), {
        name: 'Denied',
      })
    ).status,
  ).toBe(422);
});
test('sesión revocada/inactiva y organización suspendida no pasan la autorización SQL', async () => {
  const a = await register();
  await admin.query('UPDATE sessions SET revoked_at=now() WHERE session_token_hash=$1', [
    tokenHash(a.context.token),
  ]);
  await a.c.agent.get('/api/quotas').expect(401);
  await expect(business.quotas.read(a.context)).rejects.toMatchObject({ status: 401 });
  const b = await register();
  await admin.query("UPDATE organizations SET status='SUSPENDED' WHERE id=$1", [orgId(b)]);
  await b.c.agent.get('/api/projects').expect(403);
});
test('privilegios mínimos: app sin users/membresías/suscripciones, auth sin SELECT ni helpers', async () => {
  await expect(normal.query('SELECT * FROM users')).rejects.toMatchObject({ code: '42501' });
  await expect(normal.query("UPDATE memberships SET role='ADMIN'")).rejects.toMatchObject({
    code: '42501',
  });
  await expect(normal.query("UPDATE subscriptions SET status='ACTIVE'")).rejects.toMatchObject({
    code: '42501',
  });
  await expect(auth.query('SELECT * FROM memberships')).rejects.toMatchObject({ code: '42501' });
  await expect(
    auth.query('SELECT identity._business_actor($1,false)', [tokenHash(owner.context.token)]),
  ).rejects.toMatchObject({ code: '42501' });
  const rows = (
    await admin.query(
      "SELECT rolname,rolsuper,rolbypassrls FROM pg_roles WHERE rolname IN ('releasevantra_app','releasevantra_auth','releasevantra_identity_owner')",
    )
  ).rows;
  expect(rows.every((row) => !row.rolsuper && !row.rolbypassrls)).toBe(true);
});
test('mes UTC correcto para cruces de año y zona horaria', () => {
  expect(utcMonth(new Date('2026-12-01T00:30:00+01:00')).toISOString()).toBe(
    '2026-11-01T00:00:00.000Z',
  );
  expect(utcMonth(new Date('2026-12-31T22:00:00-03:00')).toISOString()).toBe(
    '2027-01-01T00:00:00.000Z',
  );
});

async function executionFixture() {
  const a = await register('TEAM');
  await invite(a, 'DEVELOPER');
  await invite(a, 'APPROVER');
  const op = await invite(a, 'OPERATOR');
  const p = await project(a);
  await ok(
    a.c.send('post', `/api/projects/${p.id}/environments`, {
      name: 'Development',
      code: 'DEVELOPMENT',
    }),
    201,
  );
  const connection = await admin.connect();
  try {
    const f = await fixture(connection, a.slug);
    const execution = await insert(connection, 'pipeline_executions', executionData(f));
    return { a, op, f, execution };
  } finally {
    connection.release();
  }
}
test('reserva concurrente idempotente y consumo único con evidencia externa en base temporal', async () => {
  const { a, op, execution } = await executionFixture();
  const results = await Promise.all([
    business.quotas.reserve(op.context, execution),
    business.quotas.reserve(op.context, execution),
  ]);
  expect(results[0].id).toBe(results[1].id);
  expect((await a.c.agent.get('/api/quotas')).body.executions.reserved).toBe(1);
  await expect(business.quotas.settle(op.context, execution, 'consume')).rejects.toMatchObject({
    status: 409,
  });
  const run = BigInt('0x' + unique().slice(0, 12));
  await admin.query("UPDATE pipeline_executions SET status='QUEUED',github_run_id=$1 WHERE id=$2", [
    run.toString(),
    execution,
  ]);
  const consumed = await Promise.all([
    business.quotas.settle(op.context, execution, 'consume'),
    business.quotas.settle(op.context, execution, 'consume'),
  ]);
  expect(consumed.every((row) => row.status === 'CONSUMED')).toBe(true);
  const usage = (await a.c.agent.get('/api/quotas')).body.executions;
  expect(usage.consumed).toBe(1);
  expect(usage.reserved).toBe(0);
  await expect(business.quotas.settle(op.context, execution, 'release')).rejects.toMatchObject({
    status: 409,
  });
  expect(
    (
      await admin.query(
        "SELECT count(*) FROM outbox_events WHERE resource_id=$1 AND event_type='execution_quota.consume'",
        [results[0].id],
      )
    ).rows[0].count,
  ).toBe('1');
});
test('liberación solo de fallo previo al dispatch, una vez, sin reutilizar reserva', async () => {
  const { a, op, execution } = await executionFixture();
  await business.quotas.reserve(op.context, execution);
  await expect(business.quotas.settle(op.context, execution, 'release')).rejects.toMatchObject({
    status: 409,
  });
  await admin.query("UPDATE pipeline_executions SET status='UNKNOWN' WHERE id=$1", [execution]);
  await expect(business.quotas.settle(op.context, execution, 'release')).rejects.toMatchObject({
    status: 409,
  });
  await admin.query("UPDATE pipeline_executions SET status='DISPATCH_ERROR' WHERE id=$1", [
    execution,
  ]);
  const results = await Promise.all([
    business.quotas.settle(op.context, execution, 'release'),
    business.quotas.settle(op.context, execution, 'release'),
  ]);
  expect(results.every((row) => row.status === 'RELEASED')).toBe(true);
  expect((await a.c.agent.get('/api/quotas')).body.executions.used).toBe(0);
  await expect(business.quotas.reserve(op.context, execution)).rejects.toMatchObject({
    status: 409,
  });
});
test('dos reservas por última ejecución Team no superan treinta y no afectan otra empresa', async () => {
  const { a, op, f, execution } = await executionFixture();
  const connection = await admin.connect();
  let another: string;
  try {
    const nextRequest = await insert(connection, 'deployment_requests', {
      ...f.requestData,
      request_number: 2,
    });
    another = await insert(connection, 'pipeline_executions', {
      ...executionData(f),
      deployment_request_id: nextRequest,
    });
  } finally {
    connection.release();
  }
  await admin.query(
    "INSERT INTO monthly_usage(id,organization_id,period_start_utc,consumed_executions) VALUES($1,$2,date_trunc('month',now() AT TIME ZONE 'UTC')::date,29)",
    [randomUUID(), orgId(a)],
  );
  const results = await Promise.allSettled([
    business.quotas.reserve(op.context, execution),
    business.quotas.reserve(op.context, another),
  ]);
  expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
  expect(results.filter((r) => r.status === 'rejected')).toHaveLength(1);
  expect((await a.c.agent.get('/api/quotas')).body.executions.used).toBe(30);
  await expect(business.quotas.reserve(operator.context, execution)).rejects.toMatchObject({
    status: 404,
  });
  await request(app)
    .post('/api/executions/' + execution + '/dispatch')
    .expect(404);
});
test('reserva antigua se liquida en su mes y no incrementa el mes corriente', async () => {
  const { a, op, execution } = await executionFixture();
  const reservation = await business.quotas.reserve(op.context, execution);
  await admin.query(
    "UPDATE monthly_usage SET period_start_utc=(date_trunc('month',now() AT TIME ZONE 'UTC')-interval '1 month')::date WHERE id=$1",
    [reservation.monthly_usage_id],
  );
  expect((await a.c.agent.get('/api/quotas')).body.executions.used).toBe(0);
  await admin.query("UPDATE pipeline_executions SET status='QUEUED',github_run_id=$1 WHERE id=$2", [
    BigInt('0x' + unique().slice(0, 12)).toString(),
    execution,
  ]);
  await business.quotas.settle(op.context, execution, 'consume');
  const old = (
    await admin.query('SELECT * FROM monthly_usage WHERE id=$1', [reservation.monthly_usage_id])
  ).rows[0];
  expect(old.consumed_executions).toBe(1);
  expect(old.reserved_executions).toBe(0);
  expect((await a.c.agent.get('/api/quotas')).body.executions.used).toBe(0);
});
test('reservas bloqueadas en plan suspendido; liberación conservadora sigue permitida', async () => {
  const { a, op, execution } = await executionFixture();
  await business.quotas.reserve(op.context, execution);
  await ok(a.c.send('post', '/api/subscription/suspend', {}));
  await expect(business.quotas.reserve(op.context, execution)).rejects.toMatchObject({
    status: 409,
  });
  await admin.query("UPDATE pipeline_executions SET status='DISPATCH_ERROR' WHERE id=$1", [
    execution,
  ]);
  expect((await business.quotas.settle(op.context, execution, 'release')).status).toBe('RELEASED');
});
test('downgrade considera plazas pendientes, repositorios inaccesibles y consumo reservado', async () => {
  for (const resource of ['users', 'repositories', 'executions'] as const) {
    const a = await register('ENTERPRISE');
    if (resource === 'users') {
      for (let i = 0; i < 5; i++)
        await ok(
          a.c.send('post', `/api/organizations/${orgId(a)}/invitations`, {
            email: person().email,
            role: 'AUDITOR',
          }),
          201,
        );
    }
    if (resource === 'executions')
      await admin.query(
        "INSERT INTO monthly_usage(id,organization_id,period_start_utc,reserved_executions) VALUES($1,$2,date_trunc('month',now() AT TIME ZONE 'UTC')::date,31)",
        [randomUUID(), orgId(a)],
      );
    if (resource === 'repositories') {
      const installation = randomUUID();
      await admin.query(
        "INSERT INTO github_installations(id,organization_id,github_installation_id,github_account_id,github_account_login,github_account_type,status,installed_at) VALUES($1,$2,$3,$3,'a5-fixture','ORGANIZATION','ACTIVE',now())",
        [installation, orgId(a), BigInt('0x' + unique().slice(0, 12)).toString()],
      );
      for (let i = 0; i < 3; i++) {
        const p = await project(a);
        await ok(a.c.send('post', `/api/projects/${p.id}/status`, { status: 'INACTIVE' }));
        await admin.query(
          "INSERT INTO github_repositories(id,organization_id,installation_id,project_id,github_repository_id,owner_login,name,full_name,default_branch,visibility,status) VALUES($1,$2,$3,$4,$5,'a5-fixture','a5-fixture','a5-fixture/a5-fixture','main','PRIVATE','INACCESSIBLE')",
          [
            randomUUID(),
            orgId(a),
            installation,
            p.id,
            BigInt('0x' + unique().slice(0, 12)).toString(),
          ],
        );
      }
    }
    expect((await a.c.send('post', '/api/subscription/change-plan', { plan: 'TEAM' })).status).toBe(
      409,
    );
  }
});
test('dos degradaciones concurrentes del último ADMIN no dejan cero administradores', async () => {
  const a = await register(),
    b = await invite(a, 'ADMIN');
  const results = await Promise.all([
    a.c.send('patch', `/api/members/${memberId(b)}/role`, { role: 'AUDITOR' }),
    b.c.send('patch', `/api/members/${memberId(a)}/role`, { role: 'AUDITOR' }),
  ]);
  expect(results.filter((r) => r.status === 200)).toHaveLength(1);
  expect(
    (
      await admin.query(
        "SELECT count(*) FROM memberships WHERE organization_id=$1 AND role='ADMIN' AND status='ACTIVE'",
        [orgId(a)],
      )
    ).rows[0].count,
  ).toBe('1');
});
test('reactivación e invitación compiten por la última plaza sin sobrepasarla', async () => {
  const a = await register('TEAM'),
    d = await invite(a, 'DEVELOPER');
  await ok(a.c.send('post', `/api/members/${memberId(d)}/revoke`, {}));
  for (let i = 0; i < 3; i++)
    await ok(
      a.c.send('post', `/api/organizations/${orgId(a)}/invitations`, {
        email: person().email,
        role: 'AUDITOR',
      }),
      201,
    );
  const results = await Promise.all([
    a.c.send('post', `/api/members/${memberId(d)}/reactivate`, {}),
    a.c.send('post', `/api/organizations/${orgId(a)}/invitations`, {
      email: person().email,
      role: 'AUDITOR',
    }),
  ]);
  expect(results.map((r) => r.status).sort()).toEqual(expect.arrayContaining([409]));
  expect((await a.c.agent.get('/api/quotas')).body.users.used).toBe(5);
});

test('downgrade detalla las restricciones sin filtrar SQL', async () => {
  const a = await register('BUSINESS');
  await project(a);
  await project(a);
  await project(a);
  const response = await a.c.send('post', '/api/subscription/change-plan', { plan: 'TEAM' });
  expect(response.status).toBe(409);
  expect(response.body.error.code).toBe('QUOTA_EXCEEDED');
  expect(response.body.error.restrictions).toContainEqual({
    resource: 'projects',
    used: 3,
    limit: 2,
  });
  expect(JSON.stringify(response.body)).not.toMatch(/SELECT|RAISE|DETAIL|password_hash/);
});
test('downgrade e invitación concurrentes respetan las plazas reservadas', async () => {
  const a = await register('BUSINESS');
  for (let i = 0; i < 4; i++)
    await ok(
      a.c.send('post', `/api/organizations/${orgId(a)}/invitations`, {
        email: person().email,
        role: 'AUDITOR',
      }),
      201,
    );
  const results = await Promise.all([
    a.c.send('post', '/api/subscription/change-plan', { plan: 'TEAM' }),
    a.c.send('post', `/api/organizations/${orgId(a)}/invitations`, {
      email: person().email,
      role: 'AUDITOR',
    }),
  ]);
  expect(results.filter((r) => r.status === 409)).toHaveLength(1);
  const quotas = (await a.c.agent.get('/api/quotas')).body;
  expect(quotas.users.used).toBeLessThanOrEqual(quotas.users.limit);
});
test('servicio de repositorios queda preparado con cuota SQL para A7', async () => {
  const { a, f } = await executionFixture();
  await transactions.run(a.context, 'project.manage', true, (ctx) =>
    requireCapacity(ctx, 'repositories'),
  );
  const p = await project(a);
  await admin.query(
    "INSERT INTO github_repositories(id,organization_id,installation_id,project_id,github_repository_id,owner_login,name,full_name,default_branch,visibility,status) VALUES($1,$2,$3,$4,$5,'a5-fixture','a5-fixture','a5-fixture/a5-fixture','main','PRIVATE','ACTIVE')",
    [randomUUID(), orgId(a), f.installation, p.id, BigInt('0x' + unique().slice(0, 12)).toString()],
  );
  await expect(
    transactions.run(a.context, 'project.manage', true, (ctx) =>
      requireCapacity(ctx, 'repositories'),
    ),
  ).rejects.toMatchObject({ status: 409 });
  expect((await a.c.agent.get('/api/quotas')).body.repositories.used).toBe(2);
});
test('proyecto archivado libera cuota, mantiene versiones, ambientes y solicitudes históricas', async () => {
  const a = await register('TEAM');
  const p = await project(a);
  await ok(a.c.send('post', `/api/projects/${p.id}/archive`, {}));
  expect((await a.c.agent.get('/api/quotas')).body.projects.used).toBe(0);
  await project(a);
  await project(a);
  const isolated = await executionFixture();
  await ok(isolated.a.c.send('post', `/api/projects/${isolated.f.project}/archive`, {}));
  await isolated.a.c.agent.get('/api/versions/' + isolated.f.version).expect(200);
  expect(
    (await isolated.a.c.agent.get(`/api/projects/${isolated.f.project}/environments`)).body.total,
  ).toBe(1);
  expect(
    (await isolated.a.c.agent.get('/api/versions/' + isolated.f.version + '/requests')).body.total,
  ).toBe(1);
});
test('repositorio o instalación inactivos impiden registrar versiones nuevas', async () => {
  const { a, f } = await executionFixture();
  const input = {
    repositoryId: f.repository,
    versionLabel: 'pending',
    commitSha: 'd'.repeat(40),
    sourceRef: 'main',
  };
  await admin.query("UPDATE github_repositories SET status='INACCESSIBLE' WHERE id=$1", [
    f.repository,
  ]);
  expect((await a.c.send('post', `/api/projects/${f.project}/versions`, input)).status).toBe(409);
  await admin.query("UPDATE github_repositories SET status='ACTIVE' WHERE id=$1", [f.repository]);
  await admin.query("UPDATE github_installations SET status='SUSPENDED' WHERE id=$1", [
    f.installation,
  ]);
  expect((await a.c.send('post', `/api/projects/${f.project}/versions`, input)).status).toBe(409);
});
test('asignación de incidente rechaza miembros revocados y conserva autores técnicos', async () => {
  const a = await register(),
    op = await invite(a, 'OPERATOR');
  const p = await project(a);
  const incident = await ok(
    a.c.send('post', '/api/incidents', {
      projectId: p.id,
      title: 'Assignment',
      description: 'Sufficient detail for operational triage',
      severity: 'MEDIUM',
      assignedToMembershipId: memberId(op),
    }),
    201,
  );
  await ok(a.c.send('post', `/api/members/${memberId(op)}/revoke`, {}));
  expect(
    (await a.c.agent.get('/api/incidents/' + incident.id)).body.assignedNeedsReassignment,
  ).toBe(true);
  expect(
    (
      await a.c.send('patch', '/api/incidents/' + incident.id, {
        assignedToMembershipId: memberId(op),
      })
    ).status,
  ).toBe(409);
  await expect(
    admin.query('UPDATE incidents SET created_by_membership_id=$1 WHERE id=$2', [
      memberId(op),
      incident.id,
    ]),
  ).rejects.toMatchObject({ code: '23514' });
  await ok(
    a.c.send('patch', '/api/incidents/' + incident.id, { assignedToMembershipId: memberId(a) }),
  );
});
test('cambio de rol de un responsable se indica explícitamente y exige reasignar al reactivar', async () => {
  const a = await register(),
    d = await invite(a, 'DEVELOPER');
  const p = await project(a);
  await ok(a.c.send('patch', '/api/projects/' + p.id, { responsibleMembershipId: memberId(d) }));
  await ok(a.c.send('post', `/api/projects/${p.id}/status`, { status: 'INACTIVE' }));
  await ok(a.c.send('patch', `/api/members/${memberId(d)}/role`, { role: 'AUDITOR' }));
  expect((await a.c.agent.get('/api/projects/' + p.id)).body.responsibleNeedsReassignment).toBe(
    true,
  );
  expect(
    (await a.c.send('post', `/api/projects/${p.id}/status`, { status: 'ACTIVE' })).status,
  ).toBe(409);
  await ok(a.c.send('patch', '/api/projects/' + p.id, { responsibleMembershipId: memberId(a) }));
  await ok(a.c.send('post', `/api/projects/${p.id}/status`, { status: 'ACTIVE' }));
});

const patchResources = ['project', 'environment', 'version', 'incident'] as const;
type PatchResource = (typeof patchResources)[number];
const privateText = 'Sensitive free text must stay outside the audit payload';
async function patchFixture(resource: PatchResource) {
  if (resource === 'project') {
    const current = await project(owner);
    const change = { name: privateText, responsibleMembershipId: memberId(owner) };
    return {
      actor: owner,
      current,
      path: '/api/projects/' + current.id,
      eventType: 'project.edit',
      same: {
        name: ' Test project ',
        description: null,
        technology: null,
        responsibleMembershipId: null,
      },
      change,
      metadata: {
        changedFields: ['name', 'responsible_membership_id'],
        changes: { responsible_membership_id: { before: null, after: memberId(owner) } },
      },
      clear: { responsibleMembershipId: null },
      clearMetadata: {
        changedFields: ['responsible_membership_id'],
        changes: { responsible_membership_id: { before: memberId(owner), after: null } },
      },
      edit: (services: BusinessServices) =>
        services.projects.edit(owner.context, current.id, change),
    };
  }
  if (resource === 'environment') {
    const p = await project(owner);
    const current = await ok(
      owner.c.send('post', `/api/projects/${p.id}/environments`, {
        name: 'Staging',
        code: 'STAGING',
      }),
      201,
    );
    const change = { name: privateText, githubEnvironmentName: privateText, isActive: false };
    return {
      actor: owner,
      current,
      path: `/api/projects/${p.id}/environments/${current.id}`,
      eventType: 'environment.edit',
      same: { name: ' Staging ', githubEnvironmentName: null, isActive: true },
      change,
      metadata: {
        changedFields: ['name', 'github_environment_name', 'is_active'],
        changes: { is_active: { before: true, after: false } },
      },
      clear: { githubEnvironmentName: null },
      clearMetadata: { changedFields: ['github_environment_name'], changes: {} },
      edit: (services: BusinessServices) =>
        services.projects.editEnvironment(owner.context, p.id, current.id, change),
    };
  }
  if (resource === 'version') {
    const current = await ok(
      developer.c.send('post', `/api/projects/${graph.project}/versions`, versionBody()),
      201,
    );
    const change = { releaseNotes: privateText };
    return {
      actor: developer,
      current,
      path: '/api/versions/' + current.id,
      eventType: 'version.edit-notes',
      same: { releaseNotes: ' ' + current.release_notes + ' ' },
      change,
      metadata: { changedFields: ['release_notes'], changes: {} },
      clear: { releaseNotes: null },
      clearMetadata: { changedFields: ['release_notes'], changes: {} },
      edit: (services: BusinessServices) =>
        services.versions.edit(developer.context, current.id, change),
    };
  }
  const current = await ok(operator.c.send('post', '/api/incidents', incidentBody()), 201);
  const change = {
    title: privateText,
    description: privateText,
    severity: 'CRITICAL' as const,
    assignedToMembershipId: memberId(operator),
  };
  return {
    actor: operator,
    current,
    path: '/api/incidents/' + current.id,
    eventType: 'incident.edit',
    same: {
      title: ' Manual incident ',
      description: current.description,
      severity: 'HIGH',
      assignedToMembershipId: null,
    },
    change,
    metadata: {
      changedFields: ['title', 'description', 'severity', 'assigned_to_membership_id'],
      changes: {
        severity: { before: 'HIGH', after: 'CRITICAL' },
        assigned_to_membership_id: { before: null, after: memberId(operator) },
      },
    },
    clear: { assignedToMembershipId: null },
    clearMetadata: {
      changedFields: ['assigned_to_membership_id'],
      changes: { assigned_to_membership_id: { before: memberId(operator), after: null } },
    },
    edit: (services: BusinessServices) =>
      services.incidents.edit(operator.context, current.id, change),
  };
}
async function resourceEvents(id: string) {
  return (
    await admin.query('SELECT * FROM outbox_events WHERE resource_id=$1 ORDER BY created_at,id', [
      id,
    ])
  ).rows;
}
async function resourceSnapshot(resource: PatchResource, id: string) {
  const tables = {
    project: 'projects',
    environment: 'environments',
    version: 'versions',
    incident: 'incidents',
  };
  return (await admin.query(`SELECT * FROM ${tables[resource]} WHERE id=$1`, [id])).rows[0];
}

test.each(patchResources)(
  'PATCH %s idéntico no escribe; un cambio emite un único evento seguro y PENDING',
  async (resource) => {
    const f = await patchFixture(resource);
    const before = await resourceSnapshot(resource, f.current.id);
    const initialEvents = await resourceEvents(f.current.id);
    const same = await ok(f.actor.c.send('patch', f.path, f.same));
    expect(same).toEqual(f.current);
    expect(await resourceSnapshot(resource, f.current.id)).toEqual(before);
    expect(await resourceEvents(f.current.id)).toEqual(initialEvents);

    const updated = await ok(f.actor.c.send('patch', f.path, { ...f.same, ...f.change }));
    const events = await resourceEvents(f.current.id);
    expect(events).toHaveLength(initialEvents.length + 1);
    const emitted = events.find((e) => !initialEvents.some((old) => old.id === e.id));
    expect(emitted).toMatchObject({
      organization_id: orgId(f.actor),
      resource_type: resource,
      resource_id: f.current.id,
      event_type: f.eventType,
      actor_user_id: f.actor.profile.user.id,
      actor_membership_id: memberId(f.actor),
      status: 'PENDING',
      payload: { action: f.eventType.split('.')[1], result: 'SUCCESS', metadata: f.metadata },
    });
    expect(JSON.stringify(emitted.payload)).not.toContain(privateText);
    const snapshot = await resourceSnapshot(resource, f.current.id);
    expect(await ok(f.actor.c.send('patch', f.path, f.change))).toEqual(updated);
    expect(await resourceSnapshot(resource, f.current.id)).toEqual(snapshot);
    expect(await resourceEvents(f.current.id)).toEqual(events);
    if (resource === 'project' || resource === 'incident') {
      const field = resource === 'project' ? 'responsibleMembershipId' : 'assignedToMembershipId';
      await ok(f.actor.c.send('patch', f.path, { [field]: memberId(f.actor).toUpperCase() }));
      expect(await resourceSnapshot(resource, f.current.id)).toEqual(snapshot);
      expect(await resourceEvents(f.current.id)).toEqual(events);
    }

    await ok(f.actor.c.send('patch', f.path, f.clear));
    const clearedEvents = await resourceEvents(f.current.id);
    expect(clearedEvents).toHaveLength(events.length + 1);
    expect(clearedEvents.find((e) => !events.some((old) => old.id === e.id))).toMatchObject({
      status: 'PENDING',
      payload: { metadata: f.clearMetadata },
    });
    const cleared = await resourceSnapshot(resource, f.current.id);
    await ok(f.actor.c.send('patch', f.path, f.clear));
    expect(await resourceSnapshot(resource, f.current.id)).toEqual(cleared);
    expect(await resourceEvents(f.current.id)).toEqual(clearedEvents);
  },
);

test.each(patchResources)(
  'rollback de PATCH %s revierte el cambio y el evento ya insertado',
  async (resource) => {
    const f = await patchFixture(resource);
    const before = await resourceSnapshot(resource, f.current.id);
    const events = await resourceEvents(f.current.id);
    let sawPending = false;
    class RollbackTransactions extends BusinessTransactions {
      override run<T>(
        identity: AuthenticatedRequest,
        capability: Capability,
        write: boolean,
        work: (context: BusinessContext) => Promise<T>,
      ) {
        return super.run(identity, capability, write, async (context) => {
          await work(context);
          const inserted = await context.tx.outbox_events.findMany({
            where: { resource_id: f.current.id, event_type: f.eventType },
          });
          expect(inserted).toHaveLength(1);
          expect(inserted[0]).toMatchObject({
            status: 'PENDING',
            payload: { metadata: f.metadata },
          });
          sawPending = true;
          conflict('Forced business rollback after Outbox insert');
        });
      }
    }
    const failing = createBusinessServices(new RollbackTransactions(orm), store);
    await expect(f.edit(failing)).rejects.toMatchObject({ status: 409 });
    expect(sawPending).toBe(true);
    expect(await resourceSnapshot(resource, f.current.id)).toEqual(before);
    expect(await resourceEvents(f.current.id)).toEqual(events);
  },
);

test('PATCH de proyecto con slug duplicado revierte campos y no confirma eventos', async () => {
  const a = await project(owner),
    b = await project(owner);
  const before = await resourceSnapshot('project', a.id);
  const events = await resourceEvents(a.id);
  expect(
    (
      await owner.c.send('patch', '/api/projects/' + a.id, {
        name: 'Rejected rename',
        slug: b.slug,
      })
    ).status,
  ).toBe(409);
  expect(await resourceSnapshot('project', a.id)).toEqual(before);
  expect(await resourceEvents(a.id)).toEqual(events);
});

test('PATCH idénticos mantienen las restricciones de archivo, proyecto activo, versión usada e incidente resuelto', async () => {
  const p = await project(owner);
  const env = await ok(
    owner.c.send('post', `/api/projects/${p.id}/environments`, {
      name: 'Staging',
      code: 'STAGING',
    }),
    201,
  );
  await ok(owner.c.send('post', `/api/projects/${p.id}/archive`, {}));
  const incident = await ok(operator.c.send('post', '/api/incidents', incidentBody()), 201);
  await ok(
    operator.c.send('post', `/api/incidents/${incident.id}/resolve`, {
      resolutionNotes: 'Resolved with sufficient notes',
    }),
  );
  const requests = [
    {
      actor: owner,
      resource: 'project',
      id: p.id,
      path: '/api/projects/' + p.id,
      body: { name: p.name },
    },
    {
      actor: owner,
      resource: 'environment',
      id: env.id,
      path: `/api/projects/${p.id}/environments/${env.id}`,
      body: { name: env.name },
    },
    {
      actor: developer,
      resource: 'version',
      id: graph.version,
      path: '/api/versions/' + graph.version,
      body: { releaseNotes: null },
    },
    {
      actor: operator,
      resource: 'incident',
      id: incident.id,
      path: '/api/incidents/' + incident.id,
      body: { title: incident.title },
    },
  ] as const;
  for (const f of requests) {
    const before = await resourceSnapshot(f.resource, f.id);
    const events = await resourceEvents(f.id);
    expect((await f.actor.c.send('patch', f.path, f.body)).status).toBe(409);
    expect(await resourceSnapshot(f.resource, f.id)).toEqual(before);
    expect(await resourceEvents(f.id)).toEqual(events);
  }
});

test('PATCH de rol idéntico conserva Outbox; un cambio registra los roles anterior y nuevo', async () => {
  const a = await register(),
    d = await invite(a, 'DEVELOPER');
  const path = `/api/members/${memberId(d)}/role`;
  const events = await resourceEvents(memberId(d));
  await ok(a.c.send('patch', path, { role: 'DEVELOPER' }));
  expect(await resourceEvents(memberId(d))).toEqual(events);
  await ok(a.c.send('patch', path, { role: 'AUDITOR' }));
  const updated = await resourceEvents(memberId(d));
  expect(updated).toHaveLength(events.length + 1);
  expect(updated.find((e) => !events.some((old) => old.id === e.id))).toMatchObject({
    status: 'PENDING',
    event_type: 'membership.role',
    payload: {
      metadata: {
        previousRole: 'DEVELOPER',
        role: 'AUDITOR',
        previousStatus: 'ACTIVE',
        status: 'ACTIVE',
      },
    },
  });
  await ok(a.c.send('patch', path, { role: 'AUDITOR' }));
  expect(await resourceEvents(memberId(d))).toEqual(updated);
});
