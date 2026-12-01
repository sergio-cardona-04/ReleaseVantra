import { afterAll, beforeAll, expect, test } from 'vitest';
import { Client, Pool, type PoolClient } from 'pg';
import { randomBytes, randomUUID } from 'node:crypto';
import { verify } from '@node-rs/argon2';
import {
  createDatabaseClient,
  withOrganization,
} from '../../src/infrastructure/database/client.js';
import { seedDatabase } from '../../prisma/seed-data.js';
import { executionData, fixture, incidentData, insert, repositoryFixture } from './fixtures.js';

const name = process.env.A3_TEST_DATABASE;
if (!name || !/^releasevantra_test_[a-f0-9]{32}$/.test(name))
  throw new Error('Ejecuta npm run db:test; no se aceptan bases de desarrollo.');
const checkedUrl = (key: string) => {
  const value = process.env[key];
  if (!value || new URL(value).pathname !== '/' + name || new URL(value).hostname !== '127.0.0.1')
    throw new Error('Conexión de prueba no autorizada.');
  return value;
};
const adminUrl = checkedUrl('A3_TEST_ADMIN_URL');
const appUrl = checkedUrl('A3_TEST_APP_URL');
const admin = new Pool({ connectionString: adminUrl, max: 2 });
const app = new Pool({ connectionString: appUrl, max: 1 });
const orm = createDatabaseClient(appUrl, 1);
const seedClient = createDatabaseClient(adminUrl, 1);
const password = randomBytes(32).toString('hex');
let astera = '';
let faroware = '';

beforeAll(async () => {
  await seedDatabase(seedClient, password);
  await seedDatabase(seedClient, password);
  const rows = await admin.query<{ id: string; slug: string }>('SELECT id,slug FROM organizations');
  astera = rows.rows.find((row) => row.slug === 'org-astera')!.id;
  faroware = rows.rows.find((row) => row.slug === 'org-faroware')!.id;
});
afterAll(async () => {
  await orm.$disconnect();
  await seedClient.$disconnect();
  await app.end();
  await admin.end();
});

