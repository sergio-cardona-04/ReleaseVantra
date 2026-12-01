import type { PlanCode } from '@releasevantra/shared';
import type { AuthenticatedRequest } from '../identity/rbac.js';
import { IdentityStore } from '../identity/identity-store.js';
import { tokenHash } from '../identity/tokens.js';
import { BusinessTransactions } from '../business/context.js';
import { pageArgs, pageResult, type Page } from '../business/validation.js';
import { quotaSnapshot } from '../quotas/quotas.service.js';
export class SubscriptionsService {
  constructor(
    private readonly transactions: BusinessTransactions,
    private readonly store: IdentityStore,
  ) {}
  read(identity: AuthenticatedRequest) {
    return this.transactions.run(identity, 'subscription.read', false, async (context) => ({
      ...(await quotaSnapshot(context)),
      simulated: true,
    }));
  }
  history(identity: AuthenticatedRequest, page: Page) {
    return this.transactions.run(identity, 'subscription.read', false, async ({ tx }) => {
      const [items, total] = await Promise.all([
        tx.subscription_changes.findMany({
          ...pageArgs(page),
          orderBy: [{ changed_at: 'desc' }, { id: 'desc' }],
          include: {
            plans_subscription_changes_new_plan_idToplans: { select: { code: true, name: true } },
            plans_subscription_changes_previous_plan_idToplans: {
              select: { code: true, name: true },
            },
          },
        }),
        tx.subscription_changes.count(),
      ]);
      return pageResult(items, total, page);
    });
  }
  change(
    identity: AuthenticatedRequest,
    action: 'change-plan' | 'suspend' | 'reactivate',
    plan: PlanCode | null,
    reason: string | null,
  ) {
    return this.store.call('businessSubscriptionChange', [
      tokenHash(identity.token),
      action,
      plan,
      reason,
    ]);
  }
}
