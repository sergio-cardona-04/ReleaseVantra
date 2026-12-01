import { GitHubClient } from '../src/modules/github/github.client.js';
import { readGitHubConfig } from '../src/modules/github/github.config.js';
import { externalInput, gitSha } from '../src/modules/github/github.validation.js';

// Opt-in only. No database, dispatch, external modifications or credential output.
try {
  if (process.env.GITHUB_ALLOW_REAL_SMOKE !== '1')
    throw new Error('El smoke real requiere activación explícita en el entorno del backend.');
  const client = new GitHubClient(readGitHubConfig());
  const installationId = externalInput.parse(process.env.GITHUB_SMOKE_INSTALLATION_ID);
  const repositoryId = externalInput.parse(process.env.GITHUB_SMOKE_REPOSITORY_ID);
  const sha = gitSha.parse(process.env.GITHUB_SMOKE_COMMIT_SHA);
  const ref = process.env.GITHUB_SMOKE_REF;
  if (!ref || ref.length > 255) throw new Error('Configura una referencia Git conocida.');
  const installation = await client.installation(installationId);
  client.requirePermissions(installation);
  await client.token(installationId, repositoryId);
  const repositories = await client.repositories(installationId);
  if (!repositories.some((r) => r.id === repositoryId))
    throw new Error('Repositorio no autorizado.');
  const repository = await client.repository(installationId, repositoryId);
  const workflows = await client.workflows(installationId, repository);
  const proof = await client.verify(installationId, repository, sha, ref);
  if (proof.status !== 'VERIFIED') throw new Error('La referencia no resuelve al commit esperado.');
  console.log(
    JSON.stringify({
      result: 'VERIFIED',
      installationId,
      repositoryId,
      repositories: repositories.length,
      workflows: workflows.length,
      compatibleWorkflows: workflows.filter((w) => w.support.supported).length,
      checkedAt: new Date().toISOString(),
      policy: 'EXACT_REF_V1',
    }),
  );
} catch {
  // Never print exceptions: OAuth/config/network errors may contain private input.
  console.error(
    'Smoke GitHub no completado. Revisa configuración y acceso legítimo según docs/fase_a7/github-app.md.',
  );
  process.exitCode = 1;
}
