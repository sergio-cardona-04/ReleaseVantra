import { randomBytes, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Request, Response, CookieOptions } from 'express';
import type { AuthConfig } from '../../config/auth.js';

export const randomToken = () => randomBytes(32).toString('base64url');
export const tokenHash = (token: string) => createHash('sha256').update(token).digest('hex');
export const csrfFor = (token: string) =>
  createHmac('sha256', token).update('ReleaseVantra:CSRF:v1').digest('base64url');
export function equalToken(left: string, right: string) {
  const a = Buffer.from(left),
    b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}
export function cookieValue(request: Request, name: string): string | undefined {
  const cookies = (request.headers.cookie ?? '')
    .split(';')
    .map((cookie) => cookie.trim())
    .filter((cookie) => cookie.startsWith(name + '='));
  if (cookies.length !== 1) return undefined;
  const value = cookies[0]!.slice(name.length + 1);
  return /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
}
export function cookieNames(config: AuthConfig) {
  const prefix = config.secureCookies ? '__Host-' : '';
  return { session: prefix + 'rv_session', csrf: prefix + 'rv_csrf' };
}
function cookieOptions(config: AuthConfig): CookieOptions {
  return { httpOnly: true, secure: config.secureCookies, sameSite: 'lax', path: '/' };
}
export function sessionCookie(response: Response, token: string, config: AuthConfig) {
  response.cookie(cookieNames(config).session, token, {
    ...cookieOptions(config),
    maxAge: config.sessionSeconds * 1000,
  });
  response.clearCookie(cookieNames(config).csrf, cookieOptions(config));
}
export function clearSession(response: Response, config: AuthConfig) {
  response.clearCookie(cookieNames(config).session, cookieOptions(config));
  response.clearCookie(cookieNames(config).csrf, cookieOptions(config));
}
export function csrfCookie(response: Response, token: string, config: AuthConfig) {
  response.cookie(cookieNames(config).csrf, token, { ...cookieOptions(config), maxAge: 3600000 });
}
