import { Client } from 'pg';
import { randomUUID } from 'node:crypto';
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
if (process.env.NODE_ENV === 'production')
  throw new Error('No se ejecutan fixtures en producción.');
const settings = localSettings();
if (
  !process.env.MIGRATION_DB_PASSWORD ||
  !process.env.APPLICATION_DB_PASSWORD ||
  !process.env.PERMISSION_DB_PASSWORD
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
    `GRANT CONNECT ON DATABASE ${identifier(name)} TO releasevantra_app,releasevantra_permission_test`,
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
  const tests = spawnSync(
    process.execPath,
    [
      join(dirname(require.resolve('vitest/package.json')), 'vitest.mjs'),
      'run',
      '--config',
      'vitest.persistence.config.ts',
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
