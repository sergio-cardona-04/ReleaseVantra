-- A5: privileged administration remains behind a session-checked broker.
BEGIN;
GRANT CREATE ON SCHEMA identity TO releasevantra_identity_owner;
GRANT CREATE ON SCHEMA public TO releasevantra_identity_owner;
GRANT SELECT ON public.projects,public.github_repositories,public.monthly_usage TO releasevantra_identity_owner;
GRANT UPDATE(status,revoked_at) ON public.memberships TO releasevantra_identity_owner;
GRANT UPDATE(plan_id,status,suspended_at) ON public.subscriptions TO releasevantra_identity_owner;
GRANT SELECT,INSERT ON public.subscription_changes TO releasevantra_identity_owner;
GRANT INSERT ON public.outbox_events TO releasevantra_identity_owner;

CREATE FUNCTION identity._business_actor(p_hash text,p_write boolean) RETURNS public.memberships
LANGUAGE plpgsql SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE s public.sessions; actor public.memberships;
BEGIN
 s:=identity._session(p_hash);
 IF s.active_organization_id IS NULL THEN RAISE EXCEPTION 'Organization required' USING ERRCODE='RV403'; END IF;
 PERFORM set_config('app.organization_id',s.active_organization_id::text,true);
 PERFORM identity._lock_organization(s.active_organization_id);
 SELECT * INTO actor FROM public.memberships WHERE organization_id=s.active_organization_id AND user_id=s.user_id AND status='ACTIVE' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Membership unavailable' USING ERRCODE='RV403'; END IF;
 IF p_write AND NOT EXISTS(SELECT 1 FROM public.subscriptions subscription JOIN public.plans p ON p.id=subscription.plan_id
   WHERE subscription.organization_id=actor.organization_id AND subscription.status='ACTIVE' AND p.is_active) THEN
   RAISE EXCEPTION 'Subscription inactive' USING ERRCODE='RV409';
 END IF;
 RETURN actor;
END $$;

