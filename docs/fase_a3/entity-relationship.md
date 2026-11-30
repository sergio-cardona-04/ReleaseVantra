# Diagrama de relaciones — A3

Las 26 entidades y 65 FK físicas. Flechas desde tabla dependiente a tabla referenciada, rotuladas con columnas dependientes; no indican cardinalidad. Claves/nulabilidad y referencias completas en el [diccionario](relational-model.md). Se omiten únicamente funciones/triggers y la tabla técnica de migraciones.

Control adicional sin FK nueva: un trigger valida que el proyecto de incidents coincida con el de deployment_requests al recorrer pipeline_executions. Otro trigger impide reasignar github_repositories.project_id. Se gestionan en la cuarta migración; las 65 flechas físicas no cambian.

```mermaid
flowchart LR
  users["users"]
  organizations["organizations"]
  memberships["memberships"]
  sessions["sessions"]
  organization_invitations["organization_invitations"]
  plans["plans"]
  subscriptions["subscriptions"]
  subscription_changes["subscription_changes"]
  monthly_usage["monthly_usage"]
  execution_quota_reservations["execution_quota_reservations"]
  projects["projects"]
  environments["environments"]
  versions["versions"]
  approval_policies["approval_policies"]
  github_installations["github_installations"]
  github_repositories["github_repositories"]
  github_workflows["github_workflows"]
  workflow_environment_permissions["workflow_environment_permissions"]
  github_webhook_deliveries["github_webhook_deliveries"]
  deployment_requests["deployment_requests"]
  approvals["approvals"]
  pipeline_executions["pipeline_executions"]
  incidents["incidents"]
  risk_assessments["risk_assessments"]
  outbox_events["outbox_events"]
  integration_jobs["integration_jobs"]
  memberships -->|"organization_id"| organizations
  memberships -->|"user_id"| users
  sessions -->|"user_id"| users
  sessions -->|"active_organization_id"| organizations
  organization_invitations -->|"organization_id"| organizations
  subscriptions -->|"organization_id"| organizations
  subscription_changes -->|"organization_id"| organizations
  monthly_usage -->|"organization_id"| organizations
  execution_quota_reservations -->|"organization_id"| organizations
  projects -->|"organization_id"| organizations
  environments -->|"organization_id"| organizations
  versions -->|"organization_id"| organizations
  approval_policies -->|"organization_id"| organizations
  github_installations -->|"organization_id"| organizations
  github_repositories -->|"organization_id"| organizations
  github_workflows -->|"organization_id"| organizations
  workflow_environment_permissions -->|"organization_id"| organizations
  github_webhook_deliveries -->|"organization_id"| organizations
  deployment_requests -->|"organization_id"| organizations
  approvals -->|"organization_id"| organizations
  pipeline_executions -->|"organization_id"| organizations
  incidents -->|"organization_id"| organizations
  risk_assessments -->|"organization_id"| organizations
  outbox_events -->|"organization_id"| organizations
  integration_jobs -->|"organization_id"| organizations
  organization_invitations -->|"organization_id,invited_by_membership_id"| memberships
  subscriptions -->|"plan_id"| plans
  subscription_changes -->|"organization_id,subscription_id"| subscriptions
  subscription_changes -->|"previous_plan_id"| plans
  subscription_changes -->|"new_plan_id"| plans
  subscription_changes -->|"organization_id,changed_by_membership_id"| memberships
  execution_quota_reservations -->|"organization_id,monthly_usage_id"| monthly_usage
  execution_quota_reservations -->|"organization_id,pipeline_execution_id"| pipeline_executions
  projects -->|"organization_id,responsible_membership_id"| memberships
  environments -->|"organization_id,project_id"| projects
  versions -->|"organization_id,project_id"| projects
  versions -->|"organization_id,created_by_membership_id"| memberships
  approval_policies -->|"organization_id,environment_id"| environments
  approval_policies -->|"organization_id,created_by_membership_id"| memberships
  github_repositories -->|"organization_id,installation_id"| github_installations
  github_repositories -->|"organization_id,project_id"| projects
  github_workflows -->|"organization_id,repository_id"| github_repositories
  workflow_environment_permissions -->|"organization_id,workflow_id"| github_workflows
  workflow_environment_permissions -->|"organization_id,environment_id"| environments
  github_webhook_deliveries -->|"organization_id,installation_id"| github_installations
  github_webhook_deliveries -->|"organization_id,repository_id"| github_repositories
  deployment_requests -->|"organization_id,project_id"| projects
  deployment_requests -->|"organization_id,workflow_id"| github_workflows
  deployment_requests -->|"organization_id,requested_by_membership_id"| memberships
  approvals -->|"organization_id,deployment_request_id"| deployment_requests
  approvals -->|"organization_id,approver_membership_id"| memberships
  pipeline_executions -->|"organization_id,deployment_request_id"| deployment_requests
  pipeline_executions -->|"organization_id,initiated_by_membership_id"| memberships
  incidents -->|"organization_id,project_id"| projects
  incidents -->|"organization_id,pipeline_execution_id"| pipeline_executions
  incidents -->|"organization_id,assigned_to_membership_id"| memberships
  incidents -->|"organization_id,created_by_membership_id"| memberships
  risk_assessments -->|"organization_id,deployment_request_id"| deployment_requests
  outbox_events -->|"actor_user_id"| users
  outbox_events -->|"organization_id,actor_membership_id"| memberships
  integration_jobs -->|"organization_id,related_execution_id"| pipeline_executions
  integration_jobs -->|"organization_id,related_delivery_id"| github_webhook_deliveries
  versions -->|"organization_id,project_id,repository_id"| github_repositories
  deployment_requests -->|"organization_id,project_id,version_id"| versions
  deployment_requests -->|"organization_id,project_id,environment_id"| environments
```
