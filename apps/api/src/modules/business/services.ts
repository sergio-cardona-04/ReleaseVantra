import { createDatabaseClient } from '../../infrastructure/database/client.js';
import { requireHttpDatabaseUrl } from '../../config/auth.js';
import { HttpError } from '../identity/errors.js';
import { IdentityStore } from '../identity/identity-store.js';
import { BusinessTransactions } from './context.js';
import { MembershipsService } from '../memberships/memberships.service.js';
import { SubscriptionsService } from '../subscriptions/subscriptions.service.js';
import { QuotasService } from '../quotas/quotas.service.js';
import { ProjectsService } from '../projects/projects.service.js';
import { VersionsService } from '../versions/versions.service.js';
import { IncidentsService } from '../incidents/incidents.service.js';
import { ApprovalPoliciesService } from '../approval-policies/approval-policies.service.js';
import { DeploymentRequestsService } from '../deployment-requests/deployment-requests.service.js';
import { ApprovalsService } from '../approvals/approvals.service.js';
import { GitHubService } from '../github/github.service.js';
import type { GitHubClient } from '../github/github.client.js';

export function createBusinessServices(
  transactions: BusinessTransactions,
  store: IdentityStore,
  githubClient?: GitHubClient,
) {
  return {
    members: new MembershipsService(store),
    subscriptions: new SubscriptionsService(transactions, store),
    quotas: new QuotasService(transactions),
    projects: new ProjectsService(transactions),
    versions: new VersionsService(transactions),
    incidents: new IncidentsService(transactions),
    policies: new ApprovalPoliciesService(transactions),
    requests: new DeploymentRequestsService(transactions),
    approvals: new ApprovalsService(transactions),
    github: new GitHubService(transactions, githubClient ? () => githubClient : undefined),
  };
}
export type BusinessServices = ReturnType<typeof createBusinessServices>;
let services: BusinessServices | undefined;
let close: (() => Promise<void>) | undefined;
export function getBusinessServices() {
  if (!services) {
    try {
      const database = createDatabaseClient(
        requireHttpDatabaseUrl(process.env.DATABASE_URL, 'releasevantra_app'),
      );
      const store = new IdentityStore(
        requireHttpDatabaseUrl(process.env.AUTH_DATABASE_URL, 'releasevantra_auth'),
      );
      services = createBusinessServices(new BusinessTransactions(database), store);
      close = async () => {
        await store.close();
        await database.$disconnect();
      };
    } catch {
      throw new HttpError(
        503,
        'SERVICE_UNAVAILABLE',
        'El servicio empresarial no está configurado.',
      );
    }
  }
  return services;
}
export async function closeBusinessServices() {
  await close?.();
  services = undefined;
  close = undefined;
}
