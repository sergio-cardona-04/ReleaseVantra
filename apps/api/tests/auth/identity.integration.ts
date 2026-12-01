import { afterAll, beforeAll, expect, test } from 'vitest';
import request from 'supertest';
import { Pool } from 'pg';
import { randomBytes, randomUUID } from 'node:crypto';
import { verify } from '@node-rs/argon2';
import { createApp } from '../../src/app.js';
import { readAuthConfig } from '../../src/config/auth.js';
import { createDatabaseClient } from '../../src/infrastructure/database/client.js';
import { IdentityService } from '../../src/modules/identity/identity-service.js';
import { IdentityStore } from '../../src/modules/identity/identity-store.js';
import { RateLimiter } from '../../src/modules/identity/http-security.js';
import { tokenHash } from '../../src/modules/identity/tokens.js';
import { seedDatabase } from '../../prisma/seed-data.js';

const database = process.env.A3_TEST_DATABASE;
if (!database || !/^releasevantra_test_[a-f0-9]{32}$/.test(database))
  throw new Error('Usa test:auth, nunca una base existente.');
const checked = (key: string) => {
  const value = process.env[key];
  if (
    !value ||
    new URL(value).pathname !== '/' + database ||
    new URL(value).hostname !== '127.0.0.1'
  )
    throw new Error('Base de prueba no autorizada.');
  return value;
};
const admin = new Pool({ connectionString: checked('A3_TEST_ADMIN_URL') });
const normal = new Pool({ connectionString: checked('A3_TEST_APP_URL') });
const auth = new Pool({ connectionString: checked('A4_TEST_AUTH_URL') });
const orm = createDatabaseClient(checked('A3_TEST_APP_URL'), 1);
const seed = createDatabaseClient(checked('A3_TEST_ADMIN_URL'), 1);
const identity = new IdentityService(new IdentityStore(checked('A4_TEST_AUTH_URL')), orm);
const origin = 'http://127.0.0.1:5173';
const config = readAuthConfig({ NODE_ENV: 'test', AUTH_ORIGINS: origin });
const app = createApp({ identity, authConfig: config, limiter: new RateLimiter(Date.now, 1000) });
const demoPassword = randomBytes(32).toString('hex');
const password = 'A4 passphrase for isolated tests';
const unique = () => randomUUID().replaceAll('-', '');
const person = (email = 'user-' + unique() + '@auth.example') => ({
  firstName: 'A4',
  lastName: 'Integration',
  email,
  password,
  confirmation: password,
});
const organization = (plan = 'BUSINESS') => ({
  name: 'Isolated A4',
  slug: 'a4-' + unique(),
  industry: 'Software',
  timezone: 'America/Mexico_City',
  plan,
});
function client(target = app) {
  const agent = request.agent(target);
  return {
    agent,
    post: async (path: string, body: object) => {
      const csrf = await agent.get('/api/auth/csrf').expect(200);
      return agent
        .post(path)
        .set('Origin', origin)
        .set('X-CSRF-Token', String(csrf.body.csrfToken))
        .send(body);
    },
  };
}
async function register(plan = 'BUSINESS') {
  const c = client();
  const data = person();
  const org = organization(plan);
  const response = await c.post('/api/auth/register', { person: data, organization: org });
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return { c, data, org, profile: response.body, response };
}
beforeAll(async () => {
  await seedDatabase(seed, demoPassword);
});
afterAll(async () => {
  await identity.close();
  await seed.$disconnect();
  await normal.end();
  await auth.end();
  await admin.end();
});

test('registro atómico crea ADMIN, suscripción y hash Argon2id, sin secretos ni verificación inventada', async () => {
  const { c, data, profile, response } = await register();
  expect(profile.activeOrganization.role).toBe('ADMIN');
  expect(profile.user.emailVerified).toBe(false);
  const row = (await admin.query('SELECT * FROM users WHERE id=$1', [profile.user.id])).rows[0];
  expect(await verify(row.password_hash, password)).toBe(true);
  expect(row.password_hash).toMatch(/^\$argon2id\$/);
  expect(row.email_verified_at).toBeNull();
  expect(
    (
      await admin.query('SELECT count(*) FROM memberships WHERE organization_id=$1 AND role=$2', [
        profile.activeOrganization.id,
        'ADMIN',
      ])
    ).rows[0].count,
  ).toBe('1');
  expect(
    (
      await admin.query(
        'SELECT p.code FROM subscriptions s JOIN plans p ON p.id=s.plan_id WHERE s.organization_id=$1',
        [profile.activeOrganization.id],
      )
    ).rows[0].code,
  ).toBe('BUSINESS');
  expect(JSON.stringify(profile)).not.toContain(password);
  expect(JSON.stringify(profile)).not.toContain('password_hash');
  expect(JSON.stringify(response.headers['set-cookie'])).toContain('HttpOnly');
  expect(JSON.stringify(response.headers['set-cookie'])).toContain('SameSite=Lax');
  expect((await c.agent.get('/api/auth/me')).body.user.email).toBe(data.email);
});

