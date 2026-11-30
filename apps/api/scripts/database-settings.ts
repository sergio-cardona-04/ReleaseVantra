import { appendFileSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';
import { z } from 'zod';

const localFile = new URL('../../../.env', import.meta.url);

export function loadDatabaseEnvironment() {
  try {
    const values = parseEnv(readFileSync(localFile, 'utf8'));
    for (const [key, value] of Object.entries(values)) process.env[key] ??= value;
  } catch (error) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) throw error;
  }
}

export function localSettings() {
  loadDatabaseEnvironment();
  const result = z
    .object({
      POSTGRES_PORT: z.coerce.number().int().min(1).max(65535).default(55432),
      POSTGRES_PASSWORD: z.string().min(24),
    })
    .safeParse(process.env);
  if (!result.success)
    throw new Error('Configura POSTGRES_PORT y POSTGRES_PASSWORD mediante npm run db:init.');
  return result.data;
}

export function localUrl(user: string, password: string, database: string) {
  const { POSTGRES_PORT } = localSettings();
  const url = new URL('postgresql://127.0.0.1');
  url.username = user;
  url.password = password;
  url.port = String(POSTGRES_PORT);
  url.pathname = '/' + database;
  return url.toString();
}

export function provisionLocalSecrets() {
  localSettings();
  for (const key of [
    'MIGRATION_DB_PASSWORD',
    'APPLICATION_DB_PASSWORD',
    'PERMISSION_DB_PASSWORD',
    'IDENTITY_DB_PASSWORD',
    'SEED_DEMO_PASSWORD',
  ]) {
    if (!process.env[key]) {
      const value = randomBytes(32).toString('hex');
      appendFileSync(localFile, `\n${key}=${value}\n`, 'utf8');
      process.env[key] = value;
    }
  }
  const values = {
    AUTH_DATABASE_URL: localUrl(
      'releasevantra_auth',
      process.env.IDENTITY_DB_PASSWORD!,
      'releasevantra',
    ),
    DATABASE_URL: localUrl(
      'releasevantra_app',
      process.env.APPLICATION_DB_PASSWORD!,
      'releasevantra',
    ),
    MIGRATION_DATABASE_URL: localUrl(
      'releasevantra_migrator',
      process.env.MIGRATION_DB_PASSWORD!,
      'releasevantra',
    ),
    SHADOW_DATABASE_URL: localUrl(
      'releasevantra_migrator',
      process.env.MIGRATION_DB_PASSWORD!,
      'releasevantra_shadow',
    ),
  };
  for (const [key, value] of Object.entries(values)) {
    if (!process.env[key]) {
      appendFileSync(localFile, `\n${key}=${value}\n`, 'utf8');
      process.env[key] = value;
    }
  }
}

export const identifier = (value: string) => '"' + value.replaceAll('"', '""') + '"';
export const literal = (value: string) => "'" + value.replaceAll("'", "''") + "'";
