-- A6, incremental only. Never rewrites existing policies or request evidence.
BEGIN;

-- Fails instead of silently choosing or disabling an existing active policy.
CREATE UNIQUE INDEX approval_policy_active_environment ON public.approval_policies(environment_id) WHERE is_active;
ALTER TABLE public.deployment_requests ADD COLUMN idempotency_key uuid;
CREATE UNIQUE INDEX request_submission_key ON public.deployment_requests(organization_id,requested_by_membership_id,idempotency_key);
REVOKE DELETE ON public.deployment_requests,public.approval_policies FROM releasevantra_app;

CREATE FUNCTION public.protect_a6_policy_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF ROW(OLD.environment_id,OLD.created_by_membership_id,OLD.created_at)
 IS DISTINCT FROM ROW(NEW.environment_id,NEW.created_by_membership_id,NEW.created_at) THEN
  RAISE EXCEPTION 'Policy identity immutable' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_a6_policy_identity BEFORE UPDATE ON public.approval_policies FOR EACH ROW EXECUTE FUNCTION public.protect_a6_policy_identity();

CREATE FUNCTION public.guard_a6_request() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE approvals_count integer; risk public.risk_assessments;
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'PENDING_APPROVAL' OR NEW.decided_at IS NOT NULL THEN
   RAISE EXCEPTION 'Requests start pending' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
 END IF;
 IF ROW(OLD.title,OLD.justification,OLD.idempotency_key,OLD.created_at)
 IS DISTINCT FROM ROW(NEW.title,NEW.justification,NEW.idempotency_key,NEW.created_at) THEN
  RAISE EXCEPTION 'Submitted request evidence immutable' USING ERRCODE='23514';
 END IF;
 IF ROW(OLD.status,OLD.decided_at) IS NOT DISTINCT FROM ROW(NEW.status,NEW.decided_at) THEN RETURN NEW; END IF;
 IF OLD.status<>'PENDING_APPROVAL' OR NEW.status='PENDING_APPROVAL' OR NEW.decided_at IS NULL OR NEW.decided_at<NEW.submitted_at THEN
  RAISE EXCEPTION 'Invalid request transition' USING ERRCODE='23514';
 END IF;
 IF NEW.status='APPROVED' THEN
  SELECT count(*) INTO approvals_count FROM public.approvals WHERE deployment_request_id=NEW.id AND organization_id=NEW.organization_id AND decision='APPROVED';
  IF approvals_count<NEW.required_approvals_snapshot OR EXISTS(SELECT 1 FROM public.approvals WHERE deployment_request_id=NEW.id AND decision='REJECTED') THEN
   RAISE EXCEPTION 'Approval requirements not satisfied' USING ERRCODE='23514';
  END IF;
  IF NEW.policy_snapshot->>'schemaVersion'='1' AND
    ((NEW.policy_snapshot->>'riskThreshold') IS NOT NULL OR (NEW.policy_snapshot->>'blockHighRisk')::boolean) THEN
   IF NOT EXISTS(SELECT 1 FROM public.subscriptions s JOIN public.plans p ON p.id=s.plan_id WHERE s.organization_id=NEW.organization_id AND s.status='ACTIVE' AND p.is_active AND p.risk_intelligence AND p.automated_risk_policies) THEN
    RAISE EXCEPTION 'Risk plan required' USING ERRCODE='23514';
   END IF;
   SELECT * INTO risk FROM public.risk_assessments WHERE deployment_request_id=NEW.id AND organization_id=NEW.organization_id
     AND evaluated_at>=NEW.submitted_at AND evaluated_at<=clock_timestamp() ORDER BY evaluated_at DESC,id DESC LIMIT 1;
   IF NOT FOUND OR length(btrim(risk.algorithm_version))=0 OR risk.policy_action='BLOCK'
     OR risk.score>(NEW.policy_snapshot->>'riskThreshold')::integer
     OR ((NEW.policy_snapshot->>'blockHighRisk')::boolean AND risk.risk_level IN ('HIGH','CRITICAL')) THEN
    RAISE EXCEPTION 'Risk evidence missing or blocking' USING ERRCODE='23514';
   END IF;
  END IF;
 ELSIF NEW.status='REJECTED' AND NOT EXISTS(SELECT 1 FROM public.approvals WHERE deployment_request_id=NEW.id AND organization_id=NEW.organization_id AND decision='REJECTED') THEN
  RAISE EXCEPTION 'Rejection decision required' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_a6_request BEFORE INSERT OR UPDATE ON public.deployment_requests FOR EACH ROW EXECUTE FUNCTION public.guard_a6_request();

CREATE FUNCTION public.guard_a6_decision() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE request public.deployment_requests;
BEGIN
 SELECT * INTO request FROM public.deployment_requests WHERE id=NEW.deployment_request_id AND organization_id=NEW.organization_id FOR UPDATE;
 -- Leave missing/cross-tenant references to the existing composite FK (23503).
 IF NOT FOUND THEN RETURN NEW; END IF;
 IF request.status<>'PENDING_APPROVAL' OR NOT EXISTS(SELECT 1 FROM public.memberships WHERE id=NEW.approver_membership_id AND organization_id=NEW.organization_id AND status='ACTIVE' AND role='APPROVER') THEN
  RAISE EXCEPTION 'Decision requires pending request and active approver' USING ERRCODE='23514';
 END IF;
 IF NEW.decided_at<request.submitted_at OR (NEW.decision='REJECTED' AND length(btrim(coalesce(NEW.comment,'')))<10) THEN
  RAISE EXCEPTION 'Decision evidence invalid' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_a6_decision BEFORE INSERT ON public.approvals FOR EACH ROW EXECUTE FUNCTION public.guard_a6_decision();

REVOKE ALL ON FUNCTION public.protect_a6_policy_identity(),public.guard_a6_request(),public.guard_a6_decision() FROM PUBLIC;
COMMIT;