test('login real, token opaco solo hash en SQL, sesión persistente y logout revoca reutilización', async () => {
  const { data } = await register();
  const c = client();
  const response = await c.post('/api/auth/login', {
    email: ' ' + data.email.toUpperCase() + ' ',
    password,
  });
  expect(response.status, JSON.stringify(response.body)).toBe(200);
  expect(response.body.activeOrganization).toBeNull();
  const cookie = (response.headers['set-cookie'] as unknown as string[])
    .find((value) => value.startsWith('rv_session='))!
    .split(';')[0]!;
  const token = cookie.slice('rv_session='.length);
  expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  const row = (
    await admin.query('SELECT * FROM sessions WHERE session_token_hash=$1', [tokenHash(token)])
  ).rows[0];
  expect(row).toBeDefined();
  expect(JSON.stringify(row)).not.toContain(token);
  await request(app).get('/api/auth/me').set('Cookie', cookie).expect(200);
  expect((await c.post('/api/auth/logout', {})).status).toBe(204);
  await request(app).get('/api/auth/me').set('Cookie', cookie).expect(401);
  expect(
    (await admin.query('SELECT revoked_at FROM sessions WHERE id=$1', [row.id])).rows[0].revoked_at,
  ).not.toBeNull();
});

test('ADMIN genera invitación de un uso y cuenta nueva obtiene el rol del servidor', async () => {
  const { c, profile } = await register();
  const employee = person();
  const issued = await c.post(`/api/organizations/${profile.activeOrganization.id}/invitations`, {
    email: employee.email,
    role: 'AUDITOR',
  });
  expect(issued.status, JSON.stringify(issued.body)).toBe(201);
  const token = new URL(issued.body.invitationUrl).pathname.split('/').at(-1)!;
  expect(
    (
      await admin.query('SELECT invitation_token_hash FROM organization_invitations WHERE id=$1', [
        issued.body.invitation.id,
      ])
    ).rows[0].invitation_token_hash,
  ).toBe(tokenHash(token));
  const invited = client();
  expect((await invited.post('/api/invitations/preview', { token })).status).toBe(200);
  const accepted = await invited.post('/api/invitations/accept', { token, person: employee });
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
  expect(accepted.body.activeOrganization.role).toBe('AUDITOR');
  expect((await invited.post('/api/invitations/accept', { token })).status).toBe(404);
  expect(
    (
      await invited.post(`/api/organizations/${profile.activeOrganization.id}/invitations`, {
        email: person().email,
        role: 'ADMIN',
      })
    ).status,
  ).toBe(403);
});

function cookieOf(response: { headers: Record<string, unknown> }) {
  const values = response.headers['set-cookie'];
  if (!Array.isArray(values)) throw new Error('No hay cookie de sesión.');
  return String(values.find((value) => String(value).startsWith('rv_session='))).split(';')[0]!;
}
async function issue(
  owner: Awaited<ReturnType<typeof register>>,
  email = person().email,
  role = 'DEVELOPER',
) {
  const response = await owner.c.post(
    `/api/organizations/${owner.profile.activeOrganization.id}/invitations`,
    { email, role },
  );
  expect(response.status, JSON.stringify(response.body)).toBe(201);
  return {
    id: String(response.body.invitation.id),
    token: new URL(response.body.invitationUrl).pathname.split('/').at(-1)!,
    email,
  };
}