async function transaction(work: (client: PoolClient) => Promise<void>, tenant?: string) {
  const client = await (tenant ? app : admin).connect();
  await client.query('BEGIN');
  try {
    if (tenant) await client.query("SELECT set_config('app.organization_id',$1,true)", [tenant]);
    await work(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}
const denied = async (operation: Promise<unknown>, code: string) => {
  await expect(operation).rejects.toMatchObject({ code });
};

test('migraciones desde cero: 26 tablas, enums, 65 FK y 23 políticas FORCE RLS', async () => {
  const tables = await admin.query(
    "SELECT relname,relrowsecurity,relforcerowsecurity FROM pg_class JOIN pg_namespace n ON n.oid=relnamespace WHERE n.nspname='public' AND relkind='r' AND relname<>'_prisma_migrations'",
  );
  expect(tables.rows).toHaveLength(26);
  expect(tables.rows.filter((row) => row.relrowsecurity && row.relforcerowsecurity)).toHaveLength(
    23,
  );
  expect(
    Number(
      (
        await admin.query(
          "SELECT count(*) FROM pg_constraint WHERE contype='f' AND connamespace='public'::regnamespace",
        )
      ).rows[0].count,
    ),
  ).toBe(65);
  expect(
    Number(
      (await admin.query('SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL'))
        .rows[0].count,
    ),
  ).toBe(7);
  expect(
    (
      await admin.query(
        "SELECT enumlabel FROM pg_enum JOIN pg_type t ON t.oid=enumtypid WHERE t.typname='execution_status' ORDER BY enumsortorder",
      )
    ).rows.map((row) => row.enumlabel),
  ).toEqual([
    'REQUESTED',
    'DISPATCHING',
    'QUEUED',
    'IN_PROGRESS',
    'COMPLETED',
    'DISPATCH_ERROR',
    'UNKNOWN',
  ]);
});
test('seed dos veces: conteos exactos y sin GitHub, versiones ni ejecuciones inventadas', async () => {
  for (const [table, count] of Object.entries({
    plans: 3,
    organizations: 2,
    subscriptions: 2,
    users: 12,
    memberships: 12,
    projects: 4,
    environments: 10,
    approval_policies: 10,
    github_installations: 0,
    github_repositories: 0,
    github_workflows: 0,
    versions: 0,
    deployment_requests: 0,
    pipeline_executions: 0,
    sessions: 0,
  }))
    expect(Number((await admin.query(`SELECT count(*) FROM ${table}`)).rows[0].count), table).toBe(
      count,
    );
  expect(
    Number((await admin.query('SELECT count(DISTINCT role) FROM memberships')).rows[0].count),
  ).toBe(5);
  const hashes = await admin.query<{ password_hash: string; email: string }>(
    'SELECT password_hash,email FROM users',
  );
  for (const row of hashes.rows) {
    expect(row.email).toMatch(/\.example$/);
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
    expect(await verify(row.password_hash, password)).toBe(true);
  }
  expect(new Set(hashes.rows.map((row) => row.password_hash)).size).toBe(12);
});
test('planes, cuotas nulas, suscripciones y políticas iniciales correctas', async () => {
  const rows = (await admin.query('SELECT * FROM plans ORDER BY price_usd_cents')).rows;
  expect(
    rows.map((row) => [
      row.code,
      row.price_usd_cents,
      row.max_users,
      row.max_projects,
      row.max_repositories,
      row.max_monthly_executions,
    ]),
  ).toEqual([
    ['TEAM', 0, 5, 2, 2, 30],
    ['BUSINESS', 2900, 15, 8, 8, 150],
    ['ENTERPRISE', 19900, null, null, null, null],
  ]);
  expect(
    rows.map((row) => [
      row.advanced_analytics,
      row.report_exports,
      row.risk_intelligence,
      row.automated_risk_policies,
    ]),
  ).toEqual([
    [false, false, false, false],
    [true, true, false, false],
    [true, true, true, true],
  ]);
  expect(
    (
      await admin.query(
        'SELECT o.slug,p.code FROM organizations o JOIN subscriptions s ON s.organization_id=o.id JOIN plans p ON p.id=s.plan_id ORDER BY o.slug',
      )
    ).rows,
  ).toEqual([
    { slug: 'org-astera', code: 'BUSINESS' },
    { slug: 'org-faroware', code: 'TEAM' },
  ]);
  const policies = (
    await admin.query(
      'SELECT o.slug,e.code,p.required_approvals,p.prevent_self_approval,p.require_operator FROM approval_policies p JOIN environments e ON e.id=p.environment_id JOIN organizations o ON o.id=p.organization_id',
    )
  ).rows;
  for (const row of policies) {
    expect(row.required_approvals).toBe(
      row.code === 'DEVELOPMENT'
        ? 0
        : row.slug === 'org-astera' && row.code === 'PRODUCTION'
          ? 2
          : 1,
    );
    expect(row.prevent_self_approval && row.require_operator).toBe(true);
  }
});
test('sin contexto RLS deniega filas y el contexto Prisma se limita a una transacción, incluso al fallar', async () => {
  expect(await orm.projects.count()).toBe(0);
  expect(await withOrganization(astera, (tx) => tx.projects.count(), orm)).toBe(2);
  expect(await orm.projects.count()).toBe(0);
  expect(
    (await withOrganization(faroware, (tx) => tx.projects.findMany(), orm)).every(
      (row) => row.organization_id === faroware,
    ),
  ).toBe(true);
  await expect(
    withOrganization(
      astera,
      async () => {
        throw new Error('rollback fixture');
      },
      orm,
    ),
  ).rejects.toThrow('rollback fixture');
  expect(await orm.projects.count()).toBe(0);
});
test('RLS permite escribir la propia empresa y oculta UPDATE/DELETE ajenos', async () => {
  await transaction(async (c) => {
    expect((await c.query('SELECT DISTINCT organization_id FROM projects')).rows).toEqual([
      { organization_id: astera },
    ]);
    const id = await insert(c, 'projects', {
      organization_id: astera,
      name: 'Rollback fixture',
      slug: 'rollback-fixture',
      status: 'ACTIVE',
    });
    expect((await c.query('SELECT id FROM projects WHERE id=$1', [id])).rowCount).toBe(1);
    expect(
      (
        await c.query('UPDATE projects SET name=$1 WHERE organization_id=$2', [
          'unauthorized',
          faroware,
        ])
      ).rowCount,
    ).toBe(0);
    expect(
      (await c.query('DELETE FROM projects WHERE organization_id=$1', [faroware])).rowCount,
    ).toBe(0);
  }, astera);
});
test('RLS rechaza insertar filas de otra empresa', async () =>
  transaction(async (c) => {
    await denied(
      insert(c, 'projects', {
        organization_id: faroware,
        name: 'Denied',
        slug: 'denied',
        status: 'ACTIVE',
      }),
      '42501',
    );
  }, astera));
test('aplicación no es propietaria, superusuario ni BYPASSRLS y no puede hacer DDL o cambiar al migrador', async () => {
  const role = (
    await app.query(
      'SELECT rolsuper,rolbypassrls,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname=current_user',
    )
  ).rows[0];
  expect(Object.values(role)).toEqual([false, false, false, false]);
  expect(
    Number(
      (
        await app.query(
          "SELECT count(*) FROM pg_tables WHERE schemaname='public' AND tableowner=current_user",
        )
      ).rows[0].count,
    ),
  ).toBe(0);
  await denied(app.query('CREATE TABLE public.forbidden_fixture(id int)'), '42501');
  await denied(app.query('ALTER TABLE projects DISABLE ROW LEVEL SECURITY'), '42501');
  await denied(app.query('SET ROLE releasevantra_migrator'), '42501');
  await denied(app.query('SELECT * FROM users'), '42501');
  await denied(app.query('SELECT * FROM sessions'), '42501');
  expect((await app.query('SELECT * FROM plans')).rowCount).toBe(3);
});
for (const target of ['project_id', 'environment_id'] as const)
  test(`SQL directo rechaza solicitud con ${target} de otra organización`, async () =>
    transaction(async (c) => {
      const a = await fixture(c);
      const f = await fixture(c, 'org-faroware');
      await denied(
        insert(c, 'deployment_requests', {
          ...a.requestData,
          request_number: 2,
          [target]: target === 'project_id' ? f.project : f.env,
        }),
        '23503',
      );
    }));
test('SQL directo rechaza versión con repositorio ajeno', async () =>
  transaction(async (c) => {
    const a = await fixture(c);
    const f = await fixture(c, 'org-faroware');
    await denied(
      insert(c, 'versions', {
        organization_id: a.org,
        project_id: a.project,
        repository_id: f.repository,
        version_label: 'cross',
        commit_sha: 'b'.repeat(40),
        source_ref: 'main',
        verification_status: 'PENDING',
        created_by_membership_id: a.developer,
      }),
      '23503',
    );
  }));
test('SQL directo rechaza aprobación ajena', async () =>
  transaction(async (c) => {
    const a = await fixture(c);
    const f = await fixture(c, 'org-faroware');
    await denied(
      insert(c, 'approvals', {
        organization_id: a.org,
        deployment_request_id: f.request,
        approver_membership_id: a.approver,
        decision: 'APPROVED',
        decided_at: new Date(),
      }),
      '23503',
    );
  }));
test('SQL directo rechaza workflow habilitado en ambiente ajeno', async () =>
  transaction(async (c) => {
    const a = await fixture(c);
    const f = await fixture(c, 'org-faroware');
    await denied(
      insert(c, 'workflow_environment_permissions', {
        organization_id: a.org,
        workflow_id: a.workflow,
        environment_id: f.env,
        is_enabled: true,
      }),
      '23514',
    );
  }));
test('SQL directo rechaza ejecución sobre solicitud ajena', async () =>
  transaction(async (c) => {
    const a = await fixture(c);
    const f = await fixture(c, 'org-faroware');
    await denied(
      insert(c, 'pipeline_executions', { ...executionData(a), deployment_request_id: f.request }),
      '23503',
    );
  }));
test('una sola suscripción por organización', async () =>
  transaction(async (c) => {
    const sub = (await c.query('SELECT * FROM subscriptions LIMIT 1')).rows[0];
    await denied(
      insert(c, 'subscriptions', {
        organization_id: sub.organization_id,
        plan_id: sub.plan_id,
        status: 'ACTIVE',
        started_at: new Date(),
        current_period_start: new Date('2026-11-01Z'),
        current_period_end: new Date('2026-12-01Z'),
      }),
      '23505',
    );
  }));
test('no duplica consumo mensual y conserva reservas vinculadas', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    const execution = await insert(c, 'pipeline_executions', executionData(f));
    const usage = await insert(c, 'monthly_usage', {
      organization_id: f.org,
      period_start_utc: '2026-11-01',
      consumed_executions: 0,
      reserved_executions: 1,
    });
    const reservation = await insert(c, 'execution_quota_reservations', {
      organization_id: f.org,
      monthly_usage_id: usage,
      pipeline_execution_id: execution,
      status: 'RESERVED',
      reserved_at: new Date(),
    });
    expect(
      (
        await c.query(
          'SELECT monthly_usage_id,pipeline_execution_id FROM execution_quota_reservations WHERE id=$1',
          [reservation],
        )
      ).rows[0],
    ).toEqual({ monthly_usage_id: usage, pipeline_execution_id: execution });
    await denied(
      insert(c, 'monthly_usage', {
        organization_id: f.org,
        period_start_utc: '2026-11-01',
        consumed_executions: 0,
        reserved_executions: 0,
      }),
      '23505',
    );
  }));
