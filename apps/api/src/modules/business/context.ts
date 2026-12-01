import { z } from 'zod';
import type { Prisma, PrismaClient } from '../../generated/prisma/client.js';
import { withOrganization } from '../../infrastructure/database/client.js';
import { HttpError, databaseError } from '../identity/errors.js';
import { can, type AuthenticatedRequest, type Capability } from '../identity/rbac.js';
import { tokenHash } from '../identity/tokens.js';
import { membershipRoles } from '@releasevantra/shared';

const actorSchema = z.object({ id: z.uuid(), userId: z.uuid(), role: z.enum(membershipRoles) });
export interface BusinessContext {
  tx: Prisma.TransactionClient;
  organizationId: string;
  actor: z.infer<typeof actorSchema>;
}
export class BusinessTransactions {
  constructor(readonly database: PrismaClient) {}
  async run<T>(
    identity: AuthenticatedRequest,
    capability: Capability,
    write: boolean,
    work: (context: BusinessContext) => Promise<T>,
  ) {
    const active = identity.profile.activeOrganization;
    if (!active)
      throw new HttpError(403, 'ORGANIZATION_REQUIRED', 'Selecciona una organización autorizada.');
    try {
      return await withOrganization(
        active.id,
        async (tx) => {
          const rows = await tx.$queryRaw<
            { actor: unknown }[]
          >`SELECT public.authorize_business(${tokenHash(identity.token)},${active.id}::uuid,${write}) AS actor`;
          const actor = actorSchema.parse(rows[0]?.actor);
          if (!can(actor.role, capability))
            throw new HttpError(403, 'FORBIDDEN', 'Tu rol no permite esta operación.');
          return work({ tx, organizationId: active.id, actor });
        },
        this.database,
      );
    } catch (error) {
      if (error instanceof HttpError) throw error;
      return businessError(error);
    }
  }
}
export function businessError(error: unknown): never {
  // Prisma adapters wrap SQLSTATE. Inspect codes only, never expose messages or SQL.
  function codeOf(value: unknown, depth = 0): string | undefined {
    if (!value || typeof value !== 'object' || depth > 5) return;
    const record = value as Record<string, unknown>;
    for (const key of ['code', 'originalCode', 'sqlState']) {
      const code = record[key];
      if (
        typeof code === 'string' &&
        /^(RV\d{3}|23\d{3}|40001|40P01|P2002|P2003|P2034)$/.test(code)
      )
        return code;
    }
    for (const key of ['meta', 'driverAdapterError', 'cause']) {
      const code = codeOf(record[key], depth + 1);
      if (code) return code;
    }
  }
  const code = codeOf(error);
  if (['P2002', 'P2003', 'P2034', '23514', '40001', '40P01'].includes(code ?? ''))
    throw new HttpError(
      409,
      'CONFLICT',
      'La operación entra en conflicto con los recursos o su estado.',
    );
  return databaseError({ code });
}
export function missing<T>(value: T | null | undefined): T {
  if (value === null || value === undefined)
    throw new HttpError(404, 'NOT_FOUND', 'El recurso no está disponible.');
  return value;
}
export function conflict(message: string): never {
  throw new HttpError(409, 'CONFLICT', message);
}
export async function event(
  context: BusinessContext,
  resourceType: string,
  resourceId: string,
  action: string,
  metadata: Prisma.InputJsonObject = {},
) {
  await context.tx.outbox_events.create({
    data: {
      organization_id: context.organizationId,
      event_type: `${resourceType}.${action}`,
      resource_type: resourceType,
      resource_id: resourceId,
      actor_user_id: context.actor.userId,
      actor_membership_id: context.actor.id,
      payload: { action, result: 'SUCCESS', metadata },
      status: 'PENDING',
    },
  });
}
export async function assignee(
  context: BusinessContext,
  id: string | null | undefined,
  roles: readonly string[],
) {
  if (!id) return;
  const member = missing(
    await context.tx.memberships.findFirst({
      where: { id, organization_id: context.organizationId },
    }),
  );
  if (member.status !== 'ACTIVE' || !roles.includes(member.role))
    conflict('El responsable debe tener una membresía activa y un rol autorizado.');
}
export async function activeProject(context: BusinessContext, id: string) {
  const project = missing(
    await context.tx.projects.findFirst({ where: { id, organization_id: context.organizationId } }),
  );
  if (project.status !== 'ACTIVE') conflict('El proyecto debe estar activo para esta operación.');
  return project;
}