test('correo duplicado y slug duplicado no dejan registros parciales', async () => {
  const registered = await register();
  const uncommittedOrganization = organization();
  const duplicateEmail = await client().post('/api/auth/register', {
    person: registered.data,
    organization: uncommittedOrganization,
  });
  expect(duplicateEmail.status).toBe(409);
  expect(
    (
      await admin.query('SELECT id FROM organizations WHERE slug=$1', [
        uncommittedOrganization.slug,
      ])
    ).rowCount,
  ).toBe(0);
  const candidate = person();
  const conflicting = { ...organization(), slug: registered.org.slug };
  const response = await client().post('/api/auth/register', {
    person: candidate,
    organization: conflicting,
  });
  expect(response.status).toBe(409);
  expect(
    (await admin.query('SELECT id FROM users WHERE email=$1', [candidate.email])).rowCount,
  ).toBe(0);
  expect(
    (
      await admin.query('SELECT id FROM organizations WHERE name=$1 AND slug<>$2', [
        conflicting.name,
        conflicting.slug,
      ])
    ).rowCount,
  ).toBeGreaterThanOrEqual(1);
  expect(JSON.stringify(response.body)).not.toMatch(/constraint|INSERT|password_hash|23505/);
});

test('plan inactivo provoca rollback de toda el alta y plan inexistente se rechaza', async () => {
  const data = person();
  await admin.query("UPDATE plans SET is_active=false WHERE code='ENTERPRISE'");
  try {
    const response = await client().post('/api/auth/register', {
      person: data,
      organization: organization('ENTERPRISE'),
    });
    expect(response.status).toBe(422);
    expect((await admin.query('SELECT id FROM users WHERE email=$1', [data.email])).rowCount).toBe(
      0,
    );
  } finally {
    await admin.query("UPDATE plans SET is_active=true WHERE code='ENTERPRISE'");
  }
  expect(
    (
      await client().post('/api/auth/register', {
        person: person(),
        organization: organization('INVALID'),
      })
    ).status,
  ).toBe(422);
});

for (const invalid of ['short', 'x'.repeat(129)])
  test(`registro rechaza contraseña con longitud ${invalid.length}`, async () => {
    const data = { ...person(), password: invalid, confirmation: invalid };
    expect(
      (await client().post('/api/auth/register', { person: data, organization: organization() }))
        .status,
    ).toBe(422);
    expect((await admin.query('SELECT id FROM users WHERE email=$1', [data.email])).rowCount).toBe(
      0,
    );
  });

test('cliente no puede eliminar ni reemplazar el ADMIN inicial del onboarding', async () => {
  const data = person();
  expect(
    (
      await client().post('/api/auth/register', {
        person: { ...data, role: 'AUDITOR' },
        organization: organization(),
      })
    ).status,
  ).toBe(422);
  expect((await admin.query('SELECT id FROM users WHERE email=$1', [data.email])).rowCount).toBe(0);
});

test('credenciales erróneas y usuario inexistente tienen el mismo error', async () => {
  const { data } = await register();
  const wrong = await client().post('/api/auth/login', {
    email: data.email,
    password: 'wrong password value',
  });
  const missing = await client().post('/api/auth/login', {
    email: person().email,
    password: 'wrong password value',
  });
  expect(wrong.status).toBe(401);
  expect(missing.status).toBe(401);
  expect(wrong.body).toEqual(missing.body);
});

for (const status of ['SUSPENDED', 'DISABLED'])
  test(`usuario ${status} pierde sesión y no puede iniciar otra`, async () => {
    const current = await register();
    await admin.query('UPDATE users SET status=$1 WHERE id=$2', [status, current.profile.user.id]);
    await current.c.agent.get('/api/auth/me').expect(401);
    const failed = await client().post('/api/auth/login', { email: current.data.email, password });
    expect(failed.status).toBe(401);
    expect(failed.body.error.code).toBe('INVALID_CREDENTIALS');
  });

for (const expiry of ['absolute', 'idle', 'cap'])
  test(`caducidad de sesión ${expiry} es comprobada en PostgreSQL`, async () => {
    const current = await register();
    const hash = tokenHash(cookieOf(current.response).slice('rv_session='.length));
    const statement =
      expiry === 'absolute'
        ? "expires_at=now()-interval '1 second'"
        : expiry === 'idle'
          ? "last_seen_at=now()-interval '9 hours'"
          : "created_at=now()-interval '8 days',expires_at=now()+interval '1 day'";
    await admin.query(`UPDATE sessions SET ${statement} WHERE session_token_hash=$1`, [hash]);
    await current.c.agent.get('/api/auth/me').expect(401);
  });

