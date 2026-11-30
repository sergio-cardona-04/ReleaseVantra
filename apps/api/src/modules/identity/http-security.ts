import type { Request, RequestHandler } from 'express';
import { createHash } from 'node:crypto';
import type { AuthConfig } from '../../config/auth.js';
import { HttpError } from './errors.js';
import { cookieNames, cookieValue, csrfFor, equalToken } from './tokens.js';

export const securityHeaders: RequestHandler = (_request, response, next) => {
  response.set({
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  });
  next();
};
export function requireCsrf(config: AuthConfig): RequestHandler {
  return (request, _response, next) => {
    const origin = request.get('origin');
    if (!origin || !config.origins.includes(origin))
      throw new HttpError(403, 'ORIGIN_DENIED', 'El origen de la solicitud no está permitido.');
    const names = cookieNames(config);
    const token = cookieValue(request, names.session) ?? cookieValue(request, names.csrf);
    const supplied = request.get('x-csrf-token');
    if (!token || !supplied || !equalToken(csrfFor(token), supplied))
      throw new HttpError(403, 'CSRF_INVALID', 'Actualiza la página y vuelve a intentarlo.');
    if (!request.is('application/json'))
      throw new HttpError(415, 'CONTENT_TYPE', 'Envía un cuerpo JSON.');
    next();
  };
}

export class RateLimiter {
  private readonly buckets = new Map<string, { count: number; expires: number }>();
  constructor(
    private readonly now: () => number = Date.now,
    private readonly scale = 1,
  ) {}
  take(key: string, maximum: number, windowMs: number) {
    const now = this.now();
    for (const [candidate, bucket] of this.buckets)
      if (bucket.expires <= now) this.buckets.delete(candidate);
    let bucket = this.buckets.get(key);
    if (!bucket) {
      if (this.buckets.size >= 5000)
        throw new HttpError(429, 'RATE_LIMITED', 'Demasiados intentos. Espera antes de continuar.');
      bucket = { count: 0, expires: now + windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count++;
    if (bucket.count > maximum * this.scale)
      throw new HttpError(429, 'RATE_LIMITED', 'Demasiados intentos. Espera antes de continuar.');
  }
  middleware(name: string, maximum: number, windowMs: number): RequestHandler {
    return (request, _response, next) => {
      this.take(name + ':' + (request.ip ?? 'unknown'), maximum, windowMs);
      next();
    };
  }
  loginAccount(request: Request) {
    const body: unknown = request.body;
    if (
      typeof body === 'object' &&
      body !== null &&
      'email' in body &&
      typeof body.email === 'string'
    )
      this.take(
        'account:' +
          createHash('sha256').update(body.email.trim().toLowerCase().slice(0, 255)).digest('hex'),
        10,
        900000,
      );
  }
}
