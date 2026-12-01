import { createHash, randomBytes } from 'node:crypto';
import type { AuthenticatedRequest } from '../identity/rbac.js';
import { tokenHash } from '../identity/tokens.js';
import { HttpError } from '../identity/errors.js';
import { BusinessTransactions, conflict, event } from '../business/context.js';
import type { GitHubClient } from './github.client.js';
import { wire } from './github.context.js';

export class GitHubConnectionService {
  constructor(
    private readonly transactions: BusinessTransactions,
    private readonly client: () => GitHubClient,
  ) {}
  async start(identity: AuthenticatedRequest, installationId: string) {
    return this.transactions.run(identity, 'github.manage', true, async (context) => {
      const client = this.client(),
        state = randomBytes(32).toString('base64url'),
        verifier = randomBytes(32).toString('base64url');
      await context.tx.github_connection_attempts.create({
        data: {
          organization_id: context.organizationId,
          actor_membership_id: context.actor.id,
          actor_user_id: context.actor.userId,
          session_digest: tokenHash(identity.token),
          state_digest: tokenHash(state),
          installation_external_id: BigInt(installationId),
          pkce_ciphertext: client.seal(verifier),
          expires_at: new Date(Date.now() + 600000),
        },
      });
      const url = new URL('https://github.com/login/oauth/authorize');
      url.search = new URLSearchParams({
        client_id: client.config.clientId,
        redirect_uri: client.config.callbackUrl,
        state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
      }).toString();
      return {
        authorizationUrl: url.href,
        installationUrl: `https://github.com/apps/${client.config.slug}/installations/new`,
        expiresIn: 600,
      };
    });
  }
  async callback(identity: AuthenticatedRequest, state: string, code: string) {
    const attempt = await this.transactions.run(
      identity,
      'github.manage',
      true,
      async (context) => {
        const row = await context.tx.github_connection_attempts.findFirst({
          where: {
            state_digest: tokenHash(state),
            session_digest: tokenHash(identity.token),
            actor_user_id: context.actor.userId,
            actor_membership_id: context.actor.id,
            purpose: 'CONNECT',
            consumed_at: null,
            expires_at: { gt: new Date() },
          },
        });
        if (!row?.pkce_ciphertext)
          throw new HttpError(
            403,
            'GITHUB_STATE_INVALID',
            'El intento de conexión ya no es válido.',
          );
        const changed = await context.tx.github_connection_attempts.updateMany({
          where: { id: row.id, consumed_at: null },
          data: { consumed_at: new Date(), pkce_ciphertext: null },
        });
        if (changed.count !== 1)
          throw new HttpError(
            403,
            'GITHUB_STATE_INVALID',
            'El intento de conexión ya no es válido.',
          );
        return row;
      },
    );
    // No SQL transaction survives the OAuth exchange or authority checks.
    const client = this.client();
    const proof = await client.authorize(
      code,
      client.open(attempt.pkce_ciphertext!),
      attempt.installation_external_id.toString(),
    );
    const result = await this.transactions.run(identity, 'github.manage', true, async (context) => {
      if (attempt.expires_at.getTime() <= Date.now())
        throw new HttpError(403, 'GITHUB_STATE_INVALID', 'El intento de conexión ya no es válido.');
      const remote = proof.installation;
      const existing = await context.tx.github_installations.findFirst({
        where: { github_installation_id: BigInt(remote.id) },
      });
      if (
        existing &&
        (existing.github_account_id.toString() !== remote.account.id ||
          existing.github_account_type !==
            (remote.account.type === 'User' ? 'USER' : 'ORGANIZATION'))
      )
        conflict('La identidad de la instalación no puede reemplazarse.');
      const data = {
        github_account_login: remote.account.login,
        status: 'ACTIVE' as const,
        suspended_at: null,
      };
      if (
        existing &&
        existing.status === 'ACTIVE' &&
        existing.github_account_login === data.github_account_login
      )
        return existing;
      const installation = existing
        ? await context.tx.github_installations.update({
            where: { id: existing.id },
            data: {
              ...data,
              integration_revision: { increment: 1 },
              linked_by_github_user_id: BigInt(proof.githubUserId),
              last_sync_at: new Date(),
            },
          })
        : await context.tx.github_installations.create({
            data: {
              ...data,
              organization_id: context.organizationId,
              github_installation_id: BigInt(remote.id),
              github_account_id: BigInt(remote.account.id),
              github_account_type: remote.account.type === 'User' ? 'USER' : 'ORGANIZATION',
              installed_at: new Date(remote.created_at),
              last_sync_at: new Date(),
              linked_by_github_user_id: BigInt(proof.githubUserId),
            },
          });
      await event(context, 'github_installation', installation.id, 'link', {
        externalId: remote.id,
        githubUserId: proof.githubUserId,
        previousStatus: existing?.status ?? null,
        status: installation.status,
      });
      return installation;
    });
    return wire(result);
  }
}
