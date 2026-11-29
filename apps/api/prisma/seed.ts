import { createDatabaseClient } from '../src/infrastructure/database/client.js';
import { loadDatabaseEnvironment, localSettings, localUrl } from '../scripts/database-settings.js';
import { seedDatabase } from './seed-data.js';

loadDatabaseEnvironment();
if (process.env.NODE_ENV === 'production')
  throw new Error('El seed de demostración está prohibido en producción.');
const password = process.env.SEED_DEMO_PASSWORD;
if (!password) throw new Error('Configura SEED_DEMO_PASSWORD con npm run db:prepare.');
const database = createDatabaseClient(
  localUrl('releasevantra_admin', localSettings().POSTGRES_PASSWORD, 'releasevantra'),
);
try {
  await seedDatabase(database, password);
  console.log(
    'Seed local completado: catálogo y empresas de demostración. Sin repositorios, commits ni ejecuciones GitHub.',
  );
} catch {
  console.error(
    'Falló el seed local; se revirtió su transacción. Revisa migraciones y configuración sin compartir credenciales.',
  );
  process.exitCode = 1;
} finally {
  await database.$disconnect();
}
