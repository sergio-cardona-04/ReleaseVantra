import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadDatabaseEnvironment } from './database-settings.js';

loadDatabaseEnvironment();
const mode = process.argv[2];
if (!['deploy', 'dev', 'status'].includes(mode ?? ''))
  throw new Error('Comando de migración no admitido.');
if (!process.env.MIGRATION_DATABASE_URL)
  throw new Error(
    'Falta MIGRATION_DATABASE_URL; no se ejecutan migraciones con credenciales de aplicación.',
  );
const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
const result = spawnSync(process.execPath, [cli, 'migrate', mode!, ...process.argv.slice(3)], {
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  env: process.env,
  stdio: 'inherit',
});
process.exitCode = result.status ?? 1;
