import { Pool } from 'pg';
import { databaseError } from './errors.js';
import { requireHttpDatabaseUrl } from '../../config/auth.js';

const queries = {
  businessMembers:
    'SELECT identity.business_members($1,$2::uuid,$3::integer,$4::integer,$5::boolean) AS result',
  businessMemberChange:
    'SELECT identity.business_member_change($1,$2::uuid,$3,$4::membership_role) AS result',
  businessSubscriptionChange:
    'SELECT identity.business_subscription_change($1,$2,$3::plan_code,$4) AS result',
  profile: 'SELECT identity.profile($1) AS result',
  register: 'SELECT identity.register($1::jsonb,$2::jsonb,$3,$4) AS result',
  login: 'SELECT identity.login($1::uuid,$2,$3,$4) AS result',
  logout: 'SELECT identity.logout($1) AS result',
  activate: 'SELECT identity.activate($1,$2::uuid) AS result',
  createOrganization: 'SELECT identity.create_organization($1,$2::jsonb) AS result',
  issueInvitation:
    'SELECT identity.issue_invitation($1,$2::uuid,$3,$4::membership_role,$5) AS result',
  previewInvitation: 'SELECT identity.preview_invitation($1) AS result',
  acceptInvitation: 'SELECT identity.accept_invitation($1,$2,$3::jsonb,$4,$5) AS result',
} as const;

export class IdentityStore {
  private readonly pool: Pool;
  constructor(url: string) {
    this.pool = new Pool({
      connectionString: requireHttpDatabaseUrl(url, 'releasevantra_auth'),
      max: 4,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 30000,
    });
    this.pool.on('error', () => console.error('[identity] Conexión de identidad interrumpida.'));
  }
  async call(operation: keyof typeof queries, values: unknown[]): Promise<unknown> {
    try {
      return (await this.pool.query<{ result: unknown }>(queries[operation], values)).rows[0]
        ?.result;
    } catch (error) {
      return databaseError(error);
    }
  }
  async credentials(email: string) {
    try {
      return (
        await this.pool.query<{ id: string; password_hash: string; status: string }>(
          'SELECT * FROM identity.credentials($1)',
          [email],
        )
      ).rows[0];
    } catch (error) {
      return databaseError(error);
    }
  }
  async close() {
    await this.pool.end();
  }
}
