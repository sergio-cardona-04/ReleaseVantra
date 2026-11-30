-- ReleaseVantra A3: approved logical model, user plan pp. 15–36.
BEGIN;

CREATE TYPE user_status AS ENUM ('ACTIVE', 'SUSPENDED', 'DISABLED');

CREATE TYPE organization_status AS ENUM ('ACTIVE', 'SUSPENDED', 'ARCHIVED');

CREATE TYPE membership_role AS ENUM ('ADMIN', 'DEVELOPER', 'APPROVER', 'OPERATOR', 'AUDITOR');

CREATE TYPE membership_status AS ENUM ('ACTIVE', 'INVITED', 'REVOKED');

CREATE TYPE invitation_status AS ENUM ('PENDING', 'ACCEPTED', 'EXPIRED', 'REVOKED');

CREATE TYPE plan_code AS ENUM ('TEAM', 'BUSINESS', 'ENTERPRISE');

CREATE TYPE subscription_status AS ENUM ('ACTIVE', 'SUSPENDED', 'CANCELLED');

CREATE TYPE subscription_change_type AS ENUM ('UPGRADE', 'DOWNGRADE', 'SUSPEND', 'REACTIVATE');

CREATE TYPE reservation_status AS ENUM ('RESERVED', 'CONSUMED', 'RELEASED');

CREATE TYPE project_status AS ENUM ('ACTIVE', 'INACTIVE', 'ARCHIVED');

CREATE TYPE environment_code AS ENUM ('DEVELOPMENT', 'STAGING', 'PRODUCTION');

CREATE TYPE verification_status AS ENUM ('PENDING', 'VERIFIED', 'INVALID');

CREATE TYPE github_account_type AS ENUM ('USER', 'ORGANIZATION');

CREATE TYPE installation_status AS ENUM ('ACTIVE', 'SUSPENDED', 'REMOVED');

CREATE TYPE repository_visibility AS ENUM ('PUBLIC', 'PRIVATE', 'INTERNAL');

CREATE TYPE repository_status AS ENUM ('ACTIVE', 'INACCESSIBLE', 'UNLINKED');

CREATE TYPE webhook_status AS ENUM ('RECEIVED', 'PROCESSED', 'FAILED', 'IGNORED');

CREATE TYPE request_status AS ENUM ('PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'CANCELLED');

CREATE TYPE approval_decision AS ENUM ('APPROVED', 'REJECTED');

CREATE TYPE execution_status AS ENUM ('REQUESTED', 'DISPATCHING', 'QUEUED', 'IN_PROGRESS', 'COMPLETED', 'DISPATCH_ERROR', 'UNKNOWN');

CREATE TYPE risk_level AS ENUM ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

CREATE TYPE incident_status AS ENUM ('OPEN', 'INVESTIGATING', 'RESOLVED', 'CLOSED');

CREATE TYPE policy_action AS ENUM ('ALLOW', 'WARN', 'BLOCK');

CREATE TYPE outbox_status AS ENUM ('PENDING', 'PUBLISHED', 'FAILED');

CREATE TYPE job_type AS ENUM ('GITHUB_DISPATCH', 'GITHUB_RECONCILE', 'WEBHOOK_PROCESS');

CREATE TYPE job_status AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'UNKNOWN');

CREATE TABLE users (
  id UUID NOT NULL PRIMARY KEY,
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(150) NOT NULL,
  email VARCHAR(255) NOT NULL,
  password_hash TEXT NOT NULL,
  status user_status NOT NULL,
  email_verified_at TIMESTAMPTZ(6),
  last_login_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (email),
  CHECK (email = lower(btrim(email))),
  CHECK (password_hash LIKE '$argon2id$%')
);

CREATE TABLE organizations (
  id UUID NOT NULL PRIMARY KEY,
  slug VARCHAR(80) NOT NULL,
  name VARCHAR(150) NOT NULL,
  description TEXT,
  industry VARCHAR(100),
  timezone VARCHAR(80) NOT NULL,
  status organization_status NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (slug)
);

CREATE TABLE memberships (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  user_id UUID NOT NULL,
  role membership_role NOT NULL,
  status membership_status NOT NULL,
  joined_at TIMESTAMPTZ(6),
  revoked_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (organization_id,user_id),
  UNIQUE (organization_id, id)
);

