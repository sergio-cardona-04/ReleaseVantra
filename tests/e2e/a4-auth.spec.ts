import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import type { AuthProfile } from '@releasevantra/shared';

const origin = 'http://127.0.0.1:5173';
const password = 'Browser isolated passphrase 2026';
const unique = () => randomUUID().replaceAll('-', '');
const credentials = () => ({
  firstName: 'Browser',
  lastName: 'A4',
  email: 'browser-' + unique() + '@browser.example',
  password,
  confirmation: password,
});
const organization = () => ({
  name: 'Browser Org ' + unique().slice(0, 8),
  slug: 'browser-' + unique(),
  industry: 'Software',
  timezone: 'America/Mexico_City',
  plan: 'BUSINESS',
});
async function post(api: APIRequestContext, path: string, data: object) {
  const csrf = await api.get(origin + '/api/auth/csrf');
  expect(csrf.status()).toBe(200);
  const body: unknown = await csrf.json();
  if (
    !body ||
    typeof body !== 'object' ||
    !('csrfToken' in body) ||
    typeof body.csrfToken !== 'string'
  )
    throw new Error('CSRF no disponible.');
  return api.post(origin + '/api' + path, {
    data,
    headers: { Origin: origin, 'X-CSRF-Token': body.csrfToken },
  });
}
async function register(api: APIRequestContext) {
  const person = credentials();
  const org = organization();
  const response = await post(api, '/auth/register', { person, organization: org });
  expect(response.status()).toBe(201);
  return { person, org, profile: (await response.json()) as AuthProfile };
}
async function fillPerson(page: Page, person: ReturnType<typeof credentials>) {
  await page.getByLabel('Nombre', { exact: true }).fill(person.firstName);
  await page.getByLabel('Apellidos', { exact: true }).fill(person.lastName);
  const email = page.getByLabel('Correo electrónico', { exact: true });
  if ((await email.getAttribute('readonly')) === null) await email.fill(person.email);
  await page.getByLabel('Contraseña', { exact: true }).fill(person.password);
  await page.getByLabel('Confirmar contraseña', { exact: true }).fill(person.confirmation);
}

