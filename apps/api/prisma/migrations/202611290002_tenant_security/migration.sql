-- PostgreSQL-specific constraints, policies and grants, not represented fully by Prisma.
BEGIN;

REVOKE ALL ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO releasevantra_app, releasevantra_permission_test;

CREATE FUNCTION public.current_organization_id() RETURNS UUID
LANGUAGE SQL STABLE SET search_path = pg_catalog
AS $$ SELECT NULLIF(current_setting('app.organization_id', true), '')::uuid $$;

CREATE FUNCTION public.preserve_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.id IS DISTINCT FROM NEW.id THEN RAISE EXCEPTION 'Record identity is immutable' USING ERRCODE='23514'; END IF;
  IF TG_TABLE_NAME <> 'organizations' THEN
    IF OLD.organization_id IS DISTINCT FROM NEW.organization_id THEN
      RAISE EXCEPTION 'Organization is immutable' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION public.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = CURRENT_TIMESTAMP; RETURN NEW; END $$;

CREATE FUNCTION public.normalize_email() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.email = lower(btrim(NEW.email)); RETURN NEW; END $$;
CREATE TRIGGER normalize_users_email BEFORE INSERT OR UPDATE OF email ON users FOR EACH ROW EXECUTE FUNCTION normalize_email();
CREATE TRIGGER normalize_invitation_email BEFORE INSERT OR UPDATE OF email ON organization_invitations FOR EACH ROW EXECUTE FUNCTION normalize_email();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['organizations','memberships','organization_invitations','subscriptions','subscription_changes','monthly_usage','execution_quota_reservations','projects','environments','versions','approval_policies','github_installations','github_repositories','github_workflows','workflow_environment_permissions','github_webhook_deliveries','deployment_requests','approvals','pipeline_executions','incidents','risk_assessments','outbox_events','integration_jobs'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY',t);
    IF t = 'organizations' THEN
      EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (id = public.current_organization_id()) WITH CHECK (id = public.current_organization_id())',t);
    ELSE
      EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (organization_id = public.current_organization_id()) WITH CHECK (organization_id = public.current_organization_id())',t);
    END IF;
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO releasevantra_app',t);
    EXECUTE format('CREATE TRIGGER preserve_identity BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION preserve_identity()',t);
  END LOOP;
  FOR t IN SELECT table_name FROM information_schema.columns WHERE table_schema='public' AND column_name='updated_at' LOOP
    EXECUTE format('CREATE TRIGGER touch_updated_at BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()',t);
  END LOOP;
END $$;

-- Global identity/session data remain private until the authentication design of A4.
REVOKE ALL ON users, sessions, plans FROM PUBLIC, releasevantra_app, releasevantra_permission_test;
GRANT SELECT ON plans TO releasevantra_app;
REVOKE UPDATE, DELETE ON approvals FROM releasevantra_app;
REVOKE DELETE ON pipeline_executions, subscription_changes, outbox_events, risk_assessments FROM releasevantra_app;

CREATE FUNCTION public.protect_approval_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Approval decisions are immutable' USING ERRCODE='23514'; END $$;
CREATE TRIGGER protect_approval_history BEFORE UPDATE OR DELETE ON approvals FOR EACH ROW EXECUTE FUNCTION protect_approval_history();

CREATE FUNCTION public.check_approval_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS(SELECT 1 FROM deployment_requests WHERE organization_id=NEW.organization_id AND id=NEW.deployment_request_id AND requested_by_membership_id=NEW.approver_membership_id) THEN
    RAISE EXCEPTION 'Self approval is forbidden' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_approval_identity BEFORE INSERT ON approvals FOR EACH ROW EXECUTE FUNCTION check_approval_identity();

CREATE FUNCTION public.protect_request_snapshot() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(OLD.project_id,OLD.environment_id,OLD.version_id,OLD.workflow_id,OLD.requested_by_membership_id,OLD.target_commit_sha,OLD.target_ref,OLD.required_approvals_snapshot,OLD.policy_snapshot,OLD.submitted_at,OLD.request_number)
     IS DISTINCT FROM ROW(NEW.project_id,NEW.environment_id,NEW.version_id,NEW.workflow_id,NEW.requested_by_membership_id,NEW.target_commit_sha,NEW.target_ref,NEW.required_approvals_snapshot,NEW.policy_snapshot,NEW.submitted_at,NEW.request_number) THEN
    RAISE EXCEPTION 'Submitted request snapshot is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_request_snapshot BEFORE UPDATE ON deployment_requests FOR EACH ROW EXECUTE FUNCTION protect_request_snapshot();

CREATE FUNCTION public.check_request_resources() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM versions v JOIN github_workflows w ON w.organization_id=v.organization_id AND w.repository_id=v.repository_id
    WHERE v.organization_id=NEW.organization_id AND v.id=NEW.version_id AND w.id=NEW.workflow_id
      AND v.commit_sha=NEW.target_commit_sha AND v.source_ref=NEW.target_ref) THEN
    RAISE EXCEPTION 'Version, workflow and requested commit must agree' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_request_resources BEFORE INSERT ON deployment_requests FOR EACH ROW EXECUTE FUNCTION check_request_resources();

CREATE FUNCTION public.check_workflow_environment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM github_workflows w JOIN github_repositories r ON r.organization_id=w.organization_id AND r.id=w.repository_id
    JOIN environments e ON e.organization_id=r.organization_id AND e.project_id=r.project_id
    WHERE w.organization_id=NEW.organization_id AND w.id=NEW.workflow_id AND e.id=NEW.environment_id) THEN
    RAISE EXCEPTION 'Workflow and environment must belong to the same project' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_workflow_environment BEFORE INSERT OR UPDATE ON workflow_environment_permissions FOR EACH ROW EXECUTE FUNCTION check_workflow_environment();

CREATE FUNCTION public.protect_used_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(OLD.commit_sha,OLD.source_ref,OLD.repository_id,OLD.project_id) IS DISTINCT FROM ROW(NEW.commit_sha,NEW.source_ref,NEW.repository_id,NEW.project_id)
    AND EXISTS(SELECT 1 FROM deployment_requests WHERE organization_id=OLD.organization_id AND version_id=OLD.id) THEN
    RAISE EXCEPTION 'Version used by a submitted request is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_used_version BEFORE UPDATE ON versions FOR EACH ROW EXECUTE FUNCTION protect_used_version();

COMMIT;
