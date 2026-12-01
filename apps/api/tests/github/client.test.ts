import { expect, test, vi } from 'vitest';
import { verify } from 'node:crypto';
import { z } from 'zod';
import { GitHubClient, dispatchSupport } from '../../src/modules/github/github.client.js';
import { GitHubHttp, parseGitHubJson } from '../../src/modules/github/github.http.js';
import { readGitHubConfig, GITHUB_API_VERSION } from '../../src/modules/github/github.config.js';
import { externalInput } from '../../src/modules/github/github.validation.js';
import { RemoteFixture, testConfig, publicKey, sha } from './remote-fixture.js';

test('configuración ausente/insegura no expone secretos y no admite otro host', () => {
  for (const env of [
    {},
    {
      GITHUB_APP_ID: '42',
      GITHUB_APP_PRIVATE_KEY: 'private-fixture-key',
      GITHUB_API_BASE_URL: 'https://hostile.example',
    },
  ]) {
    expect(() => readGitHubConfig(env)).toThrow('Configura la GitHub App');
    try {
      readGitHubConfig(env);
    } catch (e) {
      expect(String(e)).not.toMatch(/private-fixture-key|hostile/);
    }
  }
});
test('configuración válida exige RSA; callback HTTP solo loopback y fuera de producción', () => {
  const env = {
    GITHUB_APP_ID: testConfig.appId,
    GITHUB_APP_CLIENT_ID: testConfig.clientId,
    GITHUB_APP_CLIENT_SECRET: testConfig.clientSecret,
    GITHUB_APP_SLUG: testConfig.slug,
    GITHUB_APP_CALLBACK_URL: testConfig.callbackUrl,
    GITHUB_APP_PRIVATE_KEY: testConfig.privateKey
      .export({ format: 'pem', type: 'pkcs8' })
      .toString(),
  };
  expect(readGitHubConfig(env).appId).toBe(testConfig.appId);
  for (const change of [
    { NODE_ENV: 'production' },
    { GITHUB_APP_CALLBACK_URL: 'http://hostile.example/api/github/connect/callback' },
    { GITHUB_APP_PRIVATE_KEY: 'invalid' },
    { GITHUB_APP_PRIVATE_KEY_PATH: '/also-a-key' },
    { GITHUB_API_BASE_URL: 'http://localhost:8080' },
  ])
    expect(() => readGitHubConfig({ ...env, ...change })).toThrow();
});
test('JWT RS256 firmado, issuer client ID, iat con margen y exp corto', () => {
  const client = new RemoteFixture().client(),
    token = client.jwt(),
    parts = token.split('.');
  expect(
    verify(
      'RSA-SHA256',
      Buffer.from(parts.slice(0, 2).join('.')),
      publicKey,
      Buffer.from(parts[2]!, 'base64url'),
    ),
  ).toBe(true);
  const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString());
  expect(payload.iss).toBe(testConfig.clientId);
  expect(payload.exp - payload.iat).toBe(600);
  expect(payload.iat).toBeLessThan(Date.now() / 1000);
  expect(payload.exp).toBeGreaterThan(Date.now() / 1000);
  const expired = new GitHubClient(testConfig, undefined, () => Date.now() - 7200000).jwt();
  expect(JSON.parse(Buffer.from(expired.split('.')[1]!, 'base64url').toString()).exp).toBeLessThan(
    Date.now() / 1000,
  );
});
test('PKCE cifrado autentica ciphertext, evita plaintext y rechaza manipulación', () => {
  const client = new RemoteFixture().client(),
    verifier = 'private-verifier-' + 'a'.repeat(43),
    ciphertext = client.seal(verifier);
  expect(ciphertext).not.toContain(verifier);
  expect(client.open(ciphertext)).toBe(verifier);
  expect(() => client.open('tampered-' + ciphertext)).toThrow();
});
test('IDs JSON mayores a 2^53 conservan precisión sin Number', () => {
  expect(parseGitHubJson('{"id":9007199254740993,"normal":42}')).toEqual({
    id: '9007199254740993',
    normal: 42,
  });
});
test('tokens se cachean, reducen permisos/repositorio y una renovación concurrente es única', async () => {
  const remote = new RemoteFixture(),
    i = remote.addInstallation(),
    r = remote.addRepository(i.id),
    client = remote.client();
  const result = await Promise.all([client.token(i.id, r.id), client.token(i.id, r.id)]);
  expect(result[0]).toBe(result[1]);
  expect(remote.tokenCount).toBe(1);
  await client.token(i.id, r.id);
  expect(remote.tokenCount).toBe(1);
  client.evict(i.id);
  await client.token(i.id, r.id);
  expect(remote.tokenCount).toBe(2);
  const body = remote.calls.find((c) => c.path.endsWith('/access_tokens'))!.body;
  expect(JSON.parse(body)).toEqual({
    permissions: { metadata: 'read', contents: 'read', actions: 'read' },
    repository_ids: [Number(r.id)],
  });
});
test('token próximo a vencer se renueva; token suspendido nunca se emite', async () => {
  const remote = new RemoteFixture(),
    i = remote.addInstallation();
  let now = Date.now();
  remote.now = () => now;
  const client = new GitHubClient(testConfig, new GitHubHttp(remote.fetch), () => now);
  await client.token(i.id);
  now += 3550000;
  await client.token(i.id);
  expect(remote.tokenCount).toBe(2);
  i.suspended_at = new Date().toISOString();
  client.evict(i.id);
  await expect(client.token(i.id)).rejects.toMatchObject({ remoteStatus: 403 });
});
test.each([401, 403, 404, 409, 422, 500, 502])(
  'errores GitHub %s quedan sanitizados',
  async (status) => {
    const transport = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('PRIVATE_TOKEN', { status }));
    const http = new GitHubHttp(transport);
    await expect(
      http.call('/user', 'PRIVATE_TOKEN', z.object({ id: z.number() })),
    ).rejects.not.toThrow('PRIVATE_TOKEN');
    expect(transport.mock.calls.length).toBe(status >= 500 ? 2 : 1);
  },
);
test.each([403, 429])('rate limit %s respeta Retry-After y no reintenta', async (status) => {
  const transport = vi.fn<typeof fetch>().mockResolvedValue(
    new Response('{}', {
      status,
      headers: { 'retry-after': '120', 'x-ratelimit-remaining': '0' },
    }),
  );
  await expect(
    new GitHubHttp(transport).call('/user', 'secret', z.unknown()),
  ).rejects.toMatchObject({ status: 429, retryAfter: 120 });
  expect(transport).toHaveBeenCalledTimes(1);
});
test('timeout conserva un error temporal sin respuesta interna', async () => {
  const transport: typeof fetch = async () => {
    throw new DOMException('PRIVATE_TIMEOUT', 'TimeoutError');
  };
  await expect(
    new GitHubHttp(transport).call('/user', 'secret', z.unknown()),
  ).rejects.toMatchObject({ status: 503 });
});
test('SSRF y redirecciones no llevan Authorization a hosts arbitrarios', async () => {
  const transport = vi
    .fn<typeof fetch>()
    .mockResolvedValue(
      new Response('{}', { status: 302, headers: { location: 'https://hostile.example' } }),
    );
  const http = new GitHubHttp(transport);
  await expect(http.call('https://hostile.example', 'secret', z.unknown())).rejects.toThrow();
  expect(transport).not.toHaveBeenCalled();
  await expect(http.call('/user', 'secret', z.unknown())).rejects.toThrow();
  expect(transport.mock.calls[0]![1]).toMatchObject({
    redirect: 'error',
    headers: { 'X-GitHub-Api-Version': GITHUB_API_VERSION },
  });
});
test('respuesta incompleta o demasiado grande no se acepta', async () => {
  for (const response of [
    new Response('{}'),
    new Response('{}', { headers: { 'content-length': '9999999' } }),
    new Response('not json'),
  ]) {
    await expect(
      new GitHubHttp(async () => response).call('/user', 'secret', z.object({ id: z.number() })),
    ).rejects.toMatchObject({ status: 503 });
  }
});
test('paginación recorre más de cien repositorios sin depender de Link externo', async () => {
  const remote = new RemoteFixture(),
    i = remote.addInstallation();
  for (let j = 0; j < 101; j++) remote.addRepository(i.id);
  expect(await remote.client().repositories(i.id)).toHaveLength(101);
  expect(remote.calls.some((c) => c.path.includes('page=2'))).toBe(true);
});
test.each([
  ['on: workflow_dispatch', true],
  ['on: [push, workflow_dispatch]', true],
  ['"on":\n  workflow_dispatch:\n    inputs: {}', true],
  ['on: {workflow_dispatch: null}', true],
  ['on: push', false],
  ['on: [push]', false],
  ['on: {workflow_dispatch: false}', false],
  ['on: [', false],
  ['on: push\non: workflow_dispatch', false],
  ['on: !unknown workflow_dispatch', false],
  ['jobs: {}', false],
] as const)('YAML workflow_dispatch se comprueba sin heurísticas: %s', (yaml, expected) => {
  expect(dispatchSupport(yaml).supported).toBe(expected);
});
test.each(['refs/heads/main', 'main', 'refs/tags/v1'])(
  'verifica commit y ref exactos: %s',
  async (ref) => {
    const remote = new RemoteFixture(),
      i = remote.addInstallation(),
      r = remote.addRepository(i.id);
    if (ref.includes('tags')) r.tag = 'c'.repeat(40);
    expect(await remote.client().verify(i.id, r, sha, ref)).toMatchObject({
      status: 'VERIFIED',
      resolvedSha: sha,
    });
  },
);
test.each(['missing', 'different', 'bad-ref', 'no-ref'])(
  'verificación negativa auténtica controlada: %s',
  async (mode) => {
    const remote = new RemoteFixture(),
      i = remote.addInstallation(),
      r = remote.addRepository(i.id);
    if (mode === 'missing') r.commits.clear();
    if (mode === 'different') r.refSha = 'b'.repeat(40);
    if (mode === 'no-ref') r.refsExist = false;
    expect(
      await remote
        .client()
        .verify(i.id, r, sha, mode === 'bad-ref' ? 'refs/heads/../bad' : 'refs/heads/main'),
    ).toMatchObject({ status: 'INVALID' });
  },
);