test('A4: registro completo, perfil tras recargar, logout y sesión anterior rechazada', async ({
  page,
  request,
}) => {
  const person = credentials();
  const org = organization();
  await page.goto('/register');
  await fillPerson(page, person);
  await page.getByRole('button', { name: 'Continuar a organización' }).click();
  await page.getByLabel('Nombre de la empresa').fill(org.name);
  await page.getByLabel('Slug de la organización').fill(org.slug);
  await page.getByRole('button', { name: 'Continuar a planes' }).click();
  await page.getByRole('radio', { name: /Business/ }).check();
  await page.getByRole('button', { name: 'Crear cuenta y organización' }).click();
  await expect(page.getByRole('heading', { name: 'Cuenta y organización creadas' })).toBeVisible();
  await page.getByRole('link', { name: 'Ir a mi cuenta' }).click();
  await expect(page.getByText(person.email, { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByText(person.email, { exact: true })).toBeVisible();
  await expect(page.getByLabel('Organización activa')).toHaveValue(/.+/);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    password,
  );
  const cookies = await page.context().cookies();
  const session = cookies.find((cookie) => cookie.name === 'rv_session')!;
  expect(session.httpOnly).toBe(true);
  expect(session.sameSite).toBe('Lax');
  await page.getByRole('button', { name: 'Cerrar sesión' }).click();
  await expect(page).toHaveURL(/\/login$/);
  const old = await request.get(origin + '/api/auth/me', {
    headers: { Cookie: 'rv_session=' + session.value },
  });
  expect(old.status()).toBe(401);
});

test('A4: Laura inicia sesión y el servidor rechaza activar una organización ajena', async ({
  page,
}) => {
  if (!process.env.A4_E2E_PASSWORD)
    throw new Error('Ejecuta npm run test:e2e en su base temporal.');
  await page.goto('/login');
  await page.getByLabel('Correo electrónico').fill('laura.montes@astera.example');
  await page.getByLabel('Contraseña', { exact: true }).fill(process.env.A4_E2E_PASSWORD);
  await page.getByRole('button', { name: 'Iniciar sesión', exact: true }).click();
  await expect(page).toHaveURL(/\/account$/);
  const me = await page.request.get(origin + '/api/auth/me');
  const profile = (await me.json()) as AuthProfile;
  const astera = profile.organizations.find((org) => org.slug === 'org-astera')!;
  await page.getByLabel('Organización activa').selectOption(astera.id);
  await expect(page.getByText('Rol en esta organización:')).toContainText('ADMIN');
  const name = process.env.A3_TEST_DATABASE;
  const url = process.env.A3_TEST_ADMIN_URL;
  if (
    !name ||
    !/^releasevantra_test_[a-f0-9]{32}$/.test(name) ||
    !url ||
    new URL(url).pathname !== '/' + name
  )
    throw new Error('Base de prueba inválida.');
  const db = new Client({ connectionString: url });
  await db.connect();
  let faro: string;
  try {
    faro = (await db.query("SELECT id FROM organizations WHERE slug='org-faroware'")).rows[0].id;
  } finally {
    await db.end();
  }
  expect((await post(page.request, `/organizations/${faro!}/activate`, {})).status()).toBe(404);
  expect((await page.request.get(origin + '/api/organizations/' + faro!)).status()).toBe(404);
  await expect(page.getByLabel('Organización activa')).toHaveValue(astera.id);
});

test('A4: ADMIN invita por la interfaz y una cuenta nueva acepta una sola vez', async ({
  page,
  browser,
}) => {
  const owner = await register(page.request);
  const employee = credentials();
  await page.goto('/account');
  await expect(page.getByRole('heading', { name: 'Invitar a tu organización' })).toBeVisible();
  await page.getByLabel('Correo de la persona invitada').fill(employee.email);
  await page.getByLabel('Rol de la invitación').selectOption('AUDITOR');
  await page.getByRole('button', { name: 'Crear invitación', exact: true }).click();
  const link = page.getByLabel('Enlace de invitación');
  await expect(link).toHaveValue(/\/invite\/[A-Za-z0-9_-]{43}$/);
  const url = await link.inputValue();
  const context = await browser.newContext();
  const invited = await context.newPage();
  try {
    const response = await invited.goto(url);
    expect(response?.headers()['referrer-policy']).toBe('no-referrer');
    await invited.getByLabel('Tipo de cuenta').selectOption('new');
    await fillPerson(invited, employee);
    await invited.getByRole('button', { name: 'Aceptar invitación' }).click();
    await expect(invited).toHaveURL(/\/account$/);
    await expect(invited.getByText(employee.email, { exact: true })).toBeVisible();
    await expect(invited.getByText('Rol en esta organización:')).toContainText('AUDITOR');
    await expect(
      invited.getByRole('button', { name: 'Crear invitación', exact: true }),
    ).toHaveCount(0);
    expect(
      (
        await post(
          invited.request,
          `/organizations/${owner.profile.activeOrganization!.id}/invitations`,
          { email: credentials().email, role: 'ADMIN' },
        )
      ).status(),
    ).toBe(403);
    await invited.goto(url);
    await expect(
      invited.getByRole('heading', { name: 'Invitación caducada o inválida' }),
    ).toBeVisible();
  } finally {
    await context.close();
  }
});

test('A4: cuenta existente acepta invitación y cambia entre sus dos roles autorizados', async ({
  page,
  browser,
}) => {
  const employee = await register(page.request);
  const ownerContext = await browser.newContext();
  try {
    const owner = await register(ownerContext.request);
    const response = await post(
      ownerContext.request,
      `/organizations/${owner.profile.activeOrganization!.id}/invitations`,
      { email: employee.person.email, role: 'AUDITOR' },
    );
    expect(response.status()).toBe(201);
    const data = (await response.json()) as { invitationUrl: string };
    await page.goto(data.invitationUrl);
    await page.getByLabel('Contraseña', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Aceptar invitación' }).click();
    await expect(page).toHaveURL(/\/account$/);
    await expect(page.getByLabel('Organización activa')).toHaveValue(
      owner.profile.activeOrganization!.id,
    );
    await expect(page.getByText('Rol en esta organización:')).toContainText('AUDITOR');
    await page
      .getByLabel('Organización activa')
      .selectOption(employee.profile.activeOrganization!.id);
    await expect(page.getByText('Rol en esta organización:')).toContainText('ADMIN');
    await page.reload();
    await expect(page.getByLabel('Organización activa')).toHaveValue(
      employee.profile.activeOrganization!.id,
    );
  } finally {
    await ownerContext.close();
  }
});

test('A4: usuario autenticado crea otra organización con su ADMIN y plan inicial', async ({
  page,
}) => {
  await register(page.request);
  await page.goto('/account');
  const org = organization();
  await page.getByLabel('Nombre de la nueva organización').fill(org.name);
  await page.getByLabel('Slug de la nueva organización').fill(org.slug);
  await page.getByLabel('Plan simulado', { exact: true }).selectOption('TEAM');
  await page.getByRole('button', { name: 'Crear organización', exact: true }).click();
  await expect(page.getByLabel('Organización activa').locator('option:checked')).toContainText(
    org.name,
  );
  const response = await page.request.get(origin + '/api/auth/me');
  const data = (await response.json()) as AuthProfile;
  expect(data.organizations).toHaveLength(2);
  expect(data.activeOrganization?.role).toBe('ADMIN');
});

test('A4: la demostración no crea una sesión ni convierte su selector visual en permisos', async ({
  page,
}) => {
  await page.goto('/app');
  await page.getByLabel('Rol visual').selectOption('ADMIN');
  const response = await page.request.get(origin + '/api/auth/me');
  expect(response.status()).toBe(401);
  const create = await post(page.request, '/organizations/' + randomUUID() + '/invitations', {
    email: credentials().email,
    role: 'ADMIN',
  });
  expect(create.status()).toBe(401);
  expect(
    (await page.context().cookies()).filter((cookie) => cookie.name === 'rv_session'),
  ).toHaveLength(0);
});

test('A4: no hay alta parcial al recargar los datos de registro ni contraseña en storage', async ({
  page,
}) => {
  const person = credentials();
  await page.goto('/register');
  await fillPerson(page, person);
  await page.getByRole('button', { name: 'Continuar a organización' }).click();
  await expect(page.getByLabel('Nombre de la empresa')).toBeVisible();
  await page.reload();
  await expect(
    page.getByText('Completa primero los datos de tu cuenta.', { exact: false }),
  ).toBeVisible();
  expect((await page.request.get(origin + '/api/auth/me')).status()).toBe(401);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(
    password,
  );
});

test('A4: CSRF y origen hostil son rechazados con cookie real', async ({ page }) => {
  await register(page.request);
  const response = await page.request.post(origin + '/api/auth/logout', {
    data: {},
    headers: { Origin: 'https://evil.example', 'X-CSRF-Token': 'forged' },
  });
  expect(response.status()).toBe(403);
  expect((await page.request.get(origin + '/api/auth/me')).status()).toBe(200);
});