for (const [table, values] of [
  [
    'monthly_usage',
    {
      organization_id: 'tenant',
      period_start_utc: '2026-11-01',
      consumed_executions: -1,
      reserved_executions: 0,
    },
  ],
  [
    'monthly_usage',
    {
      organization_id: 'tenant',
      period_start_utc: '2026-11-02',
      consumed_executions: 0,
      reserved_executions: 0,
    },
  ],
] as const)
  test(`CHECK ${JSON.stringify(values)} rechaza valores inválidos`, async () =>
    transaction(async (c) => {
      await denied(insert(c, table, { ...values, organization_id: astera }), '23514');
    }));
test('aprobadores distintos y sin duplicados', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    const data = {
      organization_id: f.org,
      deployment_request_id: f.request,
      approver_membership_id: f.approver,
      decision: 'APPROVED',
      decided_at: new Date(),
    };
    await insert(c, 'approvals', data);
    await denied(insert(c, 'approvals', data), '23505');
  }));
test('no autoaprobación ni modificación de decisiones históricas', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    await denied(
      insert(c, 'approvals', {
        organization_id: f.org,
        deployment_request_id: f.request,
        approver_membership_id: f.developer,
        decision: 'APPROVED',
        decided_at: new Date(),
      }),
      '23514',
    );
  }));
