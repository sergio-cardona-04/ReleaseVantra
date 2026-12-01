/** Salud del proceso HTTP; no representa disponibilidad de servicios externos. */
export interface HealthResponse {
  status: 'ok';
}

export const membershipRoles = ['ADMIN', 'DEVELOPER', 'APPROVER', 'OPERATOR', 'AUDITOR'] as const;
export type MembershipRole = (typeof membershipRoles)[number];
export type PlanCode = 'TEAM' | 'BUSINESS' | 'ENTERPRISE';

export interface OrganizationIdentity {
  id: string;
  name: string;
  slug: string;
  role: MembershipRole;
  membershipId: string;
}

export interface AuthProfile {
  user: { id: string; firstName: string; lastName: string; email: string; emailVerified: boolean };
  organizations: OrganizationIdentity[];
  activeOrganization: OrganizationIdentity | null;
  session: { expiresAt: string };
}

export interface PublicPlan {
  code: PlanCode;
  name: string;
  priceUsdCents: number;
  maxUsers: number | null;
}

export interface OrganizationRegistration {
  name: string;
  slug: string;
  industry: string;
  description?: string | undefined;
  timezone: string;
  plan: PlanCode;
}

export interface PersonRegistration {
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  confirmation: string;
}

/** A5 REST uses SQL field names for persisted resources and ISO-8601 timestamps. */
export interface PageResponse<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
}
export type ProjectStatus = 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
export type IncidentStatus = 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'CLOSED';
export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export interface ProjectInput {
  name: string;
  slug: string;
  description?: string | null;
  technology?: string | null;
  responsibleMembershipId?: string | null;
}
export interface ProjectResource {
  id: string;
  organization_id: string;
  name: string;
  slug: string;
  description: string | null;
  technology: string | null;
  responsible_membership_id: string | null;
  status: ProjectStatus;
  created_at: string;
  updated_at: string;
}
export interface MemberResource {
  id: string;
  user_id: string;
  first_name: string;
  last_name: string;
  email: string;
  role: MembershipRole;
  status: 'ACTIVE' | 'INVITED' | 'REVOKED';
  joined_at: string | null;
  revoked_at: string | null;
  user_status: 'ACTIVE' | 'SUSPENDED' | 'DISABLED';
}
export interface QuotaBudget {
  used: number;
  limit: number | null;
  remaining: number | null;
  state: 'AVAILABLE' | 'FULL' | 'EXCEEDED' | 'UNLIMITED' | 'SUSPENDED';
}
export interface PlanResource {
  id: string;
  code: PlanCode;
  name: string;
  description: string;
  price_usd_cents: number;
  max_users: number | null;
  max_projects: number | null;
  max_repositories: number | null;
  max_monthly_executions: number | null;
  advanced_analytics: boolean;
  report_exports: boolean;
  risk_intelligence: boolean;
  automated_risk_policies: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}
export interface SubscriptionResource {
  id: string;
  organization_id: string;
  plan_id: string;
  status: 'ACTIVE' | 'SUSPENDED' | 'CANCELLED';
  started_at: string;
  current_period_start: string;
  current_period_end: string;
  suspended_at: string | null;
  created_at: string;
  updated_at: string;
  plans: PlanResource;
}
export interface QuotaSnapshot {
  subscription: SubscriptionResource;
  month: string;
  users: QuotaBudget & { activeMembers: number; pendingInvitations: number };
  projects: QuotaBudget;
  repositories: QuotaBudget;
  executions: QuotaBudget & { consumed: number; reserved: number };
}
export interface EnvironmentResource {
  id: string;
  organization_id: string;
  project_id: string;
  name: string;
  code: 'DEVELOPMENT' | 'STAGING' | 'PRODUCTION';
  github_environment_name: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}
export interface SubscriptionChangeResource {
  id: string;
  organization_id: string;
  subscription_id: string;
  previous_plan_id: string | null;
  new_plan_id: string;
  change_type: 'UPGRADE' | 'DOWNGRADE' | 'SUSPEND' | 'REACTIVATE';
  changed_by_membership_id: string;
  reason: string | null;
  changed_at: string;
}
export interface VersionInput {
  repositoryId: string;
  versionLabel: string;
  commitSha: string;
  sourceRef: string;
  releaseNotes?: string | null;
}
export interface VersionResource {
  id: string;
  organization_id: string;
  project_id: string;
  repository_id: string;
  version_label: string;
  commit_sha: string;
  source_ref: string;
  release_notes: string | null;
  verification_status: 'PENDING' | 'VERIFIED' | 'INVALID';
  created_by_membership_id: string;
  created_at: string;
}
export interface IncidentInput {
  projectId: string;
  pipelineExecutionId?: string;
  title: string;
  description: string;
  severity: RiskLevel;
  assignedToMembershipId?: string | null;
}
export interface IncidentResource {
  id: string;
  organization_id: string;
  project_id: string;
  pipeline_execution_id: string | null;
  title: string;
  description: string;
  severity: RiskLevel;
  status: IncidentStatus;
  assigned_to_membership_id: string | null;
  created_by_membership_id: string;
  resolution_notes: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
}