test('sin cookie, cookie inválida o manipulada no existe identidad autenticada', async () => {
  await request(app).get('/api/auth/me').expect(401);
  await request(app).get('/api/auth/me').set('Cookie', 'rv_session=not-a-token').expect(401);
  const current = await register();
  const cookie = cookieOf(current.response);
  const token = cookie.slice('rv_session='.length);
  await request(app)
    .get('/api/auth/me')
    .set('Cookie', 'rv_session=' + (token.startsWith('a') ? 'b' : 'a') + token.slice(1))
    .expect(401);
});

test('Laura accede a Astera, no a FaroWare, y headers/body no conceden organizaciones', async () => {
  const laura = client();
  const login = await laura.post('/api/auth/login', {
    email: 'laura.montes@astera.example',
    password: demoPassword,
  });
  expect(login.status).toBe(200);
  expect(login.body.organizations).toHaveLength(1);
  const astera = login.body.organizations[0].id;
  const faro = (await admin.query("SELECT id FROM organizations WHERE slug='org-faroware'")).rows[0]
    .id;
  expect((await laura.post(`/api/organizations/${astera}/activate`, {})).status).toBe(200);
  await laura.agent.get('/api/organizations/' + astera).expect(200);
  expect((await laura.post(`/api/organizations/${faro}/activate`, {})).status).toBe(404);
  await laura.agent
    .get('/api/organizations/' + faro)
    .set('X-Organization-Id', faro)
    .set('X-Role', 'ADMIN')
    .expect(404);
  expect(
    (
      await laura.post(`/api/organizations/${faro}/invitations`, {
        email: person().email,
        role: 'ADMIN',
      })
    ).status,
  ).toBe(404);
});

test('sesión sin organización activa no lee recursos empresariales', async () => {
  const existing = await register();
  const c = client();
  await c.post('/api/auth/login', { email: existing.data.email, password });
  await c.agent.get('/api/organizations/' + existing.profile.activeOrganization.id).expect(403);
});

test('revocación de membresía invalida contexto en la siguiente petición', async () => {
  const current = await register();
  await admin.query(
    "UPDATE memberships SET status='REVOKED' WHERE organization_id=$1 AND user_id=$2",
    [current.profile.activeOrganization.id, current.profile.user.id],
  );
  const me = await current.c.agent.get('/api/auth/me').expect(200);
  expect(me.body.activeOrganization).toBeNull();
  await current.c.agent
    .get('/api/organizations/' + current.profile.activeOrganization.id)
    .expect(403);
  expect(
    (
      await current.c.post(
        `/api/organizations/${current.profile.activeOrganization.id}/activate`,
        {},
      )
    ).status,
  ).toBe(404);
});

test('organización suspendida deja de autorizar acceso y selección', async () => {
  const current = await register();
  await admin.query("UPDATE organizations SET status='SUSPENDED' WHERE id=$1", [
    current.profile.activeOrganization.id,
  ]);
  await current.c.agent
    .get('/api/organizations/' + current.profile.activeOrganization.id)
    .expect(403);
  expect(
    (
      await current.c.post(
        `/api/organizations/${current.profile.activeOrganization.id}/activate`,
        {},
      )
    ).status,
  ).toBe(404);
});

for (const [local, role] of [
  ['laura.montes', 'ADMIN'],
  ['diego.rios', 'DEVELOPER'],
  ['ana.serrano', 'APPROVER'],
  ['nora.campos', 'OPERATOR'],
  ['elena.paredes', 'AUDITOR'],
] as const)
  test(`RBAC ${role}: lectura propia permitida e invitaciones solo ADMIN`, async () => {
    const c = client();
    const login = await c.post('/api/auth/login', {
      email: local + '@astera.example',
      password: demoPassword,
    });
    expect(login.status).toBe(200);
    const org = login.body.organizations[0].id;
    const activated = await c.post(`/api/organizations/${org}/activate`, {});
    expect(activated.body.activeOrganization.role).toBe(role);
    await c.agent.get('/api/organizations/' + org).expect(200);
    const response = await c.post(`/api/organizations/${org}/invitations`, {
      email: person().email,
      role: 'ADMIN',
      ...(role !== 'ADMIN' ? { actorRole: 'ADMIN' } : {}),
    });
    expect(response.status).toBe(role === 'ADMIN' ? 201 : 403);
    expect((await c.agent.get('/api/auth/me')).body.activeOrganization.role).toBe(role);
  });