test('decisiones históricas inmutables por SQL directo', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    const id = await insert(c, 'approvals', {
      organization_id: f.org,
      deployment_request_id: f.request,
      approver_membership_id: f.approver,
      decision: 'APPROVED',
      decided_at: new Date(),
    });
    await denied(c.query("UPDATE approvals SET decision='REJECTED' WHERE id=$1", [id]), '23514');
  }));
test('intento numerado único por solicitud', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    await insert(c, 'pipeline_executions', { ...executionData(f), status: 'COMPLETED' });
    await denied(
      insert(c, 'pipeline_executions', { ...executionData(f), status: 'COMPLETED' }),
      '23505',
    );
  }));
test('UNKNOWN impide un segundo intento activo', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    await insert(c, 'pipeline_executions', { ...executionData(f), status: 'UNKNOWN' });
    await denied(
      insert(c, 'pipeline_executions', { ...executionData(f), attempt_number: 2 }),
      '23505',
    );
  }));
test('identificadores externos no pueden duplicarse', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    const existing = (
      await c.query('SELECT github_installation_id FROM github_installations WHERE id=$1', [
        f.installation,
      ])
    ).rows[0];
    await denied(
      insert(c, 'github_installations', {
        organization_id: faroware,
        github_installation_id: existing.github_installation_id,
        github_account_id: '123',
        github_account_login: 'fixture-only',
        github_account_type: 'ORGANIZATION',
        status: 'ACTIVE',
        installed_at: new Date(),
      }),
      '23505',
    );
  }));
test('FK RESTRICT conserva referencias históricas', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    await insert(c, 'pipeline_executions', executionData(f));
    await denied(c.query('DELETE FROM deployment_requests WHERE id=$1', [f.request]), '23503');
  }));
test('snapshot de solicitud no se reescribe', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    await denied(
      c.query('UPDATE deployment_requests SET required_approvals_snapshot=0 WHERE id=$1', [
        f.request,
      ]),
      '23514',
    );
  }));
test('webhook confirmado sin organización queda inaccesible para ambas empresas', async () => {
  // Commit in this disposable database so isolation cannot be confused with uncommitted visibility.
  const c = await admin.connect();
  let id: string;
  try {
    id = await insert(c, 'github_webhook_deliveries', {
      organization_id: null,
      github_delivery_id: randomUUID(),
      github_event: 'fixture-only',
      payload_hash: 'a'.repeat(64),
      status: 'RECEIVED',
      attempts: 0,
      received_at: new Date(),
    });
  } finally {
    c.release();
  }
  expect(
    (await admin.query('SELECT id FROM github_webhook_deliveries WHERE id=$1', [id!])).rowCount,
  ).toBe(1);
  for (const org of [astera, faroware])
    await transaction(async (tenant) => {
      expect(
        (await tenant.query('SELECT id FROM github_webhook_deliveries WHERE id=$1', [id])).rowCount,
      ).toBe(0);
    }, org);
});

