import express from 'express';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { healthRouter } from './modules/health/health.routes.js';
import { readAuthConfig, type AuthConfig } from './config/auth.js';
import { identityRouter } from './modules/identity/identity.routes.js';
import type { IdentityService } from './modules/identity/identity-service.js';
import { securityHeaders, RateLimiter } from './modules/identity/http-security.js';
import { businessRouter } from './modules/business/business.routes.js';
import type { BusinessServices } from './modules/business/services.js';

/** Construye la aplicación sin abrir puertos ni conectar dependencias externas. */
export function createApp(
  options: {
    identity?: IdentityService;
    authConfig?: AuthConfig;
    limiter?: RateLimiter;
    business?: BusinessServices;
  } = {},
) {
  const app = express();
  app.disable('x-powered-by');
  const config = options.authConfig ?? readAuthConfig();
  app.set('trust proxy', config.trustProxy);
  app.use('/api', securityHeaders);
  app.use('/api', healthRouter);
  app.use(
    '/api',
    express.json({ limit: '16kb', strict: true }),
    identityRouter(config, options.identity, options.limiter),
    businessRouter(config, options.identity, options.business, options.limiter),
  );
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