test('rol vigente se obtiene nuevamente y no se conserva el privilegio de login', async () => {
  const current = await register();
  await admin.query("UPDATE memberships SET role='AUDITOR' WHERE id=$1", [
    current.profile.activeOrganization.membershipId,
  ]);
  expect(
    (
      await current.c.post(
        `/api/organizations/${current.profile.activeOrganization.id}/invitations`,
        { email: person().email, role: 'ADMIN' },
      )
    ).status,
  ).toBe(403);
  expect((await current.c.agent.get('/api/auth/me')).body.activeOrganization.role).toBe('AUDITOR');
  expect(
    (
      await current.c.post(`/api/organizations/${current.profile.activeOrganization.id}/activate`, {
        role: 'ADMIN',
      })
    ).status,
  ).toBe(422);
});

test('tokens de invitación vencidos y revocados no se aceptan ni se previsualizan', async () => {
  const owner = await register();
  for (const status of ['EXPIRED', 'REVOKED']) {
    const invitation = await issue(owner);
    if (status === 'EXPIRED')
      await admin.query(
        "UPDATE organization_invitations SET created_at=now()-interval '3 days',expires_at=now()-interval '1 minute' WHERE id=$1",
        [invitation.id],
      );
    else
      await admin.query("UPDATE organization_invitations SET status='REVOKED' WHERE id=$1", [
        invitation.id,
      ]);
    const c = client();
    expect((await c.post('/api/invitations/preview', { token: invitation.token })).status).toBe(
      404,
    );
    expect(
      (
        await c.post('/api/invitations/accept', {
          token: invitation.token,
          person: person(invitation.email),
        })
      ).status,
    ).toBe(404);
  }
});

test('token inválido y correo incompatible se rechazan sin consumir la invitación', async () => {
  const owner = await register();
  const invitation = await issue(owner);
  expect(
    (
      await client().post('/api/invitations/preview', {
        token: randomBytes(32).toString('base64url'),
      })
    ).status,
  ).toBe(404);
  expect(
    (await client().post('/api/invitations/accept', { token: invitation.token, person: person() }))
      .status,
  ).toBe(422);
  expect(
    (await admin.query('SELECT status FROM organization_invitations WHERE id=$1', [invitation.id]))
      .rows[0].status,
  ).toBe('PENDING');
});

test('una invitación no permite apropiarse de una cuenta existente y conserva roles por organización', async () => {
  const employee = await register();
  const owner = await register();
  const invitation = await issue(owner, employee.data.email, 'AUDITOR');
  const anonymous = client();
  expect(
    (
      await anonymous.post('/api/invitations/accept', {
        token: invitation.token,
        person: {
          ...employee.data,
          password: 'Trying to replace password',
          confirmation: 'Trying to replace password',
        },
      })
    ).status,
  ).toBe(401);
  const wrong = await owner.c.post('/api/invitations/accept', { token: invitation.token });
  expect(wrong.status).toBe(403);
  const oldCookie = cookieOf(employee.response);
  const accepted = await employee.c.post('/api/invitations/accept', { token: invitation.token });
  expect(accepted.status, JSON.stringify(accepted.body)).toBe(201);
  expect(accepted.body.activeOrganization.role).toBe('AUDITOR');
  expect(accepted.body.organizations).toHaveLength(2);
  await request(app).get('/api/auth/me').set('Cookie', oldCookie).expect(401);
  const switched = await employee.c.post(
    `/api/organizations/${employee.profile.activeOrganization.id}/activate`,
    {},
  );
  expect(switched.status).toBe(200);
  expect(switched.body.activeOrganization.role).toBe('ADMIN');
  const login = await client().post('/api/auth/login', { email: employee.data.email, password });
  expect(login.status).toBe(200);
});

test('invitaciones duplicadas o para membresía existente no crean plazas adicionales', async () => {
  const owner = await register();
  const invite = await issue(owner);
  expect(
    (
      await owner.c.post(`/api/organizations/${owner.profile.activeOrganization.id}/invitations`, {
        email: invite.email,
        role: 'DEVELOPER',
      })
    ).status,
  ).toBe(409);
  expect(
    (
      await owner.c.post(`/api/organizations/${owner.profile.activeOrganization.id}/invitations`, {
        email: owner.data.email,
        role: 'AUDITOR',
      })
    ).status,
  ).toBe(409);
});

