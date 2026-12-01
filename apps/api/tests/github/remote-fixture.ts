// Explicit synthetic GitHub protocol fixture. No request ever leaves this process.
import { generateKeyPairSync, randomBytes } from 'node:crypto';
import type { GitHubConfig } from '../../src/modules/github/github.config.js';
import { GitHubClient } from '../../src/modules/github/github.client.js';
import { GitHubHttp, parseGitHubJson } from '../../src/modules/github/github.http.js';

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
export const testConfig: GitHubConfig = {
  appId: '9876',
  clientId: 'Iv1.fixture',
  clientSecret: randomBytes(32).toString('hex'),
  slug: 'fixture-only',
  privateKey: pair.privateKey,
  callbackUrl: 'http://127.0.0.1:5173/api/github/connect/callback',
};
export const publicKey = pair.publicKey;
export const sha = 'a'.repeat(40);
export class RemoteFixture {
  calls: { path: string; method: string; body: string; authorization: string }[] = [];
  installations = new Map<string, ReturnType<RemoteFixture['addInstallation']>>();
  repositories = new Map<string, ReturnType<RemoteFixture['addRepository']>>();
  oauthUserId = '777';
  membershipRole = 'admin';
  membershipState = 'active';
  failures = new Map<string, { status: number; headers?: Record<string, string> }>();
  before: ((path: string) => Promise<void>) | undefined;
  sequence = 10000;
  tokenCount = 0;
  now = Date.now;
  private scoped = new Map<string, { installation: string; repository?: string }>();
  addInstallation(type: 'User' | 'Organization' = 'User') {
    const id = String(++this.sequence);
    const value = {
      id,
      app_id: testConfig.appId,
      account: { id: '777', login: 'fixture-owner', type },
      suspended_at: null as string | null,
      created_at: '2026-01-01T00:00:00Z',
      permissions: { metadata: 'read', contents: 'read', actions: 'read', members: 'read' },
    };
    this.installations.set(id, value);
    return value;
  }
  addRepository(installation: string) {
    const id = String(++this.sequence);
    const value = {
      id,
      installation,
      name: 'fixture-' + id,
      owner: { id: '777', login: 'fixture-owner', type: 'User' as 'User' | 'Organization' },
      full_name: 'fixture-owner/fixture-' + id,
      default_branch: 'main',
      visibility: 'private' as 'private' | 'public' | 'internal',
      archived: false,
      disabled: false,
      commits: new Set([sha, 'b'.repeat(40)]),
      refSha: sha,
      tag: null as string | null,
      tagType: 'tag' as 'tag' | 'commit',
      tagName: 'v1',
      refsExist: true,
      workflows: [
        {
          id: String(++this.sequence),
          name: 'Fixture deploy',
          path: '.github/workflows/deploy.yml',
          state: 'active',
        },
      ],
      yaml: 'on: [push, workflow_dispatch]\njobs: {}',
      fileMissing: false,
    };
    this.repositories.set(id, value);
    return value;
  }
  fetch: typeof fetch = async (input, init) => {
    const url = new URL(String(input)),
      path = decodeURIComponent(url.pathname),
      body = String(init?.body ?? ''),
      method = init?.method ?? 'GET';
    const authorization = new Headers(init?.headers).get('authorization') ?? '';
    this.calls.push({ path: path + url.search, method, body, authorization });
    await this.before?.(path);
    const fail = [...this.failures.entries()].find(([prefix]) => path.startsWith(prefix));
    const reply = (data: unknown, status = 200, headers?: Record<string, string>) =>
      new Response(JSON.stringify(data), {
        status,
        headers: { 'content-type': 'application/json', ...headers },
      });
    if (fail)
      return reply(
        { message: 'PRIVATE upstream body must never escape' },
        fail[1].status,
        fail[1].headers,
      );
    if (path === '/login/oauth/access_token')
      return reply({ access_token: 'fixture-oauth-token', token_type: 'bearer' });
    if (path === '/user') return reply({ id: this.oauthUserId });
    const page = Number(url.searchParams.get('page') ?? 1),
      slice = <T>(items: T[]) => items.slice((page - 1) * 100, page * 100);
    if (path === '/user/installations')
      return reply({
        total_count: this.installations.size,
        installations: slice([...this.installations.values()]),
      });
    if (path.startsWith('/user/memberships/orgs/'))
      return reply({
        role: this.membershipRole,
        state: this.membershipState,
        organization: { id: '777' },
        user: { id: this.oauthUserId },
      });
    const match = path.match(/^\/app\/installations\/(\d+)(\/access_tokens)?$/);
    if (match) {
      const installation = this.installations.get(match[1]!);
      if (!installation) return reply({}, 404);
      if (!match[2]) return reply(installation);
      const parsed = parseGitHubJson(body) as { repository_ids?: (string | number)[] };
      const token = 'fixture-installation-token-' + ++this.tokenCount;
      this.scoped.set(token, {
        installation: installation.id,
        ...(parsed.repository_ids ? { repository: String(parsed.repository_ids[0]) } : {}),
      });
      return reply({ token, expires_at: new Date(this.now() + 3600000).toISOString() });
    }
    const scope = this.scoped.get(authorization.replace('Bearer ', ''));
    if (!scope) return reply({}, 401);
    const accessible = [...this.repositories.values()].filter(
      (r) =>
        r.installation === scope.installation && (!scope.repository || r.id === scope.repository),
    );
    if (path === '/installation/repositories')
      return reply({ total_count: accessible.length, repositories: slice(accessible) });
    if (path.startsWith('/repositories/'))
      return accessible.some((r) => r.id === path.split('/')[2])
        ? reply(accessible.find((r) => r.id === path.split('/')[2]))
        : reply({}, 404);
    const repo = accessible.find((r) => path.startsWith(`/repos/${r.owner.login}/${r.name}/`));
    if (!repo) return reply({}, 404);
    const suffix = path.slice(`/repos/${repo.owner.login}/${repo.name}`.length);
    if (suffix === '/actions/workflows')
      return reply({ total_count: repo.workflows.length, workflows: slice(repo.workflows) });
    if (suffix.startsWith('/contents/'))
      return repo.fileMissing
        ? reply({}, 404)
        : reply({
            type: 'file',
            encoding: 'base64',
            content: Buffer.from(repo.yaml).toString('base64'),
            sha: 'c'.repeat(40),
          });
    if (suffix.startsWith('/commits/')) {
      const ref = suffix.slice(9);
      return ref === repo.default_branch
        ? reply({ sha: repo.refSha })
        : repo.commits.has(ref)
          ? reply({ sha: ref })
          : reply({}, 404);
    }
    if (suffix.startsWith('/git/ref/')) {
      const ref = suffix.slice(9);
      if (!repo.refsExist || (ref !== 'heads/main' && ref !== 'tags/' + repo.tagName))
        return reply({}, 404);
      if (ref.startsWith('tags/') && !repo.tag) return reply({}, 404);
      return reply({
        ref: 'refs/' + ref,
        object: {
          type: repo.tag && ref.startsWith('tags/') ? repo.tagType : 'commit',
          sha: repo.tag && ref.startsWith('tags/') ? repo.tag : repo.refSha,
        },
      });
    }
    if (suffix.startsWith('/git/tags/') && repo.tag)
      return reply({ object: { type: 'commit', sha: repo.refSha } });
    return reply({}, 404);
  };
  client() {
    return new GitHubClient(testConfig, new GitHubHttp(this.fetch, 1000));
  }
}