test.each(['https://hostile.example', '0', '-1', '1e3', '9223372036854775808'])(
  'ID externo malformado se rechaza sin excepciones BigInt: %s',
  (value) => expect(externalInput.safeParse(value).success).toBe(false),
);

test('401 de installation token renueva una sola vez y conserva aislamiento', async () => {
  const remote = new RemoteFixture(),
    i = remote.addInstallation();
  remote.addRepository(i.id);
  let attempts = 0;
  const client = new GitHubClient(
    testConfig,
    new GitHubHttp(async (url, init) => {
      if (new URL(String(url)).pathname === '/installation/repositories' && attempts++ === 0)
        return new Response('{}', { status: 401 });
      return remote.fetch(url, init);
    }),
  );
  expect(await client.repositories(i.id)).toHaveLength(1);
  expect(remote.tokenCount).toBe(2);
  expect(attempts).toBe(2);
});

test.each(['light', 'ambiguous', 'nested-depth'])(
  'resolución de tags conserva semántica Git: %s',
  async (mode) => {
    const remote = new RemoteFixture(),
      i = remote.addInstallation(),
      r = remote.addRepository(i.id);
    r.tag = mode === 'light' ? sha : 'c'.repeat(40);
    r.tagType = mode === 'light' ? 'commit' : 'tag';
    if (mode === 'ambiguous') r.tagName = 'main';
    const client = new GitHubClient(
      testConfig,
      new GitHubHttp(async (url, init) => {
        if (mode === 'nested-depth' && new URL(String(url)).pathname.includes('/git/tags/'))
          return new Response(JSON.stringify({ object: { type: 'tag', sha: r.tag } }));
        return remote.fetch(url, init);
      }),
    );
    const result = client.verify(i.id, r, sha, mode === 'ambiguous' ? 'main' : 'refs/tags/v1');
    if (mode === 'nested-depth')
      await expect(result).rejects.toMatchObject({ status: 409, code: 'GITHUB_TAG_DEPTH' });
    else
      expect(await result).toMatchObject(
        mode === 'light'
          ? { status: 'VERIFIED', resolvedSha: sha }
          : { status: 'INVALID', reason: 'REF_AMBIGUOUS' },
      );
  },
);

