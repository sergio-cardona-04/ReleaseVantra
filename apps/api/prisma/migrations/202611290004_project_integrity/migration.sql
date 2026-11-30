-- Incremental A3 audit fixes. No changes to existing rows or applied migrations.
BEGIN;

CREATE FUNCTION public.check_incident_execution_project() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF NEW.pipeline_execution_id IS NOT NULL AND NOT EXISTS (
    SELECT 1
    FROM public.pipeline_executions AS execution
    JOIN public.deployment_requests AS request
      ON request.organization_id = execution.organization_id
     AND request.id = execution.deployment_request_id
    WHERE execution.organization_id = NEW.organization_id
      AND execution.id = NEW.pipeline_execution_id
      AND request.project_id = NEW.project_id
  ) THEN
    RAISE EXCEPTION 'Incident and execution must belong to the same organization and project'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- The execution's request and the request's project are already immutable (migrations 2/3).
-- Therefore a later parent update cannot invalidate this check.
CREATE TRIGGER check_incident_execution_project
BEFORE INSERT OR UPDATE ON public.incidents
FOR EACH ROW EXECUTE FUNCTION public.check_incident_execution_project();

CREATE FUNCTION public.protect_repository_project() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, public AS $$
BEGIN
  IF OLD.project_id IS DISTINCT FROM NEW.project_id THEN
    RAISE EXCEPTION 'Repository project association is immutable'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- Freeze the association even without children: no EXISTS-based race with concurrent
-- workflow permission inserts, and disabled/historical permissions remain intact.
CREATE TRIGGER protect_repository_project
BEFORE UPDATE OF project_id ON public.github_repositories
FOR EACH ROW EXECUTE FUNCTION public.protect_repository_project();

COMMIT;
