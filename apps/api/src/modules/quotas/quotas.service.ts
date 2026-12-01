import type { AuthenticatedRequest } from '../identity/rbac.js';
import {
  BusinessTransactions,
  conflict,
  event,
  missing,
  type BusinessContext,
} from '../business/context.js';

export const utcMonth = (date: Date) =>
  new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 1));
const budget = (used: number, limit: number | null, enabled: boolean) => ({
  used,
  limit,
  remaining: limit === null ? null : Math.max(0, limit - used),
  state: !enabled
    ? ('SUSPENDED' as const)
    : limit === null
      ? ('UNLIMITED' as const)
      : used > limit
        ? ('EXCEEDED' as const)
        : used === limit
          ? ('FULL' as const)
          : ('AVAILABLE' as const),
});
export async function databaseMonth(context: BusinessContext) {
  const [row] = await context.tx.$queryRaw<
    { month: Date }[]
  >`SELECT date_trunc('month',clock_timestamp() AT TIME ZONE 'UTC')::date AS month`;
  return missing(row).month;
}
export async function quotaSnapshot(context: BusinessContext) {
  const { tx, organizationId } = context;
  const subscription = missing(
    await tx.subscriptions.findFirst({
      where: { organization_id: organizationId },
      include: { plans: true },
    }),
  );
  const month = await databaseMonth(context);
  const [members, invitations, projects, repositories, usage] = await Promise.all([
    tx.memberships.count({ where: { status: 'ACTIVE' } }),
    tx.$queryRaw<
      { count: number }[]
    >`SELECT count(*)::integer AS count FROM public.organization_invitations WHERE status='PENDING' AND expires_at>clock_timestamp()`.then(
      (rows) => missing(rows[0]).count,
    ),
    tx.projects.count({ where: { status: 'ACTIVE' } }),
    tx.github_repositories.count({ where: { status: { not: 'UNLINKED' } } }),
    tx.monthly_usage.findFirst({ where: { period_start_utc: month } }),
  ]);
  const plan = subscription.plans;
  const enabled = subscription.status === 'ACTIVE' && plan.is_active;
  const consumed = usage?.consumed_executions ?? 0,
    reserved = usage?.reserved_executions ?? 0;
  return {
    subscription,
    month: month.toISOString().slice(0, 10),
    users: {
      ...budget(members + invitations, plan.max_users, enabled),
      activeMembers: members,
      pendingInvitations: invitations,
    },
    projects: budget(projects, plan.max_projects, enabled),
    repositories: budget(repositories, plan.max_repositories, enabled),
    executions: {
      ...budget(consumed + reserved, plan.max_monthly_executions, enabled),
      consumed,
      reserved,
    },
  };
}
export async function requireCapacity(
  context: BusinessContext,
  resource: 'projects' | 'repositories',
) {
  const snapshot = await quotaSnapshot(context);
  const quota = snapshot[resource];
  if (
    snapshot.subscription.status !== 'ACTIVE' ||
    (quota.limit !== null && quota.used >= quota.limit)
  )
    conflict(`No hay capacidad disponible para ${resource}.`);
}
export class QuotasService {
  constructor(private readonly transactions: BusinessTransactions) {}
  read(identity: AuthenticatedRequest) {
    return this.transactions.run(identity, 'quota.read', false, quotaSnapshot);
  }
  // Internal only. A5 exposes no reservation/dispatch HTTP routes.
  reserve(identity: AuthenticatedRequest, executionId: string) {
    return this.transactions.run(identity, 'execution.start', true, async (context) => {
      const { tx, organizationId } = context;
      await tx.$queryRaw`SELECT id FROM public.pipeline_executions WHERE id=${executionId}::uuid FOR UPDATE`;
      const execution = missing(
        await tx.pipeline_executions.findFirst({ where: { id: executionId } }),
      );
      const existing = await tx.execution_quota_reservations.findFirst({
        where: { pipeline_execution_id: executionId },
      });
      if (existing) {
        if (existing.status === 'RELEASED') conflict('Una reserva liberada no puede reutilizarse.');
        return existing;
      }
      if (
        execution.status !== 'REQUESTED' ||
        execution.github_run_id !== null ||
        execution.started_at !== null
      )
        conflict('La ejecución no admite una nueva reserva.');
      const snapshot = await quotaSnapshot(context);
      if (
        snapshot.executions.limit !== null &&
        snapshot.executions.used >= snapshot.executions.limit
      )
        conflict('Se alcanzó la cuota mensual de ejecuciones.');
      const month = new Date(snapshot.month + 'T00:00:00.000Z');
      const usage = await tx.monthly_usage.upsert({
        where: {
          organization_id_period_start_utc: {
            organization_id: organizationId,
            period_start_utc: month,
          },
        },
        create: {
          organization_id: organizationId,
          period_start_utc: month,
          reserved_executions: 1,
        },
        update: { reserved_executions: { increment: 1 } },
      });
      const reservation = await tx.execution_quota_reservations.create({
        data: {
          organization_id: organizationId,
          monthly_usage_id: usage.id,
          pipeline_execution_id: executionId,
          status: 'RESERVED',
          reserved_at: new Date(),
        },
      });
      await event(context, 'execution_quota', reservation.id, 'reserve');
      return reservation;
    });
  }
  settle(identity: AuthenticatedRequest, executionId: string, action: 'consume' | 'release') {
    return this.transactions.run(
      identity,
      'execution.start',
      action === 'consume',
      async (context) => {
        const { tx } = context;
        await tx.$queryRaw`SELECT id FROM public.pipeline_executions WHERE id=${executionId}::uuid FOR UPDATE`;
        const execution = missing(
          await tx.pipeline_executions.findFirst({ where: { id: executionId } }),
        );
        const reservation = missing(
          await tx.execution_quota_reservations.findFirst({
            where: { pipeline_execution_id: executionId },
          }),
        );
        const finalStatus = action === 'consume' ? 'CONSUMED' : 'RELEASED';
        if (reservation.status === finalStatus) return reservation;
        if (reservation.status !== 'RESERVED') conflict('La reserva ya está finalizada.');
        if (
          action === 'consume' &&
          (execution.github_run_id === null ||
            !['QUEUED', 'IN_PROGRESS', 'COMPLETED'].includes(execution.status))
        )
          conflict('Se requiere evidencia de aceptación de GitHub para consumir.');
        if (
          action === 'release' &&
          (execution.status !== 'DISPATCH_ERROR' ||
            execution.github_run_id !== null ||
            execution.started_at !== null)
        )
          conflict('Solo puede liberarse un fallo de dispatch sin evidencia de ejecución.');
        const now = new Date();
        await tx.monthly_usage.update({
          where: { id: reservation.monthly_usage_id },
          data: {
            reserved_executions: { decrement: 1 },
            ...(action === 'consume'
              ? { consumed_executions: { increment: 1 }, last_execution_at: now }
              : {}),
          },
        });
        const result = await tx.execution_quota_reservations.update({
          where: { id: reservation.id },
          data: {
            status: finalStatus,
            ...(action === 'consume' ? { consumed_at: now } : { released_at: now }),
          },
        });
        await event(context, 'execution_quota', reservation.id, action);
        return result;
      },
    );
  }
}