/** A6 business authorization only; APPROVED does not represent a pipeline execution. */
export type DeploymentRequestStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'CANCELLED';
export interface ApprovalPolicyInput {
  environmentId: string;
  requiredApprovals: number;
  preventSelfApproval?: true;
  requireOperator?: boolean;
  riskThreshold?: number | null;
  blockHighRisk?: boolean;
  isActive?: boolean;
}
export interface ApprovalPolicyResource {
  id: string;
  organization_id: string;
  environment_id: string;
  required_approvals: number;
  prevent_self_approval: boolean;
  require_operator: boolean;
  risk_threshold: number | null;
  block_high_risk: boolean;
  is_active: boolean;
  created_by_membership_id: string;
  created_at: string;
  updated_at: string;
}
export interface ApprovalPolicySnapshot {
  schemaVersion: 1;
  policyId: string;
  policyUpdatedAt: string;
  requiredApprovals: number;
  preventSelfApproval: true;
  requireOperator: boolean;
  riskThreshold: number | null;
  blockHighRisk: boolean;
  workflowPermissionId: string;
  verificationStatus: 'VERIFIED';
}
export interface DeploymentRequestInput {
  projectId: string;
  environmentId: string;
  versionId: string;
  workflowId: string;
  idempotencyKey: string;
  title: string;
  justification: string;
}
export interface DeploymentRequestResource {
  id: string;
  organization_id: string;
  project_id: string;
  environment_id: string;
  version_id: string;
  workflow_id: string;
  requested_by_membership_id: string;
  request_number: number;
  idempotency_key: string | null;
  title: string;
  justification: string;
  target_commit_sha: string;
  target_ref: string;
  required_approvals_snapshot: number;
  // Historical SQL fixtures may predate the versioned A6 snapshot; decisions reject those shapes.
  policy_snapshot: ApprovalPolicySnapshot | Record<string, unknown>;
  status: DeploymentRequestStatus;
  submitted_at: string;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
}
export interface ApprovalResource {
  id: string;
  organization_id: string;
  deployment_request_id: string;
  approver_membership_id: string;
  decision: 'APPROVED' | 'REJECTED';
  comment: string | null;
  decided_at: string;
}
export interface ApprovalResult {
  approval: ApprovalResource;
  request: DeploymentRequestResource;
}
export type CancellationReason = 'SUPERSEDED' | 'INCORRECT_REQUEST' | 'NO_LONGER_NEEDED';

/** A7: external GitHub BIGINT identifiers always travel as decimal strings. */
export type GitHubExternalId = string;
export type GitHubInstallationStatus = 'ACTIVE' | 'SUSPENDED' | 'REMOVED';
export type GitHubRepositoryStatus = 'ACTIVE' | 'INACCESSIBLE' | 'UNLINKED';
export interface GitHubConnectionInput {
  installationId: GitHubExternalId;
}
export interface GitHubConnectionStart {
  authorizationUrl: string;
  installationUrl: string;
  expiresIn: number;
}
export interface GitHubInstallationResource {
  id: string;
  organization_id: string;
  github_installation_id: GitHubExternalId;
  github_account_id: GitHubExternalId;
  github_account_login: string;
  github_account_type: 'USER' | 'ORGANIZATION';
  status: GitHubInstallationStatus;
  installed_at: string;
  suspended_at: string | null;
  last_sync_at: string | null;
  linked_by_github_user_id: GitHubExternalId | null;
  integration_revision: number;
  created_at: string;
  updated_at: string;
}
export interface GitHubDiscoveredRepository {
  id: GitHubExternalId;
  name: string;
  owner: string;
  fullName: string;
  defaultBranch: string;
  visibility: 'public' | 'private' | 'internal';
  accessible: boolean;
}
export interface GitHubRepositoryInput {
  installationId: string;
  repositoryId: GitHubExternalId;
}
export interface GitHubRepositoryResource {
  id: string;
  organization_id: string;
  installation_id: string;
  project_id: string;
  github_repository_id: GitHubExternalId;
  owner_login: string;
  name: string;
  full_name: string;
  default_branch: string;
  visibility: 'PUBLIC' | 'PRIVATE' | 'INTERNAL';
  status: GitHubRepositoryStatus;
  last_sync_at: string | null;
  integration_revision: number;
  created_at: string;
  updated_at: string;
}
export interface GitHubWorkflowResource {
  id: string;
  organization_id: string;
  repository_id: string;
  github_workflow_id: GitHubExternalId;
  name: string;
  file_path: string;
  github_state: string;
  supports_dispatch: boolean;
  is_authorized: boolean;
  last_sync_at: string | null;
  dispatch_evidence: { reason: string; branchCommit?: string; checkedAt?: string } | null;
  integration_revision: number;
  created_at: string;
  updated_at: string;
}
export interface WorkflowEnvironmentPermissionResource {
  id: string;
  organization_id: string;
  workflow_id: string;
  environment_id: string;
  is_enabled: boolean;
  created_at: string;
}
export interface GitHubVerificationEvidence {
  policy: 'EXACT_REF_V1';
  checkedAt: string;
  repositoryId: GitHubExternalId;
  commitSha: string;
  sourceRef: string;
  resolvedSha: string | null;
  reason: string;
}
export interface GitHubVerificationResource {
  id: string;
  verification_status: 'PENDING' | 'VERIFIED' | 'INVALID';
  verification_evidence: GitHubVerificationEvidence | null;
}
