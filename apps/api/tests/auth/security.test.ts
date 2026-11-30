import { expect, test } from 'vitest';
import { e2eRateScale, readAuthConfig, requireHttpDatabaseUrl } from '../../src/config/auth.js';
import { RateLimiter } from '../../src/modules/identity/http-security.js';
import { csrfFor, equalToken, randomToken, tokenHash } from '../../src/modules/identity/tokens.js';
import { can } from '../../src/modules/identity/rbac.js';
import type { MembershipRole } from '@releasevantra/shared';

test('producción exige origen HTTPS explícito y cookies Secure', () => {
  expect(() =>
    readAuthConfig({ AUTH_ORIGINS: 'https://app.example', AUTH_COOKIE_SECURE: 'false' }),
  ).toThrow();
  expect(() =>
    readAuthConfig({ AUTH_ORIGINS: 'https://app.example,http://127.0.0.1:5173' }),
  ).toThrow();
  expect(() => readAuthConfig({ NODE_ENV: 'production' })).toThrow('AUTH_ORIGINS');
  expect(() =>
    readAuthConfig({ NODE_ENV: 'production', AUTH_ORIGINS: 'http://127.0.0.1:5173' }),
  ).toThrow();
  expect(() =>
    readAuthConfig({
      NODE_ENV: 'production',
      AUTH_ORIGINS: 'https://app.example',
      AUTH_COOKIE_SECURE: 'false',
    }),
  ).toThrow();
  expect(
    readAuthConfig({ NODE_ENV: 'production', AUTH_ORIGINS: 'https://app.example' }).secureCookies,
  ).toBe(true);
});
test('HTTP sin Secure solo se admite en loopback fuera de producción', () => {
  expect(readAuthConfig({ AUTH_ORIGINS: 'http://localhost:5173' }).secureCookies).toBe(false);
  expect(() => readAuthConfig({ AUTH_ORIGINS: 'http://public.example' })).toThrow();
  expect(() => readAuthConfig({ AUTH_ORIGINS: 'https://app.example/path' })).toThrow();
});
test('duración de sesión y confianza en proxy tienen límites explícitos', () => {
  expect(() => readAuthConfig({ AUTH_SESSION_SECONDS: '604801' })).toThrow();
  expect(() => readAuthConfig({ AUTH_SESSION_SECONDS: '0' })).toThrow();
  expect(() => readAuthConfig({ AUTH_TRUST_PROXY: 'true' })).toThrow();
  expect(readAuthConfig({}).trustProxy).toBe(false);
});
test('conexiones HTTP rechazan credenciales administrativas sin imprimir secretos', () => {
  const secret = 'private-not-for-output';
  expect(() =>
    requireHttpDatabaseUrl(
      `postgresql://releasevantra_admin:${secret}@127.0.0.1/db`,
      'releasevantra_auth',
    ),
  ).toThrow('releasevantra_auth');
  try {
    requireHttpDatabaseUrl(
      `postgresql://releasevantra_migrator:${secret}@127.0.0.1/db`,
      'releasevantra_app',
    );
  } catch (error) {
    expect(String(error)).not.toContain(secret);
  }
});
test('CSRF queda vinculado al token y tokens opacos no son sus hashes', () => {
  const first = randomToken(),
    second = randomToken();
  expect(first).toHaveLength(43);
  expect(first).not.toBe(second);
  expect(equalToken(csrfFor(first), csrfFor(first))).toBe(true);
  expect(equalToken(csrfFor(first), csrfFor(second))).toBe(false);
  expect(equalToken('short', csrfFor(first))).toBe(false);
  expect(tokenHash(first)).toHaveLength(64);
  expect(tokenHash(first)).not.toBe(first);
});
test('límites en memoria caducan y se aplican antes del trabajo costoso', () => {
  let now = 0;
  const limiter = new RateLimiter(() => now);
  limiter.take('isolated-key', 2, 1000);
  limiter.take('isolated-key', 2, 1000);
  expect(() => limiter.take('isolated-key', 2, 1000)).toThrow('Demasiados intentos');
  now = 1001;
  expect(() => limiter.take('isolated-key', 2, 1000)).not.toThrow();
});
test('RBAC deniega roles y capacidades desconocidos', () => {
  expect(can('UNKNOWN' as MembershipRole, 'invitation.create')).toBe(false);
  expect(can('AUDITOR', 'invitation.create')).toBe(false);
  expect(can('ADMIN', 'invitation.create')).toBe(true);
});
test('ampliar límites de E2E es imposible en producción o con conexiones de desarrollo', () => {
  const name = 'releasevantra_test_' + 'a'.repeat(32);
  const valid = {
    NODE_ENV: 'test',
    A4_E2E_MODE: '1',
    A3_TEST_DATABASE: name,
    DATABASE_URL: 'postgresql://127.0.0.1/' + name,
    AUTH_DATABASE_URL: 'postgresql://127.0.0.1/' + name,
  };
  expect(e2eRateScale({})).toBe(1);
  expect(e2eRateScale(valid)).toBe(1000);
  expect(() => e2eRateScale({ ...valid, NODE_ENV: 'production' })).toThrow();
  expect(() =>
    e2eRateScale({ ...valid, AUTH_DATABASE_URL: 'postgresql://127.0.0.1/releasevantra' }),
  ).toThrow();
});
