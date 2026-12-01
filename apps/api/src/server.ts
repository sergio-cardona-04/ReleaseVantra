import { createApp } from './app.js';
import { readEnv } from './config/env.js';
import {
  e2eRateScale,
  loadLocalAuthConnections,
  readAuthConfig,
  requireHttpDatabaseUrl,
} from './config/auth.js';
import { closeIdentityService } from './modules/identity/identity-service.js';
import { RateLimiter } from './modules/identity/http-security.js';
import { closeBusinessServices } from './modules/business/services.js';

function main() {
  const config = readEnv();
  loadLocalAuthConnections();
  readAuthConfig();
  if (config.NODE_ENV === 'production') {
    requireHttpDatabaseUrl(process.env.DATABASE_URL, 'releasevantra_app');
    requireHttpDatabaseUrl(process.env.AUTH_DATABASE_URL, 'releasevantra_auth');
  }
  const server = createApp({ limiter: new RateLimiter(Date.now, e2eRateScale()) }).listen(
    config.PORT,
    config.HOST,
    () => {
      console.info(`[api] Escuchando en http://${config.HOST}:${config.PORT}`);
    },
  );

  let shuttingDown = false;

  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`[api] ${signal}: cerrando el servidor.`);

    const deadline = setTimeout(() => {
      console.error('[api] Se agotó el plazo de cierre.');
      server.closeAllConnections();
      process.exit(1);
    }, config.SHUTDOWN_TIMEOUT_MS);
    deadline.unref();

    server.close((error) => {
      if (error) {
        console.error('[api] No se pudo completar el cierre.');
        process.exitCode = 1;
      }
      void Promise.all([closeIdentityService(), closeBusinessServices()])
        .catch(() => {
          console.error('[api] No se pudo cerrar el acceso a datos.');
          process.exitCode = 1;
        })
        .finally(() => clearTimeout(deadline));
    });
  };

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  server.on('error', (error: NodeJS.ErrnoException) => {
    console.error(`[api] No se pudo iniciar el servidor (${error.code ?? 'UNKNOWN'}).`);
    process.exitCode = 1;
  });
}

try {
  main();
} catch (error) {
  console.error(error instanceof Error ? error.message : '[api] Error de inicio.');
  process.exitCode = 1;
}
