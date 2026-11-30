import { z } from 'zod';
import { parseEnv } from 'node:util';
import { readFileSync } from 'node:fs';

export interface AuthConfig {
  origins: string[];
  secureCookies: boolean;
  trustProxy: false | 'loopback';
  sessionSeconds: number;
  production: boolean;
}

export function readAuthConfig(source: NodeJS.ProcessEnv = process.env): AuthConfig {
  const production = source.NODE_ENV === 'production';
  const origins = (
    source.AUTH_ORIGINS ?? (production ? '' : 'http://127.0.0.1:5173,http://localhost:5173')
  )
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  if (!origins.length) throw new Error('Configura AUTH_ORIGINS explícitamente.');
  for (const origin of origins) {
    const parsed = z.url().safeParse(origin);
    if (!parsed.success) throw new Error('AUTH_ORIGINS contiene un origen inválido.');
    const url = new URL(origin);
    if (
      url.origin !== origin ||
      url.username ||
      url.password ||
      !['http:', 'https:'].includes(url.protocol)
    )
      throw new Error('AUTH_ORIGINS requiere orígenes HTTP(S) exactos.');
    if (
      url.protocol !== 'https:' &&
      (production || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname))
    )
      throw new Error('HTTP solo está permitido en desarrollo local loopback.');
  }
  const https = origins.some((origin) => origin.startsWith('https:'));
  if (https && origins.some((origin) => origin.startsWith('http:')))
    throw new Error('AUTH_ORIGINS no puede mezclar HTTP y HTTPS para una misma cookie.');
  const secureCookies =
    source.AUTH_COOKIE_SECURE === 'true' ||
    production ||
    origins.every((origin) => origin.startsWith('https:'));
  if ((production || https) && source.AUTH_COOKIE_SECURE === 'false')
    throw new Error('Las cookies Secure son obligatorias bajo HTTPS y en producción.');
  if (source.AUTH_COOKIE_SECURE && !['true', 'false'].includes(source.AUTH_COOKIE_SECURE))
    throw new Error('AUTH_COOKIE_SECURE inválido.');
  const lifetime = z.coerce
    .number()
    .int()
    .min(60)
    .max(604800)
    .safeParse(source.AUTH_SESSION_SECONDS ?? 604800);
  if (!lifetime.success) throw new Error('AUTH_SESSION_SECONDS inválido.');
  if (source.AUTH_TRUST_PROXY && !['false', 'loopback'].includes(source.AUTH_TRUST_PROXY))
    throw new Error('AUTH_TRUST_PROXY inválido.');
  return {
    origins,
    secureCookies,
    sessionSeconds: lifetime.data,
    trustProxy: source.AUTH_TRUST_PROXY === 'loopback' ? 'loopback' : false,
    production,
  };
}

/** Local convenience: never import admin/migrator credentials into the HTTP environment. */
export function loadLocalAuthConnections() {
  if (process.env.NODE_ENV && process.env.NODE_ENV !== 'development') return;
  try {
    const values = parseEnv(readFileSync(new URL('../../../../.env', import.meta.url), 'utf8'));
    for (const key of ['DATABASE_URL', 'AUTH_DATABASE_URL']) process.env[key] ??= values[key];
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
}

export function requireHttpDatabaseUrl(
  value: string | undefined,
  role: 'releasevantra_app' | 'releasevantra_auth',
) {
  try {
    if (!value) throw new Error();
    const url = new URL(value);
    if (
      !['postgres:', 'postgresql:'].includes(url.protocol) ||
      decodeURIComponent(url.username) !== role
    )
      throw new Error();
    return value;
  } catch {
    throw new Error('Configura una URL PostgreSQL de mínimo privilegio para ' + role + '.');
  }
}

/** Only the disposable-database runner may raise limits for a whole browser suite. */
export function e2eRateScale(source: NodeJS.ProcessEnv = process.env) {
  if (source.A4_E2E_MODE !== '1') return 1;
  try {
    if (
      source.NODE_ENV !== 'test' ||
      !/^releasevantra_test_[a-f0-9]{32}$/.test(source.A3_TEST_DATABASE ?? '')
    )
      throw new Error();
    for (const key of ['DATABASE_URL', 'AUTH_DATABASE_URL']) {
      const url = new URL(source[key]!);
      if (url.hostname !== '127.0.0.1' || url.pathname !== '/' + source.A3_TEST_DATABASE)
        throw new Error();
    }
    return 1000;
  } catch {
    throw new Error(
      'El modo de límites E2E requiere dos conexiones a una base temporal local aislada.',
    );
  }
}