test('paginación incompleta o cambiante se rechaza sin persistir sincronización parcial', async () => {
  const transport: typeof fetch = async () =>
    new Response(JSON.stringify({ total_count: 2, repositories: [{ id: 1 }] }));
  await expect(
    new GitHubHttp(transport).all(
      '/installation/repositories',
      'secret',
      'repositories',
      z.object({ id: z.number() }),
    ),
  ).rejects.toMatchObject({ status: 503 });
});

test('503 con Retry-After conserva espera y no hace reintento inmediato', async () => {
  const transport = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response('{}', { status: 503, headers: { 'retry-after': '45' } }));
  await expect(new GitHubHttp(transport).call('/app', 'secret', z.unknown())).rejects.toMatchObject(
    { status: 503, retryAfter: 45 },
  );
  expect(transport).toHaveBeenCalledTimes(1);
});

test('intercambio OAuth solicita JSON explícito y no reintenta el POST', async () => {
  const transport = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response('{"access_token":"fixture"}'));
  await new GitHubHttp(transport).call(
    '/login/oauth/access_token',
    null,
    z.object({ access_token: z.string() }),
    {
      oauth: true,
      method: 'POST',
      body: '{}',
    },
  );
  expect(transport).toHaveBeenCalledTimes(1);
  expect(transport.mock.calls[0]![1]).toMatchObject({
    method: 'POST',
    headers: { Accept: 'application/json' },
  });
});
