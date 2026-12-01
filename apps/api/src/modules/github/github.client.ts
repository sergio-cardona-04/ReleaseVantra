import { sign, createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { parseDocument } from 'yaml';
import { z } from 'zod';
import { HttpError } from '../identity/errors.js';
import { GitHubHttp, GitHubFailure } from './github.http.js';
import { readGitHubConfig, type GitHubConfig } from './github.config.js';
import {
  externalId,
  externalInput,
  gitObject,
  gitSha,
  remoteInstallation,
  remoteRepository,
  remoteWorkflow,
  type RemoteInstallation,
  type RemoteRepository,
} from './github.validation.js';

const segment = (s: string) => encodeURIComponent(s);
const permissions = { metadata: 'read', contents: 'read', actions: 'read' };
export function dispatchSupport(text: string) {
  try {
    if (Buffer.byteLength(text) > 1048576) return { supported: false, reason: 'FILE_TOO_LARGE' };
    const doc = parseDocument(text, { version: '1.2', uniqueKeys: true, strict: true });
    if (doc.errors.length || doc.warnings.length)
      return { supported: false, reason: 'INVALID_YAML' };
    const value: unknown = doc.toJS({ maxAliasCount: 20 });
    const trigger = z.object({ on: z.unknown() }).safeParse(value);
    if (!trigger.success) return { supported: false, reason: 'NO_WORKFLOW_DISPATCH' };
    const on = trigger.data.on;
    const supported =
      on === 'workflow_dispatch' ||
      (Array.isArray(on) &&
        on.every((item) => typeof item === 'string') &&
        on.includes('workflow_dispatch')) ||
      (!!on &&
        typeof on === 'object' &&
        !Array.isArray(on) &&
        Object.hasOwn(on, 'workflow_dispatch') &&
        ((on as Record<string, unknown>).workflow_dispatch === null ||
          (typeof (on as Record<string, unknown>).workflow_dispatch === 'object' &&
            !Array.isArray((on as Record<string, unknown>).workflow_dispatch))));
    return { supported, reason: supported ? 'WORKFLOW_DISPATCH' : 'NO_WORKFLOW_DISPATCH' };
  } catch {
    return { supported: false, reason: 'INVALID_YAML' };
  }
}
export class GitHubClient {
  private readonly tokens = new Map<string, { token: string; expires: number }>();
  private readonly renewing = new Map<string, Promise<string>>();
  constructor(
    readonly config: GitHubConfig,
    readonly http = new GitHubHttp(),
    private readonly now = Date.now,
  ) {}
  jwt() {
    const header = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64url');
    const now = Math.floor(this.now() / 1000);
    const payload = Buffer.from(
      JSON.stringify({ iss: this.config.clientId, iat: now - 60, exp: now + 540 }),
    ).toString('base64url');
    const unsigned = `${header}.${payload}`;
    return (
      unsigned +
      '.' +
      sign('RSA-SHA256', Buffer.from(unsigned), this.config.privateKey).toString('base64url')
    );
  }
  seal(verifier: string) {
    const iv = randomBytes(12),
      key = hkdfSync(
        'sha256',
        this.config.clientSecret,
        'ReleaseVantra',
        'github-oauth-pkce-v1',
        32,
      );
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(key), iv);
    const encrypted = Buffer.concat([cipher.update(verifier, 'utf8'), cipher.final()]);
    return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64url');
  }
  open(value: string) {
    try {
      const data = Buffer.from(value, 'base64url'),
        key = hkdfSync(
          'sha256',
          this.config.clientSecret,
          'ReleaseVantra',
          'github-oauth-pkce-v1',
          32,
        );
      const decipher = createDecipheriv('aes-256-gcm', Buffer.from(key), data.subarray(0, 12));
      decipher.setAuthTag(data.subarray(12, 28));
      return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString('utf8');
    } catch {
      throw new HttpError(403, 'GITHUB_STATE_INVALID', 'El intento de conexión ya no es válido.');
    }
  }
  async installation(id: string): Promise<RemoteInstallation> {
    externalInput.parse(id);
    const value = await this.http.call(`/app/installations/${id}`, this.jwt(), remoteInstallation);
    if (value.id !== id || value.app_id !== this.config.appId) throw new GitHubFailure(403);
    return value;
  }
  async authorize(code: string, verifier: string, installationId: string) {
    const oauth = await this.http.call(
      '/login/oauth/access_token',
      null,
      z.object({ access_token: z.string().min(1), token_type: z.literal('bearer') }),
      {
        oauth: true,
        method: 'POST',
        body: JSON.stringify({
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret,
          code,
          redirect_uri: this.config.callbackUrl,
          code_verifier: verifier,
        }),
      },
    );
    const user = await this.http.call('/user', oauth.access_token, z.object({ id: externalId }));
    const visible = await this.http.all(
      '/user/installations',
      oauth.access_token,
      'installations',
      remoteInstallation,
    );
    const remote = await this.installation(installationId);
    if (
      !visible.some(
        (i) =>
          i.id === remote.id && i.app_id === remote.app_id && i.account.id === remote.account.id,
      ) ||
      remote.suspended_at
    )
      throw new GitHubFailure(403);
    if (remote.account.type === 'User') {
      if (remote.account.id !== user.id) throw new GitHubFailure(403);
    } else {
      const membership = await this.http.call(
        `/user/memberships/orgs/${segment(remote.account.login)}`,
        oauth.access_token,
        z.object({
          state: z.enum(['active', 'pending']),
          role: z.enum(['admin', 'member']),
          organization: z.object({ id: externalId }),
          user: z.object({ id: externalId }),
        }),
      );
      if (
        membership.organization.id !== remote.account.id ||
        membership.user.id !== user.id ||
        membership.state !== 'active' ||
        membership.role !== 'admin'
      )
        throw new GitHubFailure(403);
    }
    this.requirePermissions(remote);
    return { installation: remote, githubUserId: user.id };
  }
  requirePermissions(remote: RemoteInstallation) {
    if (
      remote.suspended_at ||
      !Object.keys(permissions).every((key) =>
        ['read', 'write'].includes(remote.permissions[key] ?? ''),
      )
    )
      throw new GitHubFailure(403);
  }
  evict(installationId: string) {
    for (const key of this.tokens.keys())
      if (key.startsWith(installationId + ':')) this.tokens.delete(key);
  }
  async token(installationId: string, repositoryId?: string) {
    externalInput.parse(installationId);
    if (repositoryId) externalInput.parse(repositoryId);
    const key = installationId + ':' + (repositoryId ?? '*'),
      cached = this.tokens.get(key);
    if (cached && cached.expires - 60000 > this.now()) return cached.token;
    const existing = this.renewing.get(key);
    if (existing) return existing;
    const work = (async () => {
      const installation = await this.installation(installationId);
      this.requirePermissions(installation);
      const result = await this.http.call(
        `/app/installations/${installationId}/access_tokens`,
        this.jwt(),
        z.object({ token: z.string().min(1), expires_at: z.iso.datetime({ offset: true }) }),
        {
          method: 'POST',
          body: `{"permissions":${JSON.stringify(permissions)}${repositoryId ? `,"repository_ids":[${repositoryId}]` : ''}}`,
        },
      );
      const expires = Date.parse(result.expires_at);
      if (expires <= this.now() + 60000 || expires > this.now() + 3660000)
        throw new GitHubFailure(502);
      if (this.tokens.size >= 256) this.tokens.delete(this.tokens.keys().next().value!);
      this.tokens.set(key, { token: result.token, expires });
      return result.token;
    })();
    this.renewing.set(key, work);
    try {
      return await work;
    } finally {
      this.renewing.delete(key);
    }
  }
  async repositories(installationId: string) {
    const result = await this.withToken(installationId, undefined, (token) =>
      this.http.all('/installation/repositories', token, 'repositories', remoteRepository),
    );
    if (new Set(result.map((r) => r.id)).size !== result.length) throw new GitHubFailure(502);
    return result;
  }
  async repository(installationId: string, id: string) {
    // Discovery with the installation-scoped endpoint proves membership, even for public repositories.
    const available = await this.repositories(installationId);
    const selected = available.find((r) => r.id === id);
    if (!selected) throw new GitHubFailure(404);
    const remote = await this.withToken(installationId, id, (token) =>
      this.http.call(`/repositories/${externalInput.parse(id)}`, token, remoteRepository),
    );
    if (remote.id !== id || remote.full_name !== `${remote.owner.login}/${remote.name}`)
      throw new GitHubFailure(502);
    return remote;
  }
  async workflows(installationId: string, repository: RemoteRepository) {
    return this.withToken(installationId, repository.id, async (token) => {
      const root = `/repos/${segment(repository.owner.login)}/${segment(repository.name)}`;
      const commit = await this.http.call(
        root + '/commits/' + segment(repository.default_branch),
        token,
        z.object({ sha: gitSha }),
      );
      const rows = await this.http.all(
        root + '/actions/workflows',
        token,
        'workflows',
        remoteWorkflow,
      );
      if (new Set(rows.map((r) => r.id)).size !== rows.length) throw new GitHubFailure(502);
      const result = [];
      for (const row of rows) {
        let support = { supported: false, reason: 'UNSUPPORTED_PATH' };
        if (
          /^\.github\/workflows\/[A-Za-z0-9_. /-]+\.ya?ml$/.test(row.path) &&
          !row.path.split('/').some((p) => p === '..' || p === '.')
        ) {
          try {
            const content = await this.http.call(
              root +
                '/contents/' +
                row.path.split('/').map(segment).join('/') +
                '?ref=' +
                commit.sha,
              token,
              z.object({
                type: z.literal('file'),
                encoding: z.literal('base64'),
                content: z.string().max(1500000),
                sha: gitSha,
              }),
            );
            support = dispatchSupport(
              Buffer.from(content.content.replaceAll('\n', ''), 'base64').toString('utf8'),
            );
          } catch (error) {
            if (error instanceof GitHubFailure && error.remoteStatus === 404)
              support = { supported: false, reason: 'FILE_UNAVAILABLE' };
            else throw error;
          }
        }
        result.push({ ...row, support, branchCommit: commit.sha });
      }
      return result;
    });
  }
  private async withToken<T>(
    installationId: string,
    repositoryId: string | undefined,
    work: (token: string) => Promise<T>,
  ): Promise<T> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.token(installationId, repositoryId);
      try {
        return await work(token);
      } catch (error) {
        if (error instanceof GitHubFailure && error.remoteStatus === 401) {
          this.evict(installationId);
          if (attempt === 0) continue;
        }
        throw error;
      }
    }
    throw new GitHubFailure(401);
  }
  async verify(installationId: string, repository: RemoteRepository, sha: string, ref: string) {
    return this.withToken(installationId, repository.id, async (token) => {
      const root = `/repos/${segment(repository.owner.login)}/${segment(repository.name)}`;
      const invalid = (reason: string, resolvedSha: string | null = null) => ({
        status: 'INVALID' as const,
        reason,
        resolvedSha,
      });
      let stage = 'COMMIT_NOT_FOUND';
      try {
        const commit = await this.http.call(
          root + '/commits/' + segment(gitSha.parse(sha)),
          token,
          z.object({ sha: gitSha }),
        );
        if (commit.sha !== sha) return invalid('COMMIT_MISMATCH', commit.sha);
        stage = 'REF_NOT_FOUND';
        const candidates =
          ref.startsWith('refs/heads/') || ref.startsWith('refs/tags/')
            ? [ref.slice(5)]
            : ref.startsWith('refs/')
              ? []
              : ['heads/' + ref, 'tags/' + ref];
        if (
          !candidates.length ||
          /[\s~^:?*[\\]/.test(ref) ||
          ref.includes('..') ||
          ref.includes('@{') ||
          ref.includes('//') ||
          ref.endsWith('/') ||
          ref.endsWith('.')
        )
          return invalid('REF_INVALID');
        const found = [];
        for (const candidate of candidates) {
          try {
            const resolved = await this.http.call(
              root + '/git/ref/' + candidate.split('/').map(segment).join('/'),
              token,
              z.object({ ref: z.string(), object: gitObject }),
            );
            if (resolved.ref !== 'refs/' + candidate) throw new GitHubFailure(502);
            found.push(resolved.object);
          } catch (error) {
            if (!(error instanceof GitHubFailure && error.remoteStatus === 404)) throw error;
          }
        }
        if (!found.length) return invalid('REF_NOT_FOUND');
        if (found.length !== 1) return invalid('REF_AMBIGUOUS');
        let object = found[0]!;
        for (let depth = 0; object.type === 'tag'; depth++) {
          if (depth >= 5)
            throw new HttpError(
              409,
              'GITHUB_TAG_DEPTH',
              'La referencia supera el límite de tags anidados.',
            );
          object = (
            await this.http.call(
              root + '/git/tags/' + object.sha,
              token,
              z.object({ object: gitObject }),
            )
          ).object;
        }
        return object.type === 'commit' && object.sha === sha
          ? { status: 'VERIFIED' as const, reason: 'EXACT_REF', resolvedSha: object.sha }
          : invalid('REF_COMMIT_MISMATCH', object.sha);
      } catch (error) {
        if (error instanceof GitHubFailure && error.remoteStatus === 404) return invalid(stage);
        throw error;
      }
    });
  }
}
let singleton: GitHubClient | undefined;
export const getGitHubClient = () => (singleton ??= new GitHubClient(readGitHubConfig()));