CREATE TABLE sessions (
  id UUID NOT NULL PRIMARY KEY,
  user_id UUID NOT NULL,
  session_token_hash VARCHAR(255) NOT NULL,
  active_organization_id UUID,
  expires_at TIMESTAMPTZ(6) NOT NULL,
  last_seen_at TIMESTAMPTZ(6) NOT NULL,
  revoked_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (session_token_hash)
);

CREATE TABLE organization_invitations (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  email VARCHAR(255) NOT NULL,
  role membership_role NOT NULL,
  invited_by_membership_id UUID NOT NULL,
  invitation_token_hash TEXT NOT NULL,
  status invitation_status NOT NULL,
  expires_at TIMESTAMPTZ(6) NOT NULL,
  accepted_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (invitation_token_hash),
  UNIQUE (organization_id, id),
  CHECK (expires_at > created_at)
);

CREATE TABLE plans (
  id UUID NOT NULL PRIMARY KEY,
  code plan_code NOT NULL,
  name VARCHAR(80) NOT NULL,
  description TEXT NOT NULL,
  price_usd_cents INTEGER NOT NULL,
  max_users INTEGER,
  max_projects INTEGER,
  max_repositories INTEGER,
  max_monthly_executions INTEGER,
  advanced_analytics BOOLEAN NOT NULL,
  report_exports BOOLEAN NOT NULL,
  risk_intelligence BOOLEAN NOT NULL,
  automated_risk_policies BOOLEAN NOT NULL,
  is_active BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (code),
  CHECK (price_usd_cents >= 0),
  CHECK (max_users IS NULL OR max_users >= 0),
  CHECK (max_projects IS NULL OR max_projects >= 0),
  CHECK (max_repositories IS NULL OR max_repositories >= 0),
  CHECK (max_monthly_executions IS NULL OR max_monthly_executions >= 0)
);

CREATE TABLE subscriptions (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  plan_id UUID NOT NULL,
  status subscription_status NOT NULL,
  started_at TIMESTAMPTZ(6) NOT NULL,
  current_period_start TIMESTAMPTZ(6) NOT NULL,
  current_period_end TIMESTAMPTZ(6) NOT NULL,
  suspended_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (organization_id),
  UNIQUE (organization_id, id),
  CHECK (current_period_end > current_period_start)
);

CREATE TABLE subscription_changes (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  subscription_id UUID NOT NULL,
  previous_plan_id UUID,
  new_plan_id UUID NOT NULL,
  change_type subscription_change_type NOT NULL,
  changed_by_membership_id UUID NOT NULL,
  reason TEXT,
  changed_at TIMESTAMPTZ(6) NOT NULL,
  UNIQUE (organization_id, id)
);

CREATE TABLE monthly_usage (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  period_start_utc DATE NOT NULL,
  consumed_executions INTEGER NOT NULL DEFAULT 0,
  reserved_executions INTEGER NOT NULL DEFAULT 0,
  last_execution_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (organization_id,period_start_utc),
  UNIQUE (organization_id, id),
  CHECK (extract(day FROM period_start_utc) = 1),
  CHECK (consumed_executions >= 0),
  CHECK (reserved_executions >= 0)
);

CREATE TABLE execution_quota_reservations (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  monthly_usage_id UUID NOT NULL,
  pipeline_execution_id UUID NOT NULL,
  status reservation_status NOT NULL,
  reserved_at TIMESTAMPTZ(6) NOT NULL,
  consumed_at TIMESTAMPTZ(6),
  released_at TIMESTAMPTZ(6),
  UNIQUE (pipeline_execution_id),
  UNIQUE (organization_id, id)
);

CREATE TABLE projects (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  name VARCHAR(150) NOT NULL,
  slug VARCHAR(100) NOT NULL,
  description TEXT,
  technology VARCHAR(100),
  responsible_membership_id UUID,
  status project_status NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (organization_id,slug),
  UNIQUE (organization_id, id)
);

CREATE TABLE environments (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  project_id UUID NOT NULL,
  name VARCHAR(100) NOT NULL,
  code environment_code NOT NULL,
  github_environment_name VARCHAR(100),
  is_active BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (project_id,code),
  UNIQUE (organization_id,project_id,id),
  UNIQUE (organization_id, id)
);

