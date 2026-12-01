import type { MembershipRole } from '@releasevantra/shared';
import type { IdentityStore } from '../identity/identity-store.js';
import type { AuthenticatedRequest } from '../identity/rbac.js';
import { tokenHash } from '../identity/tokens.js';
import type { Page } from '../business/validation.js';
import { pageArgs } from '../business/validation.js';
import { memberListSchema, invitationListSchema } from './memberships.validation.js';

export class MembershipsService {
  constructor(private readonly store: Pick<IdentityStore, 'call'>) {}
  async list(
    identity: AuthenticatedRequest,
    page: Page,
    id: string | null = null,
    invitations = false,
  ) {
    const result = (invitations ? invitationListSchema : memberListSchema).safeParse(
      await this.store.call('businessMembers', [
        tokenHash(identity.token),
        id,
        pageArgs(page).skip,
        page.limit,
        invitations,
      ]),
    );
    if (!result.success) throw new Error('Respuesta de membresías fuera de contrato.');
    return { ...result.data, ...page };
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