test('sin contexto no permite escribir aunque el UUID de organización sea válido', async () => {
  await denied(
    app.query(
      "INSERT INTO projects(id,organization_id,name,slug,status) VALUES($1,$2,'Denied','no-context','ACTIVE')",
      [randomUUID(), astera],
    ),
    '42501',
  );
});

test('no se puede trasladar un registro a otra organización', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    await denied(
      c.query('UPDATE projects SET organization_id=$1 WHERE id=$2', [faroware, f.project]),
      '23514',
    );
  }));

test('versión utilizada conserva commit y referencia', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    await denied(
      c.query('UPDATE versions SET commit_sha=$1 WHERE id=$2', ['b'.repeat(40), f.version]),
      '23514',
    );
  }));

for (const score of [-1, 101])
  test(`riesgo ${score} queda fuera del rango permitido`, async () =>
    transaction(async (c) => {
      const f = await fixture(c);
      await denied(
        insert(c, 'risk_assessments', {
          organization_id: f.org,
          deployment_request_id: f.request,
          score,
          risk_level: 'LOW',
          factors: {},
          algorithm_version: 'fixture-only',
          recommendation: 'Fixture',
          policy_action: 'ALLOW',
          evaluated_at: new Date(),
        }),
        '23514',
      );
    }));

test('reintento no reutiliza clave de idempotencia', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    const execution = executionData(f);
    await insert(c, 'pipeline_executions', { ...execution, status: 'COMPLETED' });
    await denied(
      insert(c, 'pipeline_executions', {
        ...execution,
        attempt_number: 2,
        dispatch_correlation_id: randomUUID(),
      }),
      '23505',
    );
  }));

test('un nuevo intento conserva la evidencia del anterior', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    const previous = await insert(c, 'pipeline_executions', {
      ...executionData(f),
      status: 'COMPLETED',
      conclusion: 'failure',
    });
    await insert(c, 'pipeline_executions', { ...executionData(f), attempt_number: 2 });
    expect(
      (
        await c.query('SELECT attempt_number,conclusion FROM pipeline_executions WHERE id=$1', [
          previous,
        ])
      ).rows[0],
    ).toEqual({ attempt_number: 1, conclusion: 'failure' });
    await denied(
      c.query('UPDATE pipeline_executions SET attempt_number=3 WHERE id=$1', [previous]),
      '23514',
    );
  }));

test('no se reescribe el resultado de un intento terminado', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    const id = await insert(c, 'pipeline_executions', {
      ...executionData(f),
      status: 'COMPLETED',
      conclusion: 'failure',
    });
    await denied(
      c.query("UPDATE pipeline_executions SET conclusion='success' WHERE id=$1", [id]),
      '23514',
    );
  }));

test('Outbox se revierte con la operación, sin publicar ni alterar su evidencia', async () => {
  const id = randomUUID();
  await transaction(async (c) => {
    await insert(c, 'outbox_events', {
      id,
      organization_id: astera,
      event_type: 'FIXTURE',
      resource_type: 'PROJECT',
      resource_id: randomUUID(),
      payload: { action: 'CREATE', result: 'SUCCESS' },
      status: 'PENDING',
      attempts: 0,
    });
    expect((await c.query('SELECT id FROM outbox_events WHERE id=$1', [id])).rowCount).toBe(1);
  }, astera);
  expect((await admin.query('SELECT id FROM outbox_events WHERE id=$1', [id])).rowCount).toBe(0);
});
test('GRANT y REVOKE se verifican con la cuenta de permisos', async () => {
  const url = checkedUrl('A3_TEST_PERMISSION_URL');
  const permission = new Client({ connectionString: url });
  await permission.connect();
  try {
    await denied(permission.query('SELECT * FROM plans'), '42501');
    await admin.query('GRANT SELECT ON plans TO releasevantra_permission_test');
    expect((await permission.query('SELECT * FROM plans')).rowCount).toBe(3);
    await admin.query('REVOKE SELECT ON plans FROM releasevantra_permission_test');
    await denied(permission.query('SELECT * FROM plans'), '42501');
  } finally {
    await admin.query('REVOKE SELECT ON plans FROM releasevantra_permission_test');
    await permission.end();
  }
});