test('Team reserva plazas pendientes y dos invitaciones concurrentes no exceden cinco', async () => {
  const owner = await register('TEAM');
  for (let i = 0; i < 3; i++) await issue(owner);
  const path = `/api/organizations/${owner.profile.activeOrganization.id}/invitations`;
  const results = await Promise.all([
    owner.c.post(path, { email: person().email, role: 'DEVELOPER' }),
    owner.c.post(path, { email: person().email, role: 'AUDITOR' }),
  ]);
  expect(results.map((result) => result.status).sort()).toEqual([201, 409]);
  const occupied = await admin.query(
    "SELECT (SELECT count(*) FROM memberships WHERE organization_id=$1 AND status='ACTIVE')+(SELECT count(*) FROM organization_invitations WHERE organization_id=$1 AND status='PENDING') AS seats",
    [owner.profile.activeOrganization.id],
  );
  expect(occupied.rows[0].seats).toBe('5');
});

test('aceptaciones simultáneas consumen una sola invitación y una sola plaza', async () => {
  const owner = await register('TEAM');
  const invitedPerson = person();
  const invitation = await issue(owner, invitedPerson.email);
  const results = await Promise.all([
    client().post('/api/invitations/accept', { token: invitation.token, person: invitedPerson }),
    client().post('/api/invitations/accept', { token: invitation.token, person: invitedPerson }),
  ]);
  expect(results.map((response) => response.status).sort()).toEqual([201, 404]);
  expect(
    (await admin.query('SELECT count(*) FROM users WHERE email=$1', [invitedPerson.email])).rows[0]
      .count,
  ).toBe('1');
  expect(
    (
      await admin.query(
        'SELECT count(*) FROM memberships m JOIN users u ON u.id=m.user_id WHERE u.email=$1 AND m.organization_id=$2',
        [invitedPerson.email, owner.profile.activeOrganization.id],
      )
    ).rows[0].count,
  ).toBe('1');
});

test('plazas expiradas se liberan; aceptación respeta una cuota reducida entre emisión y consumo', async () => {
  const owner = await register('TEAM');
  const invitation = await issue(owner);
  await admin.query(
    "UPDATE organization_invitations SET created_at=now()-interval '3 days',expires_at=now()-interval '1 minute' WHERE id=$1",
    [invitation.id],
  );
  const replacement = await issue(owner, invitation.email);
  expect(replacement.id).not.toBe(invitation.id);
  await admin.query("UPDATE plans SET max_users=1 WHERE code='TEAM'");
  try {
    expect(
      (
        await client().post('/api/invitations/accept', {
          token: replacement.token,
          person: person(replacement.email),
        })
      ).status,
    ).toBe(409);
    expect(
      (await admin.query('SELECT id FROM users WHERE email=$1', [replacement.email])).rowCount,
    ).toBe(0);
  } finally {
    await admin.query("UPDATE plans SET max_users=5 WHERE code='TEAM'");
  }
});

test('Enterprise conserva cuota comercial NULL al emitir invitaciones', async () => {
  const owner = await register('ENTERPRISE');
  await issue(owner);
  expect(
    (await admin.query("SELECT max_users FROM plans WHERE code='ENTERPRISE'")).rows[0].max_users,
  ).toBeNull();
});

test('origen y CSRF se exigen también en login y registro anónimos', async () => {
  const c = client();
  const csrf = await c.agent.get('/api/auth/csrf');
  const token = String(csrf.body.csrfToken);
  await c.agent
    .post('/api/auth/login')
    .set('Origin', origin)
    .send({ email: person().email, password })
    .expect(403);
  await c.agent
    .post('/api/auth/login')
    .set('Origin', 'https://evil.example')
    .set('X-CSRF-Token', token)
    .send({ email: person().email, password })
    .expect(403);
  await c.agent
    .post('/api/auth/register')
    .set('X-CSRF-Token', token)
    .send({ person: person(), organization: organization() })
    .expect(403);
});

test('token CSRF previo al login no autoriza escrituras de la sesión nueva', async () => {
  const registered = await register();
  const c = client();
  const old = await c.agent.get('/api/auth/csrf');
  expect((await c.post('/api/auth/login', { email: registered.data.email, password })).status).toBe(
    200,
  );
  await c.agent
    .post('/api/auth/logout')
    .set('Origin', origin)
    .set('X-CSRF-Token', String(old.body.csrfToken))
    .send({})
    .expect(403);
  await c.agent.get('/api/auth/me').expect(200);
});

