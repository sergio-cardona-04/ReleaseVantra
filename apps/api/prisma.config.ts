import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'prisma/config';

const localFile = fileURLToPath(new URL('../../.env', import.meta.url));
if (existsSync(localFile)) loadEnvFile(localFile);

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations', seed: 'node --import tsx prisma/seed.ts' },
  datasource: {
    // Generation/validation does not connect. Real migration commands require the dedicated URL.
    url: process.env.MIGRATION_DATABASE_URL ?? 'postgresql://127.0.0.1:55432/releasevantra',
    ...(process.env.SHADOW_DATABASE_URL
      ? { shadowDatabaseUrl: process.env.SHADOW_DATABASE_URL }
      : {}),
  },
});