CREATE TABLE versions (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  project_id UUID NOT NULL,
  repository_id UUID NOT NULL,
  version_label VARCHAR(50) NOT NULL,
  commit_sha VARCHAR(64) NOT NULL,
  source_ref VARCHAR(255) NOT NULL,
  release_notes TEXT,
  verification_status verification_status NOT NULL,
  created_by_membership_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (project_id,version_label),
  UNIQUE (organization_id,project_id,id),
  UNIQUE (organization_id, id),
  CHECK (commit_sha ~ '^[0-9a-f]{40}([0-9a-f]{24})?$')
);

CREATE TABLE approval_policies (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  environment_id UUID NOT NULL,
  required_approvals INTEGER NOT NULL,
  prevent_self_approval BOOLEAN NOT NULL,
  require_operator BOOLEAN NOT NULL,
  risk_threshold INTEGER,
  block_high_risk BOOLEAN NOT NULL,
  is_active BOOLEAN NOT NULL,
  created_by_membership_id UUID NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (organization_id, id),
  CHECK (required_approvals >= 0),
  CHECK (risk_threshold IS NULL OR risk_threshold BETWEEN 0 AND 100)
);

CREATE TABLE github_installations (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  github_installation_id BIGINT NOT NULL,
  github_account_id BIGINT NOT NULL,
  github_account_login VARCHAR(255) NOT NULL,
  github_account_type github_account_type NOT NULL,
  status installation_status NOT NULL,
  installed_at TIMESTAMPTZ(6) NOT NULL,
  last_sync_at TIMESTAMPTZ(6),
  suspended_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (github_installation_id),
  UNIQUE (organization_id, id),
  CHECK (github_installation_id > 0),
  CHECK (github_account_id > 0)
);

CREATE TABLE github_repositories (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  installation_id UUID NOT NULL,
  project_id UUID NOT NULL,
  github_repository_id BIGINT NOT NULL,
  owner_login VARCHAR(255) NOT NULL,
  name VARCHAR(255) NOT NULL,
  full_name VARCHAR(512) NOT NULL,
  default_branch VARCHAR(255) NOT NULL,
  visibility repository_visibility NOT NULL,
  status repository_status NOT NULL,
  last_sync_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (project_id),
  UNIQUE (github_repository_id),
  UNIQUE (organization_id,project_id,id),
  UNIQUE (organization_id, id),
  CHECK (github_repository_id > 0)
);

CREATE TABLE github_workflows (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  repository_id UUID NOT NULL,
  github_workflow_id BIGINT NOT NULL,
  name VARCHAR(255) NOT NULL,
  file_path VARCHAR(512) NOT NULL,
  github_state VARCHAR(50) NOT NULL,
  supports_dispatch BOOLEAN NOT NULL,
  is_authorized BOOLEAN NOT NULL,
  last_sync_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (repository_id,github_workflow_id),
  UNIQUE (organization_id, id),
  CHECK (github_workflow_id > 0)
);

CREATE TABLE workflow_environment_permissions (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  workflow_id UUID NOT NULL,
  environment_id UUID NOT NULL,
  is_enabled BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (workflow_id,environment_id),
  UNIQUE (organization_id, id)
);

CREATE TABLE github_webhook_deliveries (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID,
  github_delivery_id VARCHAR(100) NOT NULL,
  github_event VARCHAR(100) NOT NULL,
  github_action VARCHAR(100),
  installation_id UUID,
  repository_id UUID,
  payload_hash VARCHAR(64) NOT NULL,
  status webhook_status NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  received_at TIMESTAMPTZ(6) NOT NULL,
  processed_at TIMESTAMPTZ(6),
  error_code VARCHAR(100),
  UNIQUE (github_delivery_id),
  UNIQUE (organization_id, id),
  CHECK (attempts >= 0),
  CHECK (payload_hash ~ '^[0-9a-f]{64}$'),
  CHECK (organization_id IS NOT NULL OR (installation_id IS NULL AND repository_id IS NULL))
);