test('JSON malformado, tipo y tamaño inválidos no exponen el cuerpo sensible', async () => {
  const c = client();
  const csrf = await c.agent.get('/api/auth/csrf');
  const headers = { Origin: origin, 'X-CSRF-Token': String(csrf.body.csrfToken) };
  const malformed = await c.agent
    .post('/api/auth/login')
    .set(headers)
    .set('Content-Type', 'application/json')
    .send('{"password":"private-value",')
    .expect(400);
  expect(JSON.stringify(malformed.body)).not.toContain('private-value');
  await c.agent
    .post('/api/auth/login')
    .set(headers)
    .set('Content-Type', 'text/plain')
    .send('private-value')
    .expect(415);
  await c.agent
    .post('/api/auth/login')
    .set(headers)
    .send({ password: 'x'.repeat(18000) })
    .expect(413);
});

test('rate limiting corta intentos repetidos de login sin bloquear salud', async () => {
  const limited = client(createApp({ identity, authConfig: config }));
  let status = 0;
  const email = person().email;
  for (let i = 0; i < 11; i++)
    status = (await limited.post('/api/auth/login', { email, password: 'wrong password' })).status;
  expect(status).toBe(429);
  await limited.agent.get('/api/health').expect(200);
});

test('cookies de producción usan __Host-, Secure, HttpOnly y sin Domain; proxy no es confiable por defecto', async () => {
  const secureOrigin = 'https://releasevantra.example';
  const strict = createApp({
    identity,
    authConfig: readAuthConfig({ NODE_ENV: 'production', AUTH_ORIGINS: secureOrigin }),
  });
  await request(strict).get('/api/auth/csrf').set('X-Forwarded-Proto', 'https').expect(400);
  const trusted = createApp({
    identity,
    authConfig: readAuthConfig({
      NODE_ENV: 'production',
      AUTH_ORIGINS: secureOrigin,
      AUTH_TRUST_PROXY: 'loopback',
    }),
  });
  const csrf = await request(trusted)
    .get('/api/auth/csrf')
    .set('X-Forwarded-Proto', 'https')
    .expect(200);
  const cookies = csrf.headers['set-cookie'] as unknown as string[];
  const cookie = cookies[0]!.split(';')[0]!;
  const response = await request(trusted)
    .post('/api/auth/login')
    .set('X-Forwarded-Proto', 'https')
    .set('Origin', secureOrigin)
    .set('Cookie', cookie)
    .set('X-CSRF-Token', String(csrf.body.csrfToken))
    .send({ email: 'laura.montes@astera.example', password: demoPassword })
    .expect(200);
  const flags = JSON.stringify(response.headers['set-cookie']);
  expect(flags).toContain('__Host-rv_session');
  expect(flags).toContain('Secure');
  expect(flags).toContain('HttpOnly');
  expect(flags).toContain('Path=/');
  expect(flags).not.toContain('Domain=');
  expect(response.headers['referrer-policy']).toBe('no-referrer');
});

test('roles SQL HTTP no leen identidades arbitrarias, ejecutan helpers ni tienen BYPASSRLS o DDL', async () => {
  for (const pool of [normal, auth]) {
    await expect(pool.query('SELECT * FROM users')).rejects.toMatchObject({ code: '42501' });
    await expect(pool.query('SELECT * FROM sessions')).rejects.toMatchObject({ code: '42501' });
    await expect(pool.query('SET ROLE releasevantra_identity_owner')).rejects.toMatchObject({
      code: '42501',
    });
    await expect(pool.query('CREATE TABLE public.forbidden_a4(id int)')).rejects.toMatchObject({
      code: '42501',
    });
    expect(
      (await pool.query('SELECT rolsuper,rolbypassrls FROM pg_roles WHERE rolname=current_user'))
        .rows[0],
    ).toEqual({ rolsuper: false, rolbypassrls: false });
  }
  for (const table of ['organizations', 'memberships', 'subscriptions', 'organization_invitations'])
    await expect(normal.query(`DELETE FROM ${table} WHERE false`)).rejects.toMatchObject({
      code: '42501',
    });
  expect(
    (
      await admin.query(
        "SELECT rolcanlogin,rolsuper,rolbypassrls FROM pg_roles WHERE rolname='releasevantra_identity_owner'",
      )
    ).rows[0],
  ).toEqual({ rolcanlogin: false, rolsuper: false, rolbypassrls: false });
  await expect(auth.query('SELECT identity._session($1)', ['a'.repeat(64)])).rejects.toMatchObject({
    code: '42501',
  });
  await expect(normal.query('SELECT identity.profile($1)', ['a'.repeat(64)])).rejects.toMatchObject(
    { code: '42501' },
  );
  expect(
    (await auth.query('SELECT * FROM identity.credentials($1)', ["x' OR 1=1 --"])).rows,
  ).toHaveLength(0);
});

