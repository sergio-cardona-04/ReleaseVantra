import { createPrivateKey, type KeyObject } from 'node:crypto';
import { readFileSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpError } from '../identity/errors.js';

export const GITHUB_API_VERSION = '2026-03-10';
export interface GitHubConfig {
  appId: string;
  clientId: string;
  clientSecret: string;
  slug: string;
  privateKey: KeyObject;
  callbackUrl: string;
}
export function readGitHubConfig(env: NodeJS.ProcessEnv = process.env): GitHubConfig {
  const absent = () =>
    new HttpError(503, 'GITHUB_NOT_CONFIGURED', 'Configura la GitHub App en el backend.');
  try {
    if (
      !env.GITHUB_APP_ID ||
      !env.GITHUB_APP_CLIENT_ID ||
      !env.GITHUB_APP_CLIENT_SECRET ||
      !env.GITHUB_APP_SLUG ||
      !env.GITHUB_APP_CALLBACK_URL
    )
      throw absent();
    if (
      !/^[1-9]\d{0,18}$/.test(env.GITHUB_APP_ID) ||
      BigInt(env.GITHUB_APP_ID) > 9223372036854775807n ||
      !/^[A-Za-z0-9_.-]+$/.test(env.GITHUB_APP_CLIENT_ID) ||
      !/^[a-z0-9-]+$/.test(env.GITHUB_APP_SLUG)
    )
      throw absent();
    if (env.GITHUB_API_BASE_URL && env.GITHUB_API_BASE_URL !== 'https://api.github.com')
      throw absent();
    const callback = new URL(env.GITHUB_APP_CALLBACK_URL);
    if (
      callback.username ||
      callback.password ||
      callback.search ||
      callback.hash ||
      callback.pathname !== '/api/github/connect/callback' ||
      (callback.protocol !== 'https:' &&
        !(
          env.NODE_ENV !== 'production' &&
          callback.protocol === 'http:' &&
          ['127.0.0.1', 'localhost'].includes(callback.hostname)
        ))
    )
      throw absent();
    if (!!env.GITHUB_APP_PRIVATE_KEY === !!env.GITHUB_APP_PRIVATE_KEY_PATH) throw absent();
    let pem = env.GITHUB_APP_PRIVATE_KEY;
    if (!pem) {
      const path = realpathSync(env.GITHUB_APP_PRIVATE_KEY_PATH!);
      const root = realpathSync(fileURLToPath(new URL('../../../../../', import.meta.url)));
      const rel = relative(root, path);
      if (
        (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel)) ||
        statSync(path).size > 32768
      )
        throw absent();
      pem = readFileSync(path, 'utf8');
    }
    if (pem.length > 32768) throw absent();
    const privateKey = createPrivateKey(pem.replaceAll('\\n', '\n'));
    if (
      privateKey.asymmetricKeyType !== 'rsa' ||
      (privateKey.asymmetricKeyDetails?.modulusLength ?? 0) < 2048
    )
      throw absent();
    return {
      appId: env.GITHUB_APP_ID,
      clientId: env.GITHUB_APP_CLIENT_ID,
      clientSecret: env.GITHUB_APP_CLIENT_SECRET,
      slug: env.GITHUB_APP_SLUG,
      callbackUrl: callback.href,
      privateKey,
    };
  } catch {
    throw absent();
  }
}