-- Called inside the ordinary Prisma transaction. Locks and context survive until its commit.
-- It exposes no identity tables or other RPCs to releasevantra_app.
CREATE FUNCTION public.authorize_business(p_hash text,p_org uuid,p_write boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE actor public.memberships;
BEGIN
 actor:=identity._business_actor(p_hash,p_write);
 IF actor.organization_id IS DISTINCT FROM p_org THEN RAISE EXCEPTION 'Organization unavailable' USING ERRCODE='RV404'; END IF;
 RETURN jsonb_build_object('id',actor.id,'userId',actor.user_id,'role',actor.role);
END $$;
REVOKE ALL ON FUNCTION public.authorize_business(text,uuid,boolean) FROM PUBLIC;
ALTER FUNCTION public.authorize_business(text,uuid,boolean) OWNER TO releasevantra_identity_owner;
GRANT EXECUTE ON FUNCTION public.authorize_business(text,uuid,boolean) TO releasevantra_app;

CREATE FUNCTION identity._business_event(actor public.memberships,p_type text,p_resource uuid,p_action text,p_metadata jsonb DEFAULT '{}'::jsonb) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public,identity,pg_temp AS $$
BEGIN
 INSERT INTO public.outbox_events(id,organization_id,event_type,resource_type,resource_id,actor_user_id,actor_membership_id,payload,status)
 VALUES(gen_random_uuid(),actor.organization_id,p_type||'.'||p_action,p_type,p_resource,actor.user_id,actor.id,
 jsonb_build_object('action',p_action,'result','SUCCESS','metadata',p_metadata),'PENDING');
END $$;

CREATE FUNCTION identity.business_members(p_hash text,p_id uuid,p_offset integer,p_limit integer,p_invitations boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE actor public.memberships; entries jsonb; total bigint;
BEGIN
 actor:=identity._business_actor(p_hash,false);
 IF actor.role NOT IN ('ADMIN','AUDITOR') OR (p_invitations AND actor.role<>'ADMIN') THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='RV403'; END IF;
 IF p_offset<0 OR p_offset>100000 OR p_limit<1 OR p_limit>100 THEN RAISE EXCEPTION 'Invalid pagination' USING ERRCODE='RV422'; END IF;
 IF p_invitations THEN
   SELECT count(*) INTO total FROM public.organization_invitations WHERE organization_id=actor.organization_id AND status='PENDING' AND expires_at>clock_timestamp();
   SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO entries FROM (
     SELECT id,email,role,status,expires_at,created_at FROM public.organization_invitations
     WHERE organization_id=actor.organization_id AND status='PENDING' AND expires_at>clock_timestamp() ORDER BY created_at,id LIMIT p_limit OFFSET p_offset
   ) x;
 ELSE
   SELECT count(*) INTO total FROM public.memberships WHERE organization_id=actor.organization_id AND (p_id IS NULL OR id=p_id);
   IF p_id IS NOT NULL AND total=0 THEN RAISE EXCEPTION 'Member unavailable' USING ERRCODE='RV404'; END IF;
   SELECT coalesce(jsonb_agg(to_jsonb(x)),'[]'::jsonb) INTO entries FROM (
     SELECT m.id,m.user_id,m.role,m.status,m.joined_at,m.revoked_at,u.first_name,u.last_name,u.email,u.status AS user_status
     FROM public.memberships m JOIN public.users u ON u.id=m.user_id
     WHERE m.organization_id=actor.organization_id AND (p_id IS NULL OR m.id=p_id) ORDER BY m.created_at,m.id LIMIT p_limit OFFSET p_offset
   ) x;
 END IF;
 RETURN jsonb_build_object('items',entries,'total',total);
END $$;

CREATE FUNCTION identity.business_member_change(p_hash text,p_id uuid,p_action text,p_role public.membership_role) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE actor public.memberships; target public.memberships; previous_role public.membership_role; previous_status public.membership_status;
BEGIN
 actor:=identity._business_actor(p_hash,true);
 IF actor.role<>'ADMIN' THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='RV403'; END IF;
 SELECT * INTO target FROM public.memberships WHERE organization_id=actor.organization_id AND id=p_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Member unavailable' USING ERRCODE='RV404'; END IF;
 IF p_action NOT IN ('role','revoke','reactivate') OR (p_action='role' AND p_role IS NULL) THEN RAISE EXCEPTION 'Invalid action' USING ERRCODE='RV422'; END IF;
 IF (p_action='role' AND target.status<>'ACTIVE') OR (p_action='reactivate' AND target.status<>'REVOKED') THEN RAISE EXCEPTION 'Invalid membership transition' USING ERRCODE='RV409'; END IF;
 IF (p_action='revoke' AND target.status='REVOKED') OR (p_action='role' AND target.role=p_role) THEN
   RETURN jsonb_build_object('id',target.id,'role',target.role,'status',target.status,'revoked_at',target.revoked_at);
 END IF;
 IF target.status='ACTIVE' AND target.role='ADMIN' AND (p_action='revoke' OR (p_action='role' AND p_role<>'ADMIN'))
 AND NOT EXISTS(SELECT 1 FROM public.memberships m JOIN public.users u ON u.id=m.user_id
 WHERE m.organization_id=actor.organization_id AND m.id<>target.id AND m.status='ACTIVE' AND m.role='ADMIN' AND u.status='ACTIVE') THEN
   RAISE EXCEPTION 'Last active administrator' USING ERRCODE='RV409';
 END IF;
 IF p_action='reactivate' THEN
   IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=target.user_id AND status='ACTIVE') THEN RAISE EXCEPTION 'User inactive' USING ERRCODE='RV409'; END IF;
   PERFORM identity._check_capacity(actor.organization_id,1);
 END IF;
 previous_role:=target.role; previous_status:=target.status;
 UPDATE public.memberships SET role=CASE WHEN p_action='role' THEN p_role ELSE role END,
 status=CASE WHEN p_action='revoke' THEN 'REVOKED'::public.membership_status WHEN p_action='reactivate' THEN 'ACTIVE'::public.membership_status ELSE status END,
 revoked_at=CASE WHEN p_action='revoke' THEN clock_timestamp() ELSE revoked_at END
 WHERE id=target.id RETURNING * INTO target;
 -- revoked_at preserves the most recent revocation even after reactivation; events keep all transitions.
 PERFORM identity._business_event(actor,'membership',target.id,p_action,jsonb_build_object('previousRole',previous_role,'previousStatus',previous_status,'role',target.role,'status',target.status));
 RETURN jsonb_build_object('id',target.id,'role',target.role,'status',target.status,'revoked_at',target.revoked_at);
END $$;

CREATE FUNCTION identity.business_subscription_change(p_hash text,p_action text,p_code public.plan_code,p_reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE actor public.memberships; sub public.subscriptions; previous public.plans; chosen public.plans; kind public.subscription_change_type;
 occupied bigint; projects_used bigint; repositories_used bigint; executions_used bigint; period date;
BEGIN
 -- Reactivation must remain reachable while the subscription is suspended.
 actor:=identity._business_actor(p_hash,false);
 IF actor.role<>'ADMIN' THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='RV403'; END IF;
 SELECT * INTO sub FROM public.subscriptions WHERE organization_id=actor.organization_id FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Subscription unavailable' USING ERRCODE='RV409'; END IF;
 SELECT * INTO previous FROM public.plans WHERE id=sub.plan_id;
 chosen:=previous;
 IF p_action='change-plan' THEN
   IF sub.status<>'ACTIVE' THEN RAISE EXCEPTION 'Subscription inactive' USING ERRCODE='RV409'; END IF;
   SELECT * INTO chosen FROM public.plans WHERE code=p_code AND is_active;
   IF NOT FOUND THEN RAISE EXCEPTION 'Plan unavailable' USING ERRCODE='RV422'; END IF;
   IF chosen.id=previous.id THEN RAISE EXCEPTION 'Plan already selected' USING ERRCODE='RV409'; END IF;
   SELECT (SELECT count(*) FROM public.memberships WHERE organization_id=actor.organization_id AND status='ACTIVE')+
    (SELECT count(*) FROM public.organization_invitations WHERE organization_id=actor.organization_id AND status='PENDING' AND expires_at>clock_timestamp()) INTO occupied;
   SELECT count(*) INTO projects_used FROM public.projects WHERE organization_id=actor.organization_id AND status='ACTIVE';
   SELECT count(*) INTO repositories_used FROM public.github_repositories WHERE organization_id=actor.organization_id AND status<>'UNLINKED';
   period:=date_trunc('month',clock_timestamp() AT TIME ZONE 'UTC')::date;
   SELECT coalesce(sum(consumed_executions+reserved_executions),0) INTO executions_used FROM public.monthly_usage WHERE organization_id=actor.organization_id AND period_start_utc=period;
   IF (chosen.max_users IS NOT NULL AND occupied>chosen.max_users) OR (chosen.max_projects IS NOT NULL AND projects_used>chosen.max_projects)
    OR (chosen.max_repositories IS NOT NULL AND repositories_used>chosen.max_repositories)
    OR (chosen.max_monthly_executions IS NOT NULL AND executions_used>chosen.max_monthly_executions) THEN
      RAISE EXCEPTION 'Target plan quotas exceeded' USING ERRCODE='RVQ01',
      DETAIL=jsonb_build_object('users',jsonb_build_object('used',occupied,'limit',chosen.max_users),
      'projects',jsonb_build_object('used',projects_used,'limit',chosen.max_projects),
      'repositories',jsonb_build_object('used',repositories_used,'limit',chosen.max_repositories),
      'executions',jsonb_build_object('used',executions_used,'limit',chosen.max_monthly_executions))::text;
   END IF;
   kind:=CASE WHEN chosen.price_usd_cents>previous.price_usd_cents THEN 'UPGRADE'::public.subscription_change_type ELSE 'DOWNGRADE'::public.subscription_change_type END;
   UPDATE public.subscriptions SET plan_id=chosen.id WHERE id=sub.id;
 ELSIF p_action='suspend' THEN
   IF sub.status<>'ACTIVE' THEN RAISE EXCEPTION 'Invalid transition' USING ERRCODE='RV409'; END IF;
   kind:='SUSPEND'; UPDATE public.subscriptions SET status='SUSPENDED',suspended_at=clock_timestamp() WHERE id=sub.id;
 ELSIF p_action='reactivate' THEN
   IF sub.status<>'SUSPENDED' OR NOT chosen.is_active THEN RAISE EXCEPTION 'Invalid transition' USING ERRCODE='RV409'; END IF;
   kind:='REACTIVATE'; UPDATE public.subscriptions SET status='ACTIVE',suspended_at=NULL WHERE id=sub.id;
 ELSE RAISE EXCEPTION 'Invalid action' USING ERRCODE='RV422';
 END IF;
 IF length(coalesce(p_reason,''))>1000 THEN RAISE EXCEPTION 'Invalid reason' USING ERRCODE='RV422'; END IF;
 INSERT INTO public.subscription_changes(id,organization_id,subscription_id,previous_plan_id,new_plan_id,change_type,changed_by_membership_id,reason,changed_at)
 VALUES(gen_random_uuid(),actor.organization_id,sub.id,previous.id,chosen.id,kind,actor.id,p_reason,clock_timestamp());
 PERFORM identity._business_event(actor,'subscription',sub.id,p_action,jsonb_build_object('previousPlan',previous.code,'newPlan',chosen.code,'changeType',kind));
 RETURN jsonb_build_object('id',sub.id,'plan',chosen.code,'changeType',kind,'simulated',true);
END $$;

-- Additional identity invariants; no updates to existing business rows.
CREATE FUNCTION public.protect_a5_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME='memberships' AND OLD.user_id IS DISTINCT FROM NEW.user_id THEN RAISE EXCEPTION 'Membership user immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_a5_identity BEFORE UPDATE ON public.memberships FOR EACH ROW EXECUTE FUNCTION public.protect_a5_identity();
CREATE FUNCTION public.protect_a5_technical_history() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF TG_TABLE_NAME='environments' THEN
   IF OLD.project_id IS DISTINCT FROM NEW.project_id OR OLD.code IS DISTINCT FROM NEW.code THEN RAISE EXCEPTION 'Environment identity immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='incidents' THEN
   IF ROW(OLD.created_by_membership_id,OLD.created_at) IS DISTINCT FROM ROW(NEW.created_by_membership_id,NEW.created_at)
   OR (OLD.pipeline_execution_id IS NOT NULL AND ROW(OLD.project_id,OLD.pipeline_execution_id) IS DISTINCT FROM ROW(NEW.project_id,NEW.pipeline_execution_id)) THEN
     RAISE EXCEPTION 'Incident technical evidence immutable' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='versions' THEN
   IF ROW(OLD.version_label,OLD.release_notes,OLD.created_by_membership_id,OLD.created_at) IS DISTINCT FROM ROW(NEW.version_label,NEW.release_notes,NEW.created_by_membership_id,NEW.created_at)
   AND EXISTS(SELECT 1 FROM public.deployment_requests WHERE organization_id=OLD.organization_id AND version_id=OLD.id) THEN
     RAISE EXCEPTION 'Used version metadata immutable' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER protect_a5_history BEFORE UPDATE ON public.environments FOR EACH ROW EXECUTE FUNCTION public.protect_a5_technical_history();
CREATE TRIGGER protect_a5_history BEFORE UPDATE ON public.incidents FOR EACH ROW EXECUTE FUNCTION public.protect_a5_technical_history();
CREATE TRIGGER protect_a5_history BEFORE UPDATE ON public.versions FOR EACH ROW EXECUTE FUNCTION public.protect_a5_technical_history();
-- No physical-delete API is exposed. Preserve A3 SQL ACLs and its RLS DELETE regression.

-- Only the new functions are touched. Previously-applied migrations and A4 ACLs stay intact.
DO $$ DECLARE f record; BEGIN
 FOR f IN SELECT p.oid,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='identity' AND p.proname IN ('_business_actor','_business_event','business_members','business_member_change','business_subscription_change') LOOP
   EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC,releasevantra_auth,releasevantra_app',f.oid::regprocedure);
   EXECUTE format('ALTER FUNCTION %s OWNER TO releasevantra_identity_owner',f.oid::regprocedure);
   IF f.proname LIKE 'business_%' THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO releasevantra_auth',f.oid::regprocedure); END IF;
 END LOOP;
END $$;
REVOKE CREATE ON SCHEMA identity FROM releasevantra_identity_owner;
REVOKE CREATE ON SCHEMA public FROM releasevantra_identity_owner;
COMMIT;
