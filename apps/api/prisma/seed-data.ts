import { randomUUID } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import type { PrismaClient } from '../src/generated/prisma/client.js';

const companies = [
  {
    slug: 'org-astera',
    name: 'Astera Digital',
    plan: 'BUSINESS',
    domain: 'astera.example',
    description: 'Aplicaciones empresariales y comercio electrónico.',
    members: [
      ['laura.montes', 'Laura', 'Montes', 'ADMIN'],
      ['diego.rios', 'Diego', 'Ríos', 'DEVELOPER'],
      ['valeria.cruz', 'Valeria', 'Cruz', 'DEVELOPER'],
      ['ana.serrano', 'Ana', 'Serrano', 'APPROVER'],
      ['martin.ortega', 'Martín', 'Ortega', 'APPROVER'],
      ['nora.campos', 'Nora', 'Campos', 'OPERATOR'],
      ['elena.paredes', 'Elena', 'Paredes', 'AUDITOR'],
    ],
    projects: [
      ['AST-P001', 'Atlas Orders API', 'Node.js + Express'],
      ['AST-P002', 'Mercury Commerce Portal', 'React + Vite'],
    ],
    environments: [
      ['DEVELOPMENT', 'Development', 0],
      ['STAGING', 'Staging', 1],
      ['PRODUCTION', 'Production', 2],
    ],
  },
  {
    slug: 'org-faroware',
    name: 'FaroWare Systems',
    plan: 'TEAM',
    domain: 'faroware.example',
    description: 'Sistemas para logística y almacenes.',
    members: [
      ['ricardo.solis', 'Ricardo', 'Solís', 'ADMIN'],
      ['camila.soto', 'Camila', 'Soto', 'DEVELOPER'],
      ['paula.vega', 'Paula', 'Vega', 'APPROVER'],
      ['andres.mora', 'Andrés', 'Mora', 'OPERATOR'],
      ['luz.herrera', 'Luz', 'Herrera', 'AUDITOR'],
    ],
    projects: [
      ['FAR-P001', 'Faro Inventory API', 'Node.js + Express'],
      ['FAR-P002', 'Dispatch Tracker', 'React + Vite'],
    ],
    environments: [
      ['DEVELOPMENT', 'Development', 0],
      ['PRODUCTION', 'Production', 1],
    ],
  },
] as const;

/** Trusted development bootstrap only; deliberately uses a separate administrative connection. */
export async function seedDatabase(database: PrismaClient, password: string) {
  if (password.length < 24)
    throw new Error('SEED_DEMO_PASSWORD debe ser un secreto local de al menos 24 caracteres.');
  const month = new Date();
  const periodStart = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth(), 1));
  const periodEnd = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1));
  await database.$transaction(
    async (db) => {
      for (const plan of [
        {
          code: 'TEAM',
          name: 'Team',
          description: 'Gestión y auditoría básicas.',
          price_usd_cents: 0,
          max_users: 5,
          max_projects: 2,
          max_repositories: 2,
          max_monthly_executions: 30,
          advanced_analytics: false,
          report_exports: false,
          risk_intelligence: false,
          automated_risk_policies: false,
        },
        {
          code: 'BUSINESS',
          name: 'Business',
          description: 'Analítica y reportes para equipos.',
          price_usd_cents: 2900,
          max_users: 15,
          max_projects: 8,
          max_repositories: 8,
          max_monthly_executions: 150,
          advanced_analytics: true,
          report_exports: true,
          risk_intelligence: false,
          automated_risk_policies: false,
        },
        {
          code: 'ENTERPRISE',
          name: 'Enterprise',
          description: 'Sin cuotas comerciales; con controles técnicos.',
          price_usd_cents: 19900,
          max_users: null,
          max_projects: null,
          max_repositories: null,
          max_monthly_executions: null,
          advanced_analytics: true,
          report_exports: true,
          risk_intelligence: true,
          automated_risk_policies: true,
        },
      ] as const) {
        await db.plans.upsert({
          where: { code: plan.code },
          create: { id: randomUUID(), ...plan, is_active: true },
          update: { ...plan },
        });
      }
      for (const company of companies) {
        const organization = await db.organizations.upsert({
          where: { slug: company.slug },
          update: {},
          create: {
            id: randomUUID(),
            slug: company.slug,
            name: company.name,
            description: company.description,
            industry: 'Software',
            timezone: 'America/Mexico_City',
            status: 'ACTIVE',
          },
        });
        const plan = await db.plans.findUniqueOrThrow({ where: { code: company.plan } });
        await db.subscriptions.upsert({
          where: { organization_id: organization.id },
          update: {},
          create: {
            id: randomUUID(),
            organization_id: organization.id,
            plan_id: plan.id,
            status: 'ACTIVE',
            started_at: month,
            current_period_start: periodStart,
            current_period_end: periodEnd,
          },
        });
        let adminId = '';
        let developerId = '';
        for (const [email, firstName, lastName, role] of company.members) {
          const address = `${email}@${company.domain}`;
          const existing = await db.users.findUnique({ where: { email: address } });
          const user =
            existing ??
            (await db.users.create({
              data: {
                id: randomUUID(),
                email: address,
                first_name: firstName,
                last_name: lastName,
                // 2 is Argon2id in the library's ambient const enum (incompatible with verbatimModuleSyntax imports).
                password_hash: await hash(password, {
                  algorithm: 2,
                  memoryCost: 19456,
                  timeCost: 2,
                  parallelism: 1,
                }),
                status: 'ACTIVE',
              },
            }));
          const membership = await db.memberships.upsert({
            where: {
              organization_id_user_id: { organization_id: organization.id, user_id: user.id },
            },
            update: {},
            create: {
              id: randomUUID(),
              organization_id: organization.id,
              user_id: user.id,
              role,
              status: 'ACTIVE',
              joined_at: month,
            },
          });
          if (role === 'ADMIN') adminId = membership.id;
          if (role === 'DEVELOPER' && !developerId) developerId = membership.id;
        }
        for (const [slug, name, technology] of company.projects) {
          const project = await db.projects.upsert({
            where: { organization_id_slug: { organization_id: organization.id, slug } },
            update: {},
            create: {
              id: randomUUID(),
              organization_id: organization.id,
              name,
              slug,
              technology,
              responsible_membership_id: developerId,
              status: 'ACTIVE',
            },
          });
          for (const [code, name, required] of company.environments) {
            const environment = await db.environments.upsert({
              where: { project_id_code: { project_id: project.id, code } },
              update: {},
              create: {
                id: randomUUID(),
                organization_id: organization.id,
                project_id: project.id,
                name,
                code,
                is_active: true,
              },
            });
            const policy = await db.approval_policies.findFirst({
              where: { environment_id: environment.id, is_active: true },
            });
            if (!policy)
              await db.approval_policies.create({
                data: {
                  id: randomUUID(),
                  organization_id: organization.id,
                  environment_id: environment.id,
                  required_approvals: required,
                  prevent_self_approval: true,
                  require_operator: true,
                  risk_threshold: null,
                  block_high_risk: false,
                  is_active: true,
                  created_by_membership_id: adminId,
                },
              });
          }
        }
      }
    },
    { timeout: 60_000 },
  );
}
