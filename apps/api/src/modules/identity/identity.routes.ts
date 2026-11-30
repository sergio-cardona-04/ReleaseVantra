import { Router } from 'express';
import type { RequestHandler } from 'express';
import { z } from 'zod';
import type { AuthConfig } from '../../config/auth.js';
import { HttpError } from './errors.js';
import { getIdentityService, type IdentityService } from './identity-service.js';
import {
  acceptSchema,
  invitationSchema,
  loginSchema,
  organizationIdSchema,
  organizationSchema,
  previewSchema,
  registerSchema,
} from './validation.js';
import {
  clearSession,
  cookieNames,
  cookieValue,
  csrfCookie,
  csrfFor,
  randomToken,
  sessionCookie,
} from './tokens.js';
import { identityOf, requireCapability, setIdentity } from './rbac.js';
import { RateLimiter, requireCsrf } from './http-security.js';

export function identityRouter(
  config: AuthConfig,
  provided?: IdentityService,
  limiter = new RateLimiter(),
) {
  const router = Router();
  const service = () => provided ?? getIdentityService();
  const csrf = requireCsrf(config);
  const authenticate: RequestHandler = async (request, response, next) => {
    const token = cookieValue(request, cookieNames(config).session);
    if (!token) throw new HttpError(401, 'UNAUTHENTICATED', 'Inicia sesión para continuar.');
    try {
      setIdentity(request, { token, profile: await service().profile(token) });
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) clearSession(response, config);
      throw error;
    }
    next();
  };
  router.use((request, response, next) => {
    if (config.production) {
      if (!request.secure)
        throw new HttpError(400, 'HTTPS_REQUIRED', 'Utiliza una conexión HTTPS.');
      response.set('Strict-Transport-Security', 'max-age=15552000');
    }
    next();
  });
  router.get('/auth/csrf', limiter.middleware('csrf', 120, 60000), (request, response) => {
    const names = cookieNames(config);
    let token = cookieValue(request, names.session) ?? cookieValue(request, names.csrf);
    if (!token) {
      token = randomToken();
      csrfCookie(response, token, config);
    }
    response.json({ csrfToken: csrfFor(token) });
  });
  router.get('/plans', limiter.middleware('plans', 120, 60000), async (_request, response) => {
    response.json({ plans: await service().plans() });
  });
  router.post(
    '/auth/register',
    csrf,
    limiter.middleware('register', 5, 3600000),
    async (request, response) => {
      const input = registerSchema.parse(request.body);
      const result = await service().register(
        input.person,
        input.organization,
        config.sessionSeconds,
      );
      sessionCookie(response, result.token, config);
      response.status(201).json(result.profile);
    },
  );
  router.post(
    '/auth/login',
    csrf,
    limiter.middleware('login', 30, 900000),
    async (request, response) => {
      limiter.loginAccount(request);
      const input = loginSchema.parse(request.body);
      const previous = cookieValue(request, cookieNames(config).session);
      const result = await service().login(input.email, input.password, config.sessionSeconds);
      // Rotate rather than accepting any pre-login browser token as the new identity.
      if (previous) await service().logout(previous);
      sessionCookie(response, result.token, config);
      response.json(result.profile);
    },
  );
  router.post('/auth/logout', csrf, authenticate, async (request, response) => {
    await service().logout(identityOf(request).token);
    clearSession(response, config);
    response.status(204).end();
  });
  router.get('/auth/me', authenticate, (request, response) => {
    response.json(identityOf(request).profile);
  });
  router.get('/organizations', authenticate, (request, response) => {
    response.json({ organizations: identityOf(request).profile.organizations });
  });
  router.post(
    '/organizations',
    csrf,
    limiter.middleware('organization-create', 10, 3600000),
    authenticate,
    async (request, response) => {
      response
        .status(201)
        .json(
          await service().createOrganization(
            identityOf(request).token,
            organizationSchema.parse(request.body),
          ),
        );
    },
  );
  router.post('/organizations/:id/activate', csrf, authenticate, async (request, response) => {
    z.strictObject({}).parse(request.body);
    response.json(
      await service().activate(
        identityOf(request).token,
        organizationIdSchema.parse(request.params.id),
      ),
    );
  });
  router.get(
    '/organizations/:id',
    authenticate,
    requireCapability('organization.read'),
    async (request, response) => {
      response.json({
        organization: await service().organization(
          identityOf(request).profile,
          organizationIdSchema.parse(request.params.id),
        ),
      });
    },
  );
  router.post(
    '/organizations/:id/invitations',
    csrf,
    limiter.middleware('invitation-create', 30, 3600000),
    authenticate,
    requireCapability('invitation.create'),
    async (request, response) => {
      const identity = identityOf(request);
      const id = organizationIdSchema.parse(request.params.id);
      if (id !== identity.profile.activeOrganization?.id)
        throw new HttpError(404, 'NOT_FOUND', 'La organización no está disponible.');
      const input = invitationSchema.parse(request.body);
      response
        .status(201)
        .json(
          await service().issueInvitation(
            identity.token,
            id,
            input.email,
            input.role,
            request.get('origin')!,
          ),
        );
    },
  );
  router.post(
    '/invitations/preview',
    csrf,
    limiter.middleware('invitation-preview', 60, 900000),
    async (request, response) => {
      response.json(await service().previewInvitation(previewSchema.parse(request.body).token));
    },
  );
  router.post(
    '/invitations/accept',
    csrf,
    limiter.middleware('invitation-accept', 20, 900000),
    async (request, response) => {
      const input = acceptSchema.parse(request.body);
      const result = await service().acceptInvitation(
        input.token,
        cookieValue(request, cookieNames(config).session),
        input.person,
        config.sessionSeconds,
      );
      sessionCookie(response, result.token, config);
      response.status(201).json(result.profile);
    },
  );
  return router;
}