CREATE TABLE deployment_requests (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  project_id UUID NOT NULL,
  environment_id UUID NOT NULL,
  version_id UUID NOT NULL,
  workflow_id UUID NOT NULL,
  requested_by_membership_id UUID NOT NULL,
  request_number INTEGER NOT NULL,
  title VARCHAR(200) NOT NULL,
  justification TEXT NOT NULL,
  target_commit_sha VARCHAR(64) NOT NULL,
  target_ref VARCHAR(255) NOT NULL,
  required_approvals_snapshot INTEGER NOT NULL,
  policy_snapshot JSONB NOT NULL,
  status request_status NOT NULL,
  submitted_at TIMESTAMPTZ(6) NOT NULL,
  decided_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (organization_id,request_number),
  UNIQUE (organization_id, id),
  CHECK (request_number > 0),
  CHECK (required_approvals_snapshot >= 0),
  CHECK (target_commit_sha ~ '^[0-9a-f]{40}([0-9a-f]{24})?$'),
  CHECK (jsonb_typeof(policy_snapshot) = 'object')
);

CREATE TABLE approvals (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  deployment_request_id UUID NOT NULL,
  approver_membership_id UUID NOT NULL,
  decision approval_decision NOT NULL,
  comment TEXT,
  decided_at TIMESTAMPTZ(6) NOT NULL,
  UNIQUE (deployment_request_id,approver_membership_id),
  UNIQUE (organization_id, id)
);

CREATE TABLE pipeline_executions (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  deployment_request_id UUID NOT NULL,
  initiated_by_membership_id UUID NOT NULL,
  attempt_number INTEGER NOT NULL,
  idempotency_key UUID NOT NULL,
  dispatch_correlation_id UUID NOT NULL,
  github_run_id BIGINT,
  github_run_attempt INTEGER,
  github_run_url TEXT,
  status execution_status NOT NULL,
  conclusion VARCHAR(50),
  error_code VARCHAR(100),
  requested_at TIMESTAMPTZ(6) NOT NULL,
  started_at TIMESTAMPTZ(6),
  completed_at TIMESTAMPTZ(6),
  last_sync_at TIMESTAMPTZ(6),
  UNIQUE (deployment_request_id,attempt_number),
  UNIQUE (organization_id,idempotency_key),
  UNIQUE (github_run_id),
  UNIQUE (dispatch_correlation_id),
  UNIQUE (organization_id, id),
  CHECK (attempt_number > 0),
  CHECK (github_run_attempt IS NULL OR github_run_attempt > 0),
  CHECK (github_run_id > 0)
);

CREATE TABLE incidents (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  project_id UUID NOT NULL,
  pipeline_execution_id UUID,
  title VARCHAR(200) NOT NULL,
  description TEXT NOT NULL,
  severity risk_level NOT NULL,
  status incident_status NOT NULL,
  assigned_to_membership_id UUID,
  created_by_membership_id UUID NOT NULL,
  resolution_notes TEXT,
  resolved_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (organization_id, id)
);

CREATE TABLE risk_assessments (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  deployment_request_id UUID NOT NULL,
  score INTEGER NOT NULL,
  risk_level risk_level NOT NULL,
  factors JSONB NOT NULL,
  algorithm_version VARCHAR(30) NOT NULL,
  recommendation TEXT NOT NULL,
  policy_action policy_action NOT NULL,
  evaluated_at TIMESTAMPTZ(6) NOT NULL,
  UNIQUE (organization_id, id),
  CHECK (score BETWEEN 0 AND 100),
  CHECK (jsonb_typeof(factors) = 'object')
);

CREATE TABLE outbox_events (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  event_type VARCHAR(100) NOT NULL,
  resource_type VARCHAR(100) NOT NULL,
  resource_id UUID NOT NULL,
  actor_user_id UUID,
  actor_membership_id UUID,
  request_id UUID,
  payload JSONB NOT NULL,
  status outbox_status NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ(6),
  published_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (organization_id, id),
  CHECK (attempts >= 0),
  CHECK (jsonb_typeof(payload) = 'object'),
  CHECK (actor_membership_id IS NULL OR actor_user_id IS NOT NULL)
);