for (const connection of ['admin', 'app'] as const) {
  test(`incidente manual o con ejecución del mismo proyecto es válido (${connection})`, async () =>
    transaction(
      async (c) => {
        const f = await fixture(c);
        const execution = await insert(c, 'pipeline_executions', executionData(f));
        const manual = await insert(c, 'incidents', incidentData(f, null));
        const linked = await insert(c, 'incidents', incidentData(f, execution));
        expect(
          (await c.query('SELECT pipeline_execution_id FROM incidents WHERE id=$1', [manual]))
            .rows[0],
        ).toEqual({ pipeline_execution_id: null });
        await c.query("UPDATE incidents SET description='Updated fixture' WHERE id=$1", [linked]);
        expect(
          (
            await c.query('SELECT project_id,pipeline_execution_id FROM incidents WHERE id=$1', [
              linked,
            ])
          ).rows[0],
        ).toEqual({ project_id: f.project, pipeline_execution_id: execution });
      },
      connection === 'app' ? astera : undefined,
    ));

  test(`incidente rechaza ejecución de otro proyecto de la misma empresa (${connection})`, async () =>
    transaction(
      async (c) => {
        const f = await fixture(c);
        const execution = await insert(c, 'pipeline_executions', executionData(f));
        const other = (
          await c.query('SELECT id FROM projects WHERE organization_id=$1 AND id<>$2 LIMIT 1', [
            f.org,
            f.project,
          ])
        ).rows[0].id;
        await denied(
          insert(c, 'incidents', { ...incidentData(f, execution), project_id: other }),
          '23514',
        );
      },
      connection === 'app' ? astera : undefined,
    ));
}

test('actualizar proyecto de incidente vinculado se rechaza y conserva su asociación', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    const execution = await insert(c, 'pipeline_executions', executionData(f));
    const id = await insert(c, 'incidents', incidentData(f, execution));
    const other = (
      await c.query('SELECT id FROM projects WHERE organization_id=$1 AND id<>$2 LIMIT 1', [
        f.org,
        f.project,
      ])
    ).rows[0].id;
    await c.query('SAVEPOINT invalid_incident_change');
    await denied(c.query('UPDATE incidents SET project_id=$1 WHERE id=$2', [other, id]), '23514');
    await c.query('ROLLBACK TO SAVEPOINT invalid_incident_change');
    expect(
      (await c.query('SELECT project_id,pipeline_execution_id FROM incidents WHERE id=$1', [id]))
        .rows[0],
    ).toEqual({ project_id: f.project, pipeline_execution_id: execution });
  }));

test('actualizar ejecución de incidente no permite cambiarla por una de otro proyecto', async () =>
  transaction(async (c) => {
    const a = await fixture(c);
    const b = await fixture(c, 'org-astera', 1);
    const first = await insert(c, 'pipeline_executions', executionData(a));
    const other = await insert(c, 'pipeline_executions', executionData(b));
    const id = await insert(c, 'incidents', incidentData(a, first));
    await denied(
      c.query('UPDATE incidents SET pipeline_execution_id=$1 WHERE id=$2', [other, id]),
      '23514',
    );
  }));

test('incidente manual permite cambiar proyecto pero valida la ejecución al vincularla', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    const execution = await insert(c, 'pipeline_executions', executionData(f));
    const id = await insert(c, 'incidents', incidentData(f, null));
    const other = (
      await c.query('SELECT id FROM projects WHERE organization_id=$1 AND id<>$2 LIMIT 1', [
        f.org,
        f.project,
      ])
    ).rows[0].id;
    await c.query('UPDATE incidents SET project_id=$1 WHERE id=$2', [other, id]);
    expect(
      (await c.query('SELECT project_id,pipeline_execution_id FROM incidents WHERE id=$1', [id]))
        .rows[0],
    ).toEqual({ project_id: other, pipeline_execution_id: null });
    await denied(
      c.query('UPDATE incidents SET pipeline_execution_id=$1 WHERE id=$2', [execution, id]),
      '23514',
    );
  }));

test('incidente también rechaza una ejecución de otra organización', async () =>
  transaction(async (c) => {
    const a = await fixture(c);
    const b = await fixture(c, 'org-faroware');
    const execution = await insert(c, 'pipeline_executions', executionData(b));
    await denied(insert(c, 'incidents', incidentData(a, execution)), '23514');
  }));