test('usuario autenticado crea otra organización sin duplicar su cuenta y revierte un slug conflictivo', async () => {
  const current = await register();
  const org = organization('TEAM');
  const response = await current.c.post('/api/organizations', org);
  expect(response.status).toBe(201);
  expect(response.body.user.id).toBe(current.profile.user.id);
  expect(response.body.organizations).toHaveLength(2);
  expect(response.body.activeOrganization.role).toBe('ADMIN');
  expect(
    (await current.c.post('/api/organizations', { ...org, name: 'Duplicate organization' })).status,
  ).toBe(409);
  const me = await current.c.agent.get('/api/auth/me');
  expect(me.body.organizations).toHaveLength(2);
  expect(me.body.activeOrganization.id).toBe(response.body.activeOrganization.id);
  expect(
    (await admin.query('SELECT count(*) FROM users WHERE email=$1', [current.data.email])).rows[0]
      .count,
  ).toBe('1');
});

test('membresía aparecida después de emitir invitación se rechaza sin duplicar ni consumir token', async () => {
  const owner = await register();
  const employee = await register();
  const invitation = await issue(owner, employee.data.email, 'APPROVER');
  await admin.query(
    "INSERT INTO memberships(id,organization_id,user_id,role,status,joined_at) VALUES($1,$2,$3,'AUDITOR','ACTIVE',now())",
    [randomUUID(), owner.profile.activeOrganization.id, employee.profile.user.id],
  );
  expect(
    (await employee.c.post('/api/invitations/accept', { token: invitation.token })).status,
  ).toBe(409);
  expect(
    (await admin.query('SELECT status FROM organization_invitations WHERE id=$1', [invitation.id]))
      .rows[0].status,
  ).toBe('PENDING');
  expect(
    (
      await admin.query('SELECT role FROM memberships WHERE organization_id=$1 AND user_id=$2', [
        owner.profile.activeOrganization.id,
        employee.profile.user.id,
      ])
    ).rows[0].role,
  ).toBe('AUDITOR');
});

test('receptor no puede sustituir el rol autorizado por ADMIN en el cuerpo de aceptación', async () => {
  const owner = await register();
  const data = person();
  const invitation = await issue(owner, data.email, 'AUDITOR');
  const c = client();
  expect(
    (
      await c.post('/api/invitations/accept', {
        token: invitation.token,
        person: data,
        role: 'ADMIN',
      })
    ).status,
  ).toBe(422);
  const accepted = await c.post('/api/invitations/accept', {
    token: invitation.token,
    person: data,
  });
  expect(accepted.status).toBe(201);
  expect(accepted.body.activeOrganization.role).toBe('AUDITOR');
});

test('GET no cierra sesiones, proyectos A5 validan entradas y recuperación sigue ausente', async () => {
  const current = await register();
  await current.c.agent.get('/api/auth/logout').expect(404);
  await current.c.agent.get('/api/auth/me').expect(200);
  expect((await current.c.post('/api/projects', {})).status).toBe(422);
  expect((await current.c.post('/api/deployment-requests', {})).status).toBe(403);
  for (const path of ['/auth/forgot-password'])
    expect((await current.c.post('/api' + path, {})).status).toBe(404);
});

test('HTTP usa RLS y los contextos de identidad/organización no contaminan conexiones del pool', async () => {
  const first = await register();
  const second = await register();
  const results = await Promise.all([
    first.c.agent.get('/api/organizations/' + first.profile.activeOrganization.id),
    second.c.agent.get('/api/organizations/' + second.profile.activeOrganization.id),
  ]);
  expect(results.map((response) => response.body.organization.id)).toEqual([
    first.profile.activeOrganization.id,
    second.profile.activeOrganization.id,
  ]);
  expect(await orm.organizations.count()).toBe(0);
  const connection = await auth.connect();
  try {
    const hash = tokenHash(cookieOf(first.response).slice('rv_session='.length));
    await connection.query('SELECT identity.profile($1)', [hash]);
    const context = (
      await connection.query(
        "SELECT current_setting('app.identity_user_id',true) AS person,current_setting('app.organization_id',true) AS organization",
      )
    ).rows[0];
    expect(Boolean(context.person)).toBe(false);
    expect(Boolean(context.organization)).toBe(false);
  } finally {
    connection.release();
  }
});
