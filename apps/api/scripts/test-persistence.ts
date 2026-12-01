import { Client } from 'pg';
import { randomUUID, randomBytes } from 'node:crypto';
import { createDatabaseClient } from '../src/infrastructure/database/client.js';
import { seedDatabase } from '../prisma/seed-data.js';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import {
  identifier,
  localSettings,
  localUrl,
  loadDatabaseEnvironment,
} from './database-settings.js';

loadDatabaseEnvironment();
const mode = process.argv[2] ?? 'persistence';
if (!['persistence', 'auth', 'business', 'approvals', 'github', 'e2e'].includes(mode))
  throw new Error('Suite de pruebas no admitida.');
if (process.env.NODE_ENV === 'production')
  throw new Error('No se ejecutan fixtures en producción.');
const settings = localSettings();
if (
  !process.env.MIGRATION_DB_PASSWORD ||
  !process.env.APPLICATION_DB_PASSWORD ||
  !process.env.PERMISSION_DB_PASSWORD ||
  !process.env.IDENTITY_DB_PASSWORD
)
  throw new Error('Ejecuta npm run db:prepare antes de las pruebas.');
const name = 'releasevantra_test_' + randomUUID().replaceAll('-', '');
if (!/^releasevantra_test_[a-f0-9]{32}$/.test(name))
  throw new Error('Nombre de base de prueba inválido.');
const admin = new Client({
  connectionString: localUrl('releasevantra_admin', settings.POSTGRES_PASSWORD, 'postgres'),
});
let created = false;
const cwd = fileURLToPath(new URL('..', import.meta.url));
const require = createRequire(import.meta.url);
try {
  await admin.connect();
  await admin.query(`CREATE DATABASE ${identifier(name)} OWNER releasevantra_migrator`);
  created = true;
  await admin.query(`REVOKE ALL ON DATABASE ${identifier(name)} FROM PUBLIC`);
  await admin.query(
    `GRANT CONNECT ON DATABASE ${identifier(name)} TO releasevantra_app,releasevantra_permission_test,releasevantra_auth`,
  );
  const env = {
    ...process.env,
    NODE_ENV: 'test',
    A3_TEST_DATABASE: name,
    MIGRATION_DATABASE_URL: localUrl(
      'releasevantra_migrator',
      process.env.MIGRATION_DB_PASSWORD!,
      name,
    ),
    A3_TEST_ADMIN_URL: localUrl('releasevantra_admin', settings.POSTGRES_PASSWORD, name),
    A3_TEST_APP_URL: localUrl('releasevantra_app', process.env.APPLICATION_DB_PASSWORD!, name),
    A4_TEST_AUTH_URL: localUrl('releasevantra_auth', process.env.IDENTITY_DB_PASSWORD!, name),
    DATABASE_URL: localUrl('releasevantra_app', process.env.APPLICATION_DB_PASSWORD!, name),
    AUTH_DATABASE_URL: localUrl('releasevantra_auth', process.env.IDENTITY_DB_PASSWORD!, name),
    AUTH_ORIGINS: 'http://127.0.0.1:5173,http://localhost:5173',
    AUTH_COOKIE_SECURE: 'false',
    AUTH_TRUST_PROXY: 'false',
    A4_E2E_PASSWORD: randomBytes(32).toString('hex'),
    A4_E2E_MODE: mode === 'e2e' ? '1' : '0',
    A3_TEST_PERMISSION_URL: localUrl(
      'releasevantra_permission_test',
      process.env.PERMISSION_DB_PASSWORD!,
      name,
    ),
  };
  const migration = spawnSync(
    process.execPath,
    [require.resolve('prisma/build/index.js'), 'migrate', 'deploy'],
    { cwd, env, stdio: 'inherit' },
  );
  if (migration.status !== 0) throw new Error('Las migraciones desde cero no aprobaron.');
  let tests;
  if (mode === 'e2e') {
    const seedClient = createDatabaseClient(env.A3_TEST_ADMIN_URL, 1);
    try {
      await seedDatabase(seedClient, env.A4_E2E_PASSWORD);
    } finally {
      await seedClient.$disconnect();
    }
    tests = spawnSync(
      process.execPath,
      [
        join(dirname(require.resolve('@playwright/test/package.json')), 'cli.js'),
        'test',
        ...process.argv.slice(3),
      ],
      { cwd: fileURLToPath(new URL('../../..', import.meta.url)), env, stdio: 'inherit' },
    );
  } else
    tests = spawnSync(
      process.execPath,
      [
        join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs'),
        'run',
        '--config',
        mode === 'auth'
          ? 'vitest.identity.config.ts'
          : mode === 'github'
            ? 'vitest.github.config.ts'
            : mode === 'approvals'
              ? 'vitest.approvals.config.ts'
              : mode === 'business'
                ? 'vitest.business.config.ts'
                : 'vitest.persistence.config.ts',
        ...process.argv.slice(3),
      ],
      { cwd, env, stdio: 'inherit' },
    );
  process.exitCode = tests.status ?? 1;
} catch {
  console.error(
    'Falló la preparación o ejecución de las pruebas aisladas de persistencia. No se tocó la base de desarrollo.',
  );
  process.exitCode = 1;
} finally {
  if (created) {
    const owner = await admin.query(
      'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=$1',
      [name],
    );
    if (owner.rows[0]?.owner !== 'releasevantra_migrator') {
      console.error('Cambió el propietario de la base temporal: no se elimina.');
      process.exitCode = 1;
    } else {
      await admin.query(`DROP DATABASE ${identifier(name)} WITH (FORCE)`);
      console.log('Base temporal de este proceso eliminada. Desarrollo y volumen conservados.');
    }
  }
  await admin.end();
}
