import { Client } from 'pg';
import {
  identifier,
  literal,
  localSettings,
  localUrl,
  provisionLocalSecrets,
} from './database-settings.js';

provisionLocalSecrets();
const settings = localSettings();
const admin = new Client({
  connectionString: localUrl('releasevantra_admin', settings.POSTGRES_PASSWORD, 'postgres'),
});
try {
  await admin.connect();
  if (
    !(await admin.query("SELECT 1 FROM pg_roles WHERE rolname='releasevantra_identity_owner'"))
      .rowCount
  )
    await admin.query('CREATE ROLE releasevantra_identity_owner NOLOGIN');
  await admin.query(
    'ALTER ROLE releasevantra_identity_owner NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS',
  );
  for (const [role, key] of [
    ['releasevantra_migrator', 'MIGRATION_DB_PASSWORD'],
    ['releasevantra_app', 'APPLICATION_DB_PASSWORD'],
    ['releasevantra_permission_test', 'PERMISSION_DB_PASSWORD'],
    ['releasevantra_auth', 'IDENTITY_DB_PASSWORD'],
  ] as const) {
    const existing = await admin.query('SELECT 1 FROM pg_roles WHERE rolname=$1', [role]);
    if (!existing.rowCount) await admin.query(`CREATE ROLE ${identifier(role)} LOGIN`);
    await admin.query(
      `ALTER ROLE ${identifier(role)} NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${literal(process.env[key]!)}`,
    );
  }
  await admin.query('GRANT releasevantra_identity_owner TO releasevantra_migrator');
  for (const database of ['releasevantra', 'releasevantra_shadow']) {
    const existing = await admin.query<{ owner: string }>(
      'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=$1',
      [database],
    );
    if (!existing.rowCount)
      await admin.query(`CREATE DATABASE ${identifier(database)} OWNER releasevantra_migrator`);
    else if (existing.rows[0]?.owner !== 'releasevantra_migrator') {
      const check = new Client({
        connectionString: localUrl('releasevantra_admin', settings.POSTGRES_PASSWORD, database),
      });
      await check.connect();
      try {
        const tables = await check.query(
          "SELECT count(*)::int AS total FROM information_schema.tables WHERE table_schema='public'",
        );
        if (existing.rows[0]?.owner !== 'releasevantra_admin' || tables.rows[0].total !== 0)
          throw new Error('Base existente no vacía o de otro propietario: no se modifica.');
        await admin.query(`ALTER DATABASE ${identifier(database)} OWNER TO releasevantra_migrator`);
      } finally {
        await check.end();
      }
    }
    await admin.query(`REVOKE ALL ON DATABASE ${identifier(database)} FROM PUBLIC`);
    if (database === 'releasevantra')
      await admin.query(
        `GRANT CONNECT ON DATABASE ${identifier(database)} TO releasevantra_app, releasevantra_permission_test, releasevantra_auth`,
      );
  }
  console.log(
    'Roles locales y base/shadow preparados. Credenciales conservadas en .env; sin cambios en tablas existentes.',
  );
} catch {
  console.error(
    'No se pudo preparar PostgreSQL. Comprueba servicio, credenciales y propiedad de las bases; no se muestran secretos.',
  );
  process.exitCode = 1;
} finally {
  await admin.end();
}
