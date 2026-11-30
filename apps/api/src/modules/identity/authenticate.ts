import type { RequestHandler } from 'express';
import type { AuthConfig } from '../../config/auth.js';
import { HttpError } from './errors.js';
import { getIdentityService, type IdentityService } from './identity-service.js';
import { clearSession, cookieNames, cookieValue } from './tokens.js';
import { setIdentity } from './rbac.js';

export function authenticate(config: AuthConfig, provided?: IdentityService): RequestHandler {
  return async (request, response, next) => {
    const token = cookieValue(request, cookieNames(config).session);
    if (!token) throw new HttpError(401, 'UNAUTHENTICATED', 'Inicia sesión para continuar.');
    try {
      setIdentity(request, {
        token,
        profile: await (provided ?? getIdentityService()).profile(token),
      });
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) clearSession(response, config);
      throw error;
    }
    next();
  };
}