for (const enabled of [true, false])
  test(`repositorio sin versiones no se mueve con permiso ${enabled ? 'activo' : 'deshabilitado'}`, async () =>
    transaction(async (c) => {
      // No version/request FK can mask the regression: this graph contains only workflow/permission.
      const f = await repositoryFixture(c);
      const id = await insert(c, 'workflow_environment_permissions', {
        organization_id: f.org,
        workflow_id: f.workflow,
        environment_id: f.env,
        is_enabled: enabled,
      });
      expect(
        (await c.query('SELECT id FROM versions WHERE repository_id=$1', [f.repository])).rowCount,
      ).toBe(0);
      const other = (
        await c.query('SELECT id FROM projects WHERE organization_id=$1 AND id<>$2 LIMIT 1', [
          f.org,
          f.project,
        ])
      ).rows[0].id;
      await c.query('SAVEPOINT invalid_repository_move');
      await denied(
        c.query('UPDATE github_repositories SET project_id=$1 WHERE id=$2', [other, f.repository]),
        '23514',
      );
      await c.query('ROLLBACK TO SAVEPOINT invalid_repository_move');
      expect(
        (
          await c.query(
            'SELECT r.project_id,e.project_id AS environment_project,p.is_enabled FROM workflow_environment_permissions p JOIN github_workflows w ON w.id=p.workflow_id JOIN github_repositories r ON r.id=w.repository_id JOIN environments e ON e.id=p.environment_id WHERE p.id=$1',
            [id],
          )
        ).rows[0],
      ).toEqual({ project_id: f.project, environment_project: f.project, is_enabled: enabled });
    }, astera));

test('repositorio conserva proyecto incluso sin permisos asociados', async () =>
  transaction(async (c) => {
    const f = await repositoryFixture(c);
    const other = (
      await c.query('SELECT id FROM projects WHERE organization_id=$1 AND id<>$2 LIMIT 1', [
        f.org,
        f.project,
      ])
    ).rows[0].id;
    await denied(
      c.query('UPDATE github_repositories SET project_id=$1 WHERE id=$2', [other, f.repository]),
      '23514',
    );
  }));

test('repositorio permite actualizar metadatos y asignar el mismo proyecto sin alterar permisos', async () =>
  transaction(async (c) => {
    const f = await repositoryFixture(c);
    const permission = await insert(c, 'workflow_environment_permissions', {
      organization_id: f.org,
      workflow_id: f.workflow,
      environment_id: f.env,
      is_enabled: true,
    });
    await c.query(
      "UPDATE github_repositories SET name='renamed-fixture',project_id=$1 WHERE id=$2",
      [f.project, f.repository],
    );
    expect(
      (await c.query('SELECT name,project_id FROM github_repositories WHERE id=$1', [f.repository]))
        .rows[0],
    ).toEqual({ name: 'renamed-fixture', project_id: f.project });
    expect(
      (
        await c.query(
          'SELECT environment_id,is_enabled FROM workflow_environment_permissions WHERE id=$1',
          [permission],
        )
      ).rows[0],
    ).toEqual({ environment_id: f.env, is_enabled: true });
  }, astera));

test('repositorio utilizado conserva proyecto y referencias históricas tras un intento de traslado', async () =>
  transaction(async (c) => {
    const f = await fixture(c);
    const other = (
      await c.query('SELECT id FROM projects WHERE organization_id=$1 AND id<>$2 LIMIT 1', [
        f.org,
        f.project,
      ])
    ).rows[0].id;
    await c.query('SAVEPOINT historical_repository_move');
    await denied(
      c.query('UPDATE github_repositories SET project_id=$1 WHERE id=$2', [other, f.repository]),
      '23514',
    );
    await c.query('ROLLBACK TO SAVEPOINT historical_repository_move');
    expect(
      (await c.query('SELECT project_id,repository_id FROM versions WHERE id=$1', [f.version]))
        .rows[0],
    ).toEqual({ project_id: f.project, repository_id: f.repository });
    expect(
      (
        await c.query(
          'SELECT project_id,version_id,workflow_id FROM deployment_requests WHERE id=$1',
          [f.request],
        )
      ).rows[0],
    ).toEqual({ project_id: f.project, version_id: f.version, workflow_id: f.workflow });
  }));
