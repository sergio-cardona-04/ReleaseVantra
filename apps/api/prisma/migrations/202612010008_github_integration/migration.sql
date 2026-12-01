-- A7: additive evidence, concurrency guards and short-lived OAuth intents.
BEGIN;
ALTER TABLE public.github_installations ADD COLUMN integration_revision integer NOT NULL DEFAULT 0 CHECK(integration_revision>=0), ADD COLUMN linked_by_github_user_id bigint;
ALTER TABLE public.github_repositories ADD COLUMN integration_revision integer NOT NULL DEFAULT 0 CHECK(integration_revision>=0);
ALTER TABLE public.github_workflows ADD COLUMN integration_revision integer NOT NULL DEFAULT 0 CHECK(integration_revision>=0), ADD COLUMN dispatch_evidence jsonb CHECK(dispatch_evidence IS NULL OR jsonb_typeof(dispatch_evidence)='object');
ALTER TABLE public.versions ADD COLUMN verification_revision integer NOT NULL DEFAULT 0 CHECK(verification_revision>=0), ADD COLUMN verification_evidence jsonb CHECK(verification_evidence IS NULL OR jsonb_typeof(verification_evidence)='object');
CREATE TABLE public.github_connection_attempts (
 id uuid PRIMARY KEY, organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 actor_membership_id uuid NOT NULL, actor_user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 session_digest varchar(64) NOT NULL CHECK(session_digest ~ '^[0-9a-f]{64}$'),
 state_digest varchar(64) NOT NULL UNIQUE CHECK(state_digest ~ '^[0-9a-f]{64}$'),
 installation_external_id bigint NOT NULL CHECK(installation_external_id>0), pkce_ciphertext text,
 purpose varchar(20) NOT NULL DEFAULT 'CONNECT' CHECK(purpose='CONNECT'),
 expires_at timestamptz NOT NULL, consumed_at timestamptz, created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(organization_id,actor_membership_id) REFERENCES public.memberships(organization_id,id) ON DELETE RESTRICT ON UPDATE RESTRICT,
 CHECK(expires_at>created_at)
);
CREATE INDEX github_connection_attempts_organization_id_expires_at_idx ON public.github_connection_attempts(organization_id,expires_at);
ALTER TABLE public.github_connection_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.github_connection_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON public.github_connection_attempts USING(organization_id=public.current_organization_id()) WITH CHECK(organization_id=public.current_organization_id());
GRANT SELECT,INSERT ON public.github_connection_attempts TO releasevantra_app;
GRANT UPDATE(consumed_at,pkce_ciphertext) ON public.github_connection_attempts TO releasevantra_app;
CREATE TRIGGER preserve_identity BEFORE UPDATE ON public.github_connection_attempts FOR EACH ROW EXECUTE FUNCTION public.preserve_identity();

CREATE FUNCTION public.protect_github_identity() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME='github_installations' THEN
  IF ROW(OLD.github_installation_id,OLD.github_account_id,OLD.github_account_type) IS DISTINCT FROM ROW(NEW.github_installation_id,NEW.github_account_id,NEW.github_account_type) THEN RAISE EXCEPTION 'Installation identity immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='github_repositories' THEN
  IF ROW(OLD.github_repository_id,OLD.installation_id) IS DISTINCT FROM ROW(NEW.github_repository_id,NEW.installation_id) THEN RAISE EXCEPTION 'Repository identity immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='github_workflows' THEN
  IF ROW(OLD.github_workflow_id,OLD.repository_id) IS DISTINCT FROM ROW(NEW.github_workflow_id,NEW.repository_id) THEN RAISE EXCEPTION 'Workflow identity immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='versions' THEN
  IF OLD.verification_evidence IS NOT NULL AND ROW(OLD.commit_sha,OLD.source_ref,OLD.repository_id,OLD.project_id) IS DISTINCT FROM ROW(NEW.commit_sha,NEW.source_ref,NEW.repository_id,NEW.project_id) THEN RAISE EXCEPTION 'Verified Git evidence immutable' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_github_identity BEFORE UPDATE ON public.github_installations FOR EACH ROW EXECUTE FUNCTION public.protect_github_identity();
CREATE TRIGGER protect_github_identity BEFORE UPDATE ON public.github_repositories FOR EACH ROW EXECUTE FUNCTION public.protect_github_identity();
CREATE TRIGGER protect_github_identity BEFORE UPDATE ON public.github_workflows FOR EACH ROW EXECUTE FUNCTION public.protect_github_identity();
CREATE TRIGGER protect_github_identity BEFORE UPDATE ON public.versions FOR EACH ROW EXECUTE FUNCTION public.protect_github_identity();
REVOKE ALL ON FUNCTION public.protect_github_identity() FROM PUBLIC;
COMMIT;
