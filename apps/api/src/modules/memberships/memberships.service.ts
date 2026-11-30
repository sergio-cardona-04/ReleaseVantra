import { z } from 'zod';
import type { MembershipRole } from '@releasevantra/shared';
import { IdentityStore } from '../identity/identity-store.js';
import type { AuthenticatedRequest } from '../identity/rbac.js';
import { tokenHash } from '../identity/tokens.js';
import type { Page } from '../business/validation.js';
import { pageArgs } from '../business/validation.js';

export class MembershipsService {
  constructor(private readonly store: IdentityStore) {}
  async list(
    identity: AuthenticatedRequest,
    page: Page,
    id: string | null = null,
    invitations = false,
  ) {
    const result = z
      .object({ items: z.array(z.record(z.string(), z.unknown())), total: z.number() })
      .parse(
        await this.store.call('businessMembers', [
          tokenHash(identity.token),
          id,
          pageArgs(page).skip,
          page.limit,
          invitations,
        ]),
      );
    return { ...result, ...page };
  }
  change(
    identity: AuthenticatedRequest,
    id: string,
    action: 'role' | 'revoke' | 'reactivate',
    role: MembershipRole | null = null,
  ) {
    return this.store.call('businessMemberChange', [tokenHash(identity.token), id, action, role]);
  }
}
