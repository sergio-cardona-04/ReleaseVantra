import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';

// Synthetic GitHub IDs/SHA exist only in rollback-only test transactions.
export async function insert(client: PoolClient, table: string, values: Record<string, unknown>) {
  if (!/^[a-z_]+$/.test(table) || !Object.keys(values).every((key) => /^[a-z_]+$/.test(key)))
    throw new Error('Identificador de fixture inválido.');
  const row = { id: randomUUID(), ...values };
  const columns = Object.keys(row);
  const result = await client.query<{ id: string }>(
    `INSERT INTO "${table}" (${columns.map((c) => '"' + c + '"').join(',')}) VALUES (${columns.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING id`,
    Object.values(row),
  );
  return result.rows[0]!.id;
}

export async function repositoryFixture(
  client: PoolClient,
  slug = 'org-astera',
  projectOffset = 0,
) {
  const org = (
    await client.query<{ id: string }>('SELECT id FROM organizations WHERE slug=$1', [slug])
  ).rows[0]!.id;
  const project = (
    await client.query<{ id: string }>(
      'SELECT id FROM projects WHERE organization_id=$1 ORDER BY slug LIMIT 1 OFFSET $2',
      [org, projectOffset],
    )
  ).rows[0]!.id;
  const env = (
    await client.query<{ id: string }>(
      'SELECT id FROM environments WHERE project_id=$1 ORDER BY code LIMIT 1',
      [project],
    )
  ).rows[0]!.id;
  const member = async (role: string) =>
    (
      await client.query<{ id: string }>(
        'SELECT id FROM memberships WHERE organization_id=$1 AND role=$2 ORDER BY id LIMIT 1',
        [org, role],
      )
    ).rows[0]!.id;
  const developer = await member('DEVELOPER');
  const approver = await member('APPROVER');
  const operator = await member('OPERATOR');
  const external = BigInt('0x' + randomUUID().replaceAll('-', '').slice(0, 12)).toString();
  const installation = await insert(client, 'github_installations', {
    organization_id: org,
    github_installation_id: external,
    github_account_id: external,
    github_account_login: 'fixture-only.example',
    github_account_type: 'ORGANIZATION',
    status: 'ACTIVE',
    installed_at: new Date(),
  });
  const repository = await insert(client, 'github_repositories', {
    organization_id: org,
    installation_id: installation,
    project_id: project,
    github_repository_id: external,
    owner_login: 'fixture-only',
    name: 'fixture-only',
    full_name: 'fixture-only/fixture-only',
    default_branch: 'main',
    visibility: 'PRIVATE',
    status: 'ACTIVE',
  });
  const workflow = await insert(client, 'github_workflows', {
    organization_id: org,
    repository_id: repository,
    github_workflow_id: external,
    name: 'fixture-only',
    file_path: '.github/workflows/fixture-only.yml',
    github_state: 'active',
    supports_dispatch: true,
    is_authorized: true,
  });
  return { org, project, env, developer, approver, operator, installation, repository, workflow };
}

export async function fixture(client: PoolClient, slug = 'org-astera', projectOffset = 0) {
  const github = await repositoryFixture(client, slug, projectOffset);
  const { org, project, env, developer, repository, workflow } = github;
  const version = await insert(client, 'versions', {
    organization_id: org,
    project_id: project,
    repository_id: repository,
    version_label: 'fixture-only',
    commit_sha: 'a'.repeat(40),
    source_ref: 'main',
    verification_status: 'PENDING',
    created_by_membership_id: developer,
  });
  const requestData = {
    organization_id: org,
    project_id: project,
    environment_id: env,
    version_id: version,
    workflow_id: workflow,
    requested_by_membership_id: developer,
    request_number: projectOffset + 1,
    title: 'Rollback-only fixture',
    justification: 'Integration test only',
    target_commit_sha: 'a'.repeat(40),
    target_ref: 'main',
    required_approvals_snapshot: 2,
    policy_snapshot: { requiredApprovals: 2 },
    status: 'PENDING_APPROVAL',
    submitted_at: new Date(),
  };
  const request = await insert(client, 'deployment_requests', requestData);
  return {
    ...github,
    version,
    request,
    requestData,
  };
}

export function executionData(f: Awaited<ReturnType<typeof fixture>>) {
  return {
    organization_id: f.org,
    deployment_request_id: f.request,
    initiated_by_membership_id: f.operator,
    attempt_number: 1,
    idempotency_key: randomUUID(),
    dispatch_correlation_id: randomUUID(),
    status: 'REQUESTED',
    requested_at: new Date(),
  };
}

export function incidentData(f: Awaited<ReturnType<typeof fixture>>, execution: string | null) {
  return {
    organization_id: f.org,
    project_id: f.project,
    pipeline_execution_id: execution,
    title: 'Rollback-only incident',
    description: 'Project integrity regression fixture',
    severity: 'LOW',
    status: 'OPEN',
    created_by_membership_id: f.developer,
  };
}
