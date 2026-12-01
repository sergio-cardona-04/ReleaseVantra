import { z } from 'zod';
import { HttpError } from '../identity/errors.js';
import { GITHUB_API_VERSION } from './github.config.js';

export class GitHubFailure extends HttpError {
  constructor(
    readonly remoteStatus: number,
    readonly retryAfter = 0,
  ) {
    super(
      remoteStatus === 429
        ? 429
        : remoteStatus === 404
          ? 404
          : remoteStatus === 401 || remoteStatus === 403
            ? 403
            : remoteStatus === 409 || remoteStatus === 422
              ? 409
              : 503,
      remoteStatus === 429
        ? 'GITHUB_RATE_LIMIT'
        : remoteStatus === 404
          ? 'GITHUB_NOT_ACCESSIBLE'
          : remoteStatus === 401
            ? 'GITHUB_AUTHENTICATION'
            : remoteStatus === 403
              ? 'GITHUB_PERMISSION'
              : 'GITHUB_UNAVAILABLE',
      remoteStatus === 429
        ? 'GitHub requiere esperar antes de reintentar.'
        : 'No se pudo validar el recurso con GitHub.',
    );
  }
}
/** Preserve integer precision without trusting JSON.parse's rounded Number value. */
export function parseGitHubJson(text: string): unknown {
  return JSON.parse(text, (_key: string, value: unknown, context?: { source?: string }) => {
    if (typeof value === 'number' && !Number.isSafeInteger(value) && Number.isInteger(value)) {
      if (!context?.source || !/^-?\d+$/.test(context.source)) throw new Error('Unsafe integer');
      return context.source;
    }
    return value;
  });
}
export class GitHubHttp {
  constructor(
    private readonly transport: typeof fetch = fetch,
    private readonly timeoutMs = 10000,
  ) {}
  async call<T>(
    path: string,
    token: string | null,
    schema: z.ZodType<T>,
    options: { method?: 'GET' | 'POST'; body?: string; oauth?: boolean } = {},
  ): Promise<T> {
    const host = options.oauth ? 'https://github.com' : 'https://api.github.com';
    const url = new URL(path, host);
    if (
      url.origin !== host ||
      !path.startsWith('/') ||
      path.startsWith('//') ||
      path.includes('\\') ||
      /(?:^|\/)\.\.(?:\/|$)/.test(decodeURIComponent(url.pathname)) ||
      (options.oauth && path !== '/login/oauth/access_token')
    )
      throw new GitHubFailure(502);
    const method = options.method ?? 'GET';
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const response = await this.transport(url, {
          method,
          redirect: 'error',
          signal: AbortSignal.timeout(this.timeoutMs),
          headers: {
            Accept: options.oauth ? 'application/json' : 'application/vnd.github+json',
            'User-Agent': 'ReleaseVantra-A7',
            'X-GitHub-Api-Version': GITHUB_API_VERSION,
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
            ...(options.body ? { 'Content-Type': 'application/json' } : {}),
          },
          ...(options.body ? { body: options.body } : {}),
        });
        const header = response.headers.get('retry-after');
        const retryAfter = header
          ? /^\d+$/.test(header)
            ? Number(header)
            : Math.ceil((Date.parse(header) - Date.now()) / 1000)
          : Math.ceil(Number(response.headers.get('x-ratelimit-reset') ?? 0) - Date.now() / 1000);
        const limited =
          response.status === 429 ||
          (response.status === 403 &&
            (response.headers.get('x-ratelimit-remaining') === '0' || !!header));
        if (!response.ok) {
          await response.body?.cancel();
          if (response.status >= 500 && attempt === 0 && method === 'GET' && !(retryAfter > 0))
            continue;
          throw new GitHubFailure(
            limited ? 429 : response.status,
            limited || retryAfter > 0
              ? Math.max(1, Math.min(86400, Number.isFinite(retryAfter) ? retryAfter : 60))
              : 0,
          );
        }
        if (Number(response.headers.get('content-length') ?? 0) > 2097152 || !response.body)
          throw new GitHubFailure(502);
        const chunks: Uint8Array[] = [];
        let bytes = 0;
        const reader = response.body.getReader();
        try {
          while (true) {
            const next = await reader.read();
            if (next.done) break;
            bytes += next.value.length;
            if (bytes > 2097152) throw new GitHubFailure(502);
            chunks.push(next.value);
          }
        } finally {
          await reader.cancel();
        }
        const result = schema.safeParse(parseGitHubJson(Buffer.concat(chunks).toString('utf8')));
        if (!result.success) throw new GitHubFailure(502);
        return result.data;
      } catch (error) {
        if (error instanceof GitHubFailure) throw error;
        if (attempt === 0 && method === 'GET' && error instanceof TypeError) continue;
        throw new GitHubFailure(502);
      }
    }
    throw new GitHubFailure(502);
  }
  async all<T>(path: string, token: string, key: string, item: z.ZodType<T>): Promise<T[]> {
    const result: T[] = [];
    let total: number | undefined;
    for (let page = 1; page <= 20; page++) {
      const response = await this.call(
        path + `?per_page=100&page=${page}`,
        token,
        z.object({ total_count: z.number().int().min(0).max(2000) }).catchall(z.unknown()),
      );
      const items = z.array(item).max(100).safeParse(response[key]);
      if (!items.success || (total !== undefined && total !== response.total_count))
        throw new GitHubFailure(502);
      total = response.total_count;
      result.push(...items.data);
      if (result.length === total) return result;
      if (items.data.length < 100 || result.length > total) throw new GitHubFailure(502);
    }
    throw new GitHubFailure(502);
  }
}