CREATE TABLE integration_jobs (
  id UUID NOT NULL PRIMARY KEY,
  organization_id UUID NOT NULL,
  job_type job_type NOT NULL,
  related_execution_id UUID,
  related_delivery_id UUID,
  idempotency_key UUID NOT NULL,
  payload JSONB NOT NULL,
  status job_status NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  next_retry_at TIMESTAMPTZ(6),
  locked_until TIMESTAMPTZ(6),
  last_error_code VARCHAR(100),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMPTZ(6),
  UNIQUE (organization_id,idempotency_key),
  UNIQUE (organization_id, id),
  CHECK (attempts >= 0),
  CHECK (jsonb_typeof(payload) = 'object'),
  CHECK (related_execution_id IS NOT NULL OR related_delivery_id IS NOT NULL)
);

ALTER TABLE memberships ADD CONSTRAINT memberships_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE memberships ADD CONSTRAINT memberships_user_id_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE sessions ADD CONSTRAINT sessions_user_id_fk FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE sessions ADD CONSTRAINT sessions_active_organization_id_fk FOREIGN KEY (active_organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE organization_invitations ADD CONSTRAINT organization_invitations_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE subscription_changes ADD CONSTRAINT subscription_changes_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE monthly_usage ADD CONSTRAINT monthly_usage_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE execution_quota_reservations ADD CONSTRAINT execution_quota_reservations_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE projects ADD CONSTRAINT projects_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE environments ADD CONSTRAINT environments_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE versions ADD CONSTRAINT versions_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE approval_policies ADD CONSTRAINT approval_policies_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE github_installations ADD CONSTRAINT github_installations_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE github_repositories ADD CONSTRAINT github_repositories_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE github_workflows ADD CONSTRAINT github_workflows_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE workflow_environment_permissions ADD CONSTRAINT workflow_environment_permissions_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE github_webhook_deliveries ADD CONSTRAINT github_webhook_deliveries_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE deployment_requests ADD CONSTRAINT deployment_requests_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE approvals ADD CONSTRAINT approvals_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE pipeline_executions ADD CONSTRAINT pipeline_executions_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE incidents ADD CONSTRAINT incidents_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE risk_assessments ADD CONSTRAINT risk_assessments_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE outbox_events ADD CONSTRAINT outbox_events_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE integration_jobs ADD CONSTRAINT integration_jobs_organization_id_fk FOREIGN KEY (organization_id) REFERENCES organizations (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE organization_invitations ADD CONSTRAINT fk_26_organization_invitations FOREIGN KEY (organization_id,invited_by_membership_id) REFERENCES memberships (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE subscriptions ADD CONSTRAINT subscriptions_plan_id_fk FOREIGN KEY (plan_id) REFERENCES plans (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE subscription_changes ADD CONSTRAINT subscription_changes_organization_id_subscription_id_fk FOREIGN KEY (organization_id,subscription_id) REFERENCES subscriptions (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE subscription_changes ADD CONSTRAINT subscription_changes_previous_plan_id_fk FOREIGN KEY (previous_plan_id) REFERENCES plans (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE subscription_changes ADD CONSTRAINT subscription_changes_new_plan_id_fk FOREIGN KEY (new_plan_id) REFERENCES plans (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE subscription_changes ADD CONSTRAINT fk_31_subscription_changes FOREIGN KEY (organization_id,changed_by_membership_id) REFERENCES memberships (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE execution_quota_reservations ADD CONSTRAINT fk_32_execution_quota_reservations FOREIGN KEY (organization_id,monthly_usage_id) REFERENCES monthly_usage (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE execution_quota_reservations ADD CONSTRAINT fk_33_execution_quota_reservations FOREIGN KEY (organization_id,pipeline_execution_id) REFERENCES pipeline_executions (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE projects ADD CONSTRAINT projects_organization_id_responsible_membership_id_fk FOREIGN KEY (organization_id,responsible_membership_id) REFERENCES memberships (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE environments ADD CONSTRAINT environments_organization_id_project_id_fk FOREIGN KEY (organization_id,project_id) REFERENCES projects (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE versions ADD CONSTRAINT versions_organization_id_project_id_fk FOREIGN KEY (organization_id,project_id) REFERENCES projects (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE versions ADD CONSTRAINT versions_organization_id_created_by_membership_id_fk FOREIGN KEY (organization_id,created_by_membership_id) REFERENCES memberships (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE approval_policies ADD CONSTRAINT approval_policies_organization_id_environment_id_fk FOREIGN KEY (organization_id,environment_id) REFERENCES environments (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE approval_policies ADD CONSTRAINT approval_policies_organization_id_created_by_membership_id_fk FOREIGN KEY (organization_id,created_by_membership_id) REFERENCES memberships (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE github_repositories ADD CONSTRAINT github_repositories_organization_id_installation_id_fk FOREIGN KEY (organization_id,installation_id) REFERENCES github_installations (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE github_repositories ADD CONSTRAINT github_repositories_organization_id_project_id_fk FOREIGN KEY (organization_id,project_id) REFERENCES projects (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE github_workflows ADD CONSTRAINT github_workflows_organization_id_repository_id_fk FOREIGN KEY (organization_id,repository_id) REFERENCES github_repositories (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE workflow_environment_permissions ADD CONSTRAINT workflow_environment_permissions_organization_id_workflow_id_fk FOREIGN KEY (organization_id,workflow_id) REFERENCES github_workflows (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE workflow_environment_permissions ADD CONSTRAINT fk_44_workflow_environment_permissions FOREIGN KEY (organization_id,environment_id) REFERENCES environments (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE github_webhook_deliveries ADD CONSTRAINT github_webhook_deliveries_organization_id_installation_id_fk FOREIGN KEY (organization_id,installation_id) REFERENCES github_installations (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE github_webhook_deliveries ADD CONSTRAINT github_webhook_deliveries_organization_id_repository_id_fk FOREIGN KEY (organization_id,repository_id) REFERENCES github_repositories (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE deployment_requests ADD CONSTRAINT deployment_requests_organization_id_project_id_fk FOREIGN KEY (organization_id,project_id) REFERENCES projects (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE deployment_requests ADD CONSTRAINT deployment_requests_organization_id_workflow_id_fk FOREIGN KEY (organization_id,workflow_id) REFERENCES github_workflows (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE deployment_requests ADD CONSTRAINT fk_49_deployment_requests FOREIGN KEY (organization_id,requested_by_membership_id) REFERENCES memberships (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE approvals ADD CONSTRAINT approvals_organization_id_deployment_request_id_fk FOREIGN KEY (organization_id,deployment_request_id) REFERENCES deployment_requests (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE approvals ADD CONSTRAINT approvals_organization_id_approver_membership_id_fk FOREIGN KEY (organization_id,approver_membership_id) REFERENCES memberships (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE pipeline_executions ADD CONSTRAINT pipeline_executions_organization_id_deployment_request_id_fk FOREIGN KEY (organization_id,deployment_request_id) REFERENCES deployment_requests (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE pipeline_executions ADD CONSTRAINT fk_53_pipeline_executions FOREIGN KEY (organization_id,initiated_by_membership_id) REFERENCES memberships (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE incidents ADD CONSTRAINT incidents_organization_id_project_id_fk FOREIGN KEY (organization_id,project_id) REFERENCES projects (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE incidents ADD CONSTRAINT incidents_organization_id_pipeline_execution_id_fk FOREIGN KEY (organization_id,pipeline_execution_id) REFERENCES pipeline_executions (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE incidents ADD CONSTRAINT incidents_organization_id_assigned_to_membership_id_fk FOREIGN KEY (organization_id,assigned_to_membership_id) REFERENCES memberships (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE incidents ADD CONSTRAINT incidents_organization_id_created_by_membership_id_fk FOREIGN KEY (organization_id,created_by_membership_id) REFERENCES memberships (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE risk_assessments ADD CONSTRAINT risk_assessments_organization_id_deployment_request_id_fk FOREIGN KEY (organization_id,deployment_request_id) REFERENCES deployment_requests (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE outbox_events ADD CONSTRAINT outbox_events_actor_user_id_fk FOREIGN KEY (actor_user_id) REFERENCES users (id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE outbox_events ADD CONSTRAINT outbox_events_organization_id_actor_membership_id_fk FOREIGN KEY (organization_id,actor_membership_id) REFERENCES memberships (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE integration_jobs ADD CONSTRAINT integration_jobs_organization_id_related_execution_id_fk FOREIGN KEY (organization_id,related_execution_id) REFERENCES pipeline_executions (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE integration_jobs ADD CONSTRAINT integration_jobs_organization_id_related_delivery_id_fk FOREIGN KEY (organization_id,related_delivery_id) REFERENCES github_webhook_deliveries (organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE versions ADD CONSTRAINT versions_organization_id_project_id_repository_id_fk FOREIGN KEY (organization_id,project_id,repository_id) REFERENCES github_repositories (organization_id,project_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE deployment_requests ADD CONSTRAINT deployment_requests_organization_id_project_id_version_id_fk FOREIGN KEY (organization_id,project_id,version_id) REFERENCES versions (organization_id,project_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE deployment_requests ADD CONSTRAINT fk_65_deployment_requests FOREIGN KEY (organization_id,project_id,environment_id) REFERENCES environments (organization_id,project_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE UNIQUE INDEX approval_policies_current ON approval_policies(environment_id) WHERE is_active;

CREATE UNIQUE INDEX pipeline_executions_active ON pipeline_executions(deployment_request_id) WHERE status IN ('REQUESTED','DISPATCHING','QUEUED','IN_PROGRESS','UNKNOWN');

CREATE INDEX outbox_pending ON outbox_events (status, next_retry_at, created_at) WHERE status <> 'PUBLISHED';

CREATE INDEX integration_jobs_pending ON integration_jobs (status, next_retry_at, locked_until) WHERE status IN ('PENDING','FAILED','PROCESSING','UNKNOWN');

CREATE INDEX sessions_expiry ON sessions (user_id, expires_at);

CREATE INDEX invitations_pending ON organization_invitations (organization_id, expires_at) WHERE status = 'PENDING';

CREATE INDEX memberships_org_status ON memberships(organization_id,status);

CREATE INDEX memberships_org_created ON memberships(organization_id,created_at);

CREATE INDEX organization_invitations_org_status ON organization_invitations(organization_id,status);

CREATE INDEX organization_invitations_org_created ON organization_invitations(organization_id,created_at);

CREATE INDEX subscriptions_org_status ON subscriptions(organization_id,status);

CREATE INDEX subscriptions_org_created ON subscriptions(organization_id,created_at);

CREATE INDEX monthly_usage_org_created ON monthly_usage(organization_id,created_at);

CREATE INDEX execution_quota_reservations_org_status ON execution_quota_reservations(organization_id,status);

CREATE INDEX projects_org_status ON projects(organization_id,status);

CREATE INDEX projects_org_created ON projects(organization_id,created_at);

CREATE INDEX environments_org_created ON environments(organization_id,created_at);

CREATE INDEX versions_org_created ON versions(organization_id,created_at);

CREATE INDEX approval_policies_org_created ON approval_policies(organization_id,created_at);

CREATE INDEX github_installations_org_status ON github_installations(organization_id,status);

CREATE INDEX github_installations_org_created ON github_installations(organization_id,created_at);

CREATE INDEX github_repositories_org_status ON github_repositories(organization_id,status);

CREATE INDEX github_repositories_org_created ON github_repositories(organization_id,created_at);

CREATE INDEX github_workflows_org_created ON github_workflows(organization_id,created_at);

CREATE INDEX workflow_environment_permissions_org_created ON workflow_environment_permissions(organization_id,created_at);

CREATE INDEX github_webhook_deliveries_org_status ON github_webhook_deliveries(organization_id,status);

CREATE INDEX deployment_requests_org_status ON deployment_requests(organization_id,status);

CREATE INDEX deployment_requests_org_created ON deployment_requests(organization_id,created_at);

CREATE INDEX approvals_org_request ON approvals(organization_id,deployment_request_id);

CREATE INDEX pipeline_executions_org_status ON pipeline_executions(organization_id,status);

CREATE INDEX pipeline_executions_org_requested ON pipeline_executions(organization_id,requested_at);

CREATE INDEX incidents_org_status ON incidents(organization_id,status);

CREATE INDEX incidents_org_created ON incidents(organization_id,created_at);

CREATE INDEX outbox_events_org_status ON outbox_events(organization_id,status);

CREATE INDEX outbox_events_org_created ON outbox_events(organization_id,created_at);

CREATE INDEX integration_jobs_org_status ON integration_jobs(organization_id,status);

CREATE INDEX integration_jobs_org_created ON integration_jobs(organization_id,created_at);

ALTER TABLE execution_quota_reservations ADD UNIQUE (organization_id, pipeline_execution_id);
ALTER TABLE github_repositories ADD UNIQUE (organization_id, project_id);

COMMIT;
