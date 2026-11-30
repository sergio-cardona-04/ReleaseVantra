BEGIN;

CREATE FUNCTION public.protect_execution_evidence() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(OLD.deployment_request_id,OLD.initiated_by_membership_id,OLD.attempt_number,OLD.idempotency_key,OLD.dispatch_correlation_id,OLD.requested_at)
     IS DISTINCT FROM ROW(NEW.deployment_request_id,NEW.initiated_by_membership_id,NEW.attempt_number,NEW.idempotency_key,NEW.dispatch_correlation_id,NEW.requested_at)
     OR (OLD.github_run_id IS NOT NULL AND OLD.github_run_id IS DISTINCT FROM NEW.github_run_id) THEN
    RAISE EXCEPTION 'Execution identity and assigned external run are immutable' USING ERRCODE='23514';
  END IF;
  IF OLD.status IN ('COMPLETED','DISPATCH_ERROR') AND ROW(OLD.status,OLD.conclusion,OLD.started_at,OLD.completed_at,OLD.error_code)
     IS DISTINCT FROM ROW(NEW.status,NEW.conclusion,NEW.started_at,NEW.completed_at,NEW.error_code) THEN
    RAISE EXCEPTION 'Terminal execution evidence is immutable; create a new attempt' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_execution_evidence BEFORE UPDATE ON pipeline_executions FOR EACH ROW EXECUTE FUNCTION protect_execution_evidence();

CREATE FUNCTION public.protect_outbox_event() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF ROW(OLD.event_type,OLD.resource_type,OLD.resource_id,OLD.actor_user_id,OLD.actor_membership_id,OLD.request_id,OLD.payload,OLD.created_at)
    IS DISTINCT FROM ROW(NEW.event_type,NEW.resource_type,NEW.resource_id,NEW.actor_user_id,NEW.actor_membership_id,NEW.request_id,NEW.payload,NEW.created_at) THEN
    RAISE EXCEPTION 'Outbox evidence is immutable; publication bookkeeping may change' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER protect_outbox_event BEFORE UPDATE ON outbox_events FOR EACH ROW EXECUTE FUNCTION protect_outbox_event();

CREATE TRIGGER protect_risk_history BEFORE UPDATE OR DELETE ON risk_assessments FOR EACH ROW EXECUTE FUNCTION protect_approval_history();
CREATE TRIGGER protect_subscription_history BEFORE UPDATE OR DELETE ON subscription_changes FOR EACH ROW EXECUTE FUNCTION protect_approval_history();
REVOKE UPDATE ON risk_assessments, subscription_changes FROM releasevantra_app;

COMMIT;
