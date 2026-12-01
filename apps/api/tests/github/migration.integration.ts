import { test, expect } from 'vitest';
import { Client, Pool } from 'pg';
import { randomUUID, createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { createDatabaseClient } from '../../src/infrastructure/database/client.js';
import { seedDatabase } from '../../prisma/seed-data.js';
import { fixture } from '../persistence/fixtures.js';

test('upgrade incremental A6 → A7 conserva columnas históricas, solicitudes y todos los registros', async () => {
  const original = process.env.A3_TEST_DATABASE;
  const raw = process.env.A3_TEST_ADMIN_URL;
  const migrationRaw = process.env.MIGRATION_DATABASE_URL;
  if (!original || !/^releasevantra_test_[a-f0-9]{32}$/.test(original) || !raw || !migrationRaw)
    throw new Error('Solo runner A7 aislado.');
  const root = new URL(raw),
    migrationUrl = new URL(migrationRaw);
  if ([root, migrationUrl].some((u) => u.hostname !== '127.0.0.1' || u.pathname !== '/' + original))
    throw new Error('Base temporal no autorizada.');
  const name = 'releasevantra_test_' + randomUUID().replaceAll('-', '');
  const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"';
  root.pathname = '/postgres';
  const admin = new Client({ connectionString: root.href });
  await admin.connect();
  let created = false;
  const cleanup = async () => {
    if (!created) return;
    const owner = (
      await admin.query(
        'SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=$1',
        [name],
      )
    ).rows[0]?.owner;
    if (!/^releasevantra_test_[a-f0-9]{32}$/.test(name) || owner !== 'releasevantra_migrator')
      throw new Error('No se elimina una base ajena.');
    await admin.query(`DROP DATABASE ${quote(name)} WITH (FORCE)`);
  };
  try {
    await admin.query(`CREATE DATABASE ${quote(name)} OWNER releasevantra_migrator`);
    created = true;
    await admin.query(`REVOKE ALL ON DATABASE ${quote(name)} FROM PUBLIC`);
    root.pathname = '/' + name;
    migrationUrl.pathname = '/' + name;
    const database = new Pool({ connectionString: root.href, max: 1 });
    const migrator = new Client({ connectionString: migrationUrl.href });
    const seed = createDatabaseClient(root.href, 1);
    const folder = new URL('../../prisma/migrations/', import.meta.url);
    const directories = readdirSync(folder)
      .filter((d) => /^\d{12}_/.test(d))
      .sort();
    const sql = (directory: string) =>
      readFileSync(new URL(directory + '/migration.sql', folder), 'utf8');
    try {
      await migrator.connect();
      expect(directories).toHaveLength(8);
      for (const directory of directories.slice(0, 7)) await migrator.query(sql(directory));
      await seedDatabase(seed, randomUUID());
      const c = await database.connect();
      try {
        await fixture(c);
      } finally {
        c.release();
      }
      const columns = (
        await database.query<{ table_name: string; columns: string[] }>(
          `SELECT table_name,array_agg(column_name::text ORDER BY ordinal_position) AS columns
         FROM information_schema.columns WHERE table_schema='public' GROUP BY table_name ORDER BY table_name`,
        )
      ).rows;
      const fingerprint = async () => {
        const hash = createHash('sha256');
        let count = 0;
        for (const table of columns) {
          const selected = table.columns.map(quote).join(',');
          const rows = (
            await database.query(
              `SELECT row_to_json(t)::text AS row FROM (SELECT ${selected} FROM public.${quote(table.table_name)}) t ORDER BY row_to_json(t)::text`,
            )
          ).rows;
          count += rows.length;
          hash.update(table.table_name);
          for (const row of rows) hash.update(row.row);
        }
        return { hash: hash.digest('hex'), count };
      };
      const before = await fingerprint();
      await migrator.query(sql(directories[7]!));
      expect(await fingerprint()).toEqual(before);
      expect(
        (await database.query('SELECT verification_revision,verification_evidence FROM versions'))
          .rows[0],
      ).toEqual({ verification_revision: 0, verification_evidence: null });
      expect(
        (await database.query('SELECT count(*)::int AS count FROM github_connection_attempts'))
          .rows[0].count,
      ).toBe(0);
      expect(
        (
          await database.query(
            "SELECT relrowsecurity,relforcerowsecurity FROM pg_class WHERE relname='github_connection_attempts'",
          )
        ).rows[0],
      ).toEqual({ relrowsecurity: true, relforcerowsecurity: true });
    } finally {
      await seed.$disconnect();
      await database.end();
      await migrator.end();
    }
  } finally {
    try {
      await cleanup();
    } finally {
      await admin.end();
    }
  }
}, 60000);
