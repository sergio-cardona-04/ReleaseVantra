-- A4: narrow identity RPCs. HTTP roles never own tables or bypass RLS.
BEGIN;

CREATE SCHEMA identity;
REVOKE ALL ON SCHEMA identity FROM PUBLIC;
ALTER DEFAULT PRIVILEGES IN SCHEMA identity REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE releasevantra_identity_owner IN SCHEMA identity REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
GRANT USAGE ON SCHEMA public, identity TO releasevantra_identity_owner;
GRANT CREATE ON SCHEMA identity TO releasevantra_identity_owner;
GRANT USAGE ON SCHEMA public, identity TO releasevantra_auth;

GRANT SELECT, INSERT ON public.users, public.sessions TO releasevantra_identity_owner;
GRANT UPDATE (last_login_at) ON public.users TO releasevantra_identity_owner;
GRANT UPDATE ON public.sessions TO releasevantra_identity_owner;
GRANT SELECT, INSERT ON public.organizations, public.memberships, public.subscriptions TO releasevantra_identity_owner;
-- SELECT FOR UPDATE/SHARE requires UPDATE privilege; RPCs never change these columns.
GRANT UPDATE (name) ON public.organizations TO releasevantra_identity_owner;
GRANT UPDATE (role) ON public.memberships TO releasevantra_identity_owner;
GRANT SELECT ON public.plans TO releasevantra_identity_owner;
GRANT SELECT, INSERT, UPDATE ON public.organization_invitations TO releasevantra_identity_owner;
-- Identity administration goes through the broker, not the ordinary business connection.
REVOKE INSERT, UPDATE, DELETE ON public.organizations,public.memberships,public.subscriptions,public.organization_invitations FROM releasevantra_app;

-- Only the NOLOGIN function owner can use these additional SELECT policies.
CREATE POLICY identity_own_memberships ON public.memberships FOR SELECT TO releasevantra_identity_owner
USING (user_id = NULLIF(current_setting('app.identity_user_id', true), '')::uuid);
CREATE POLICY identity_own_organizations ON public.organizations FOR SELECT TO releasevantra_identity_owner
USING (EXISTS (SELECT 1 FROM public.memberships m WHERE m.organization_id=organizations.id
 AND m.user_id=NULLIF(current_setting('app.identity_user_id', true), '')::uuid));
CREATE POLICY identity_invitation_token ON public.organization_invitations FOR SELECT TO releasevantra_identity_owner
USING (invitation_token_hash = NULLIF(current_setting('app.invitation_hash', true), ''));

CREATE UNIQUE INDEX invitations_pending_email ON public.organization_invitations(organization_id,email) WHERE status='PENDING';

CREATE FUNCTION identity._session(p_hash text) RETURNS public.sessions
LANGUAGE plpgsql SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE s public.sessions;
BEGIN
 SELECT sessions.* INTO s FROM public.sessions JOIN public.users u ON u.id=sessions.user_id
 WHERE session_token_hash=p_hash AND revoked_at IS NULL AND expires_at>clock_timestamp()
 AND last_seen_at>clock_timestamp()-interval '8 hours'
 AND sessions.created_at>clock_timestamp()-interval '7 days' AND u.status='ACTIVE';
 IF NOT FOUND THEN RAISE EXCEPTION 'Invalid session' USING ERRCODE='RV401'; END IF;
 PERFORM set_config('app.identity_user_id',s.user_id::text,true);
 PERFORM set_config('app.organization_id','',true);
 IF s.last_seen_at<clock_timestamp()-interval '1 minute' THEN
   UPDATE public.sessions SET last_seen_at=clock_timestamp() WHERE id=s.id;
 END IF;
 RETURN s;
END $$;

CREATE FUNCTION identity.profile(p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE s public.sessions; orgs jsonb; selected jsonb; person jsonb;
BEGIN
 s:=identity._session(p_hash);
 SELECT jsonb_build_object('id',u.id,'firstName',u.first_name,'lastName',u.last_name,
 'email',u.email,'emailVerified',u.email_verified_at IS NOT NULL) INTO person FROM public.users u WHERE u.id=s.user_id;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',o.id,'name',o.name,'slug',o.slug,'role',m.role,'membershipId',m.id) ORDER BY o.name),'[]'::jsonb)
 INTO orgs FROM public.memberships m JOIN public.organizations o ON o.id=m.organization_id
 WHERE m.user_id=s.user_id AND m.status='ACTIVE' AND o.status='ACTIVE';
 SELECT value INTO selected FROM jsonb_array_elements(orgs) WHERE value->>'id'=s.active_organization_id::text;
 RETURN jsonb_build_object('user',person,'organizations',orgs,'activeOrganization',selected,
 'session',jsonb_build_object('expiresAt',s.expires_at));
END $$;

CREATE FUNCTION identity.credentials(p_email text) RETURNS TABLE(id uuid,password_hash text,status public.user_status)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
 SELECT u.id,u.password_hash,u.status FROM public.users u WHERE u.email=lower(btrim(p_email))
$$;

CREATE FUNCTION identity._new_session(p_user uuid,p_hash text,p_org uuid,p_lifetime integer) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public,identity,pg_temp AS $$
BEGIN
 IF p_hash !~ '^[a-f0-9]{64}$' OR p_lifetime<60 OR p_lifetime>604800 THEN
   RAISE EXCEPTION 'Invalid session settings' USING ERRCODE='RV422';
 END IF;
 IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_user AND status='ACTIVE') THEN
   RAISE EXCEPTION 'Invalid user' USING ERRCODE='RV401';
 END IF;
 INSERT INTO public.sessions(id,user_id,session_token_hash,active_organization_id,expires_at,last_seen_at)
 VALUES(gen_random_uuid(),p_user,p_hash,p_org,clock_timestamp()+make_interval(secs=>p_lifetime),clock_timestamp());
 UPDATE public.users SET last_login_at=clock_timestamp() WHERE id=p_user;
END $$;

CREATE FUNCTION identity.login(p_user uuid,p_verified_hash text,p_token_hash text,p_lifetime integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
BEGIN
 -- Password verification occurs in the trusted auth service; check the hash did not change meanwhile.
 IF NOT EXISTS(SELECT 1 FROM public.users WHERE id=p_user AND status='ACTIVE' AND password_hash=p_verified_hash) THEN
   RAISE EXCEPTION 'Invalid credentials' USING ERRCODE='RV401';
 END IF;
 PERFORM identity._new_session(p_user,p_token_hash,NULL,p_lifetime);
 RETURN identity.profile(p_token_hash);
END $$;

CREATE FUNCTION identity.logout(p_hash text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
BEGIN UPDATE public.sessions SET revoked_at=coalesce(revoked_at,clock_timestamp()) WHERE session_token_hash=p_hash; END $$;

CREATE FUNCTION identity.activate(p_hash text,p_org uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE s public.sessions;
BEGIN
 s:=identity._session(p_hash);
 IF NOT EXISTS(SELECT 1 FROM public.memberships m JOIN public.organizations o ON o.id=m.organization_id
 WHERE m.user_id=s.user_id AND m.organization_id=p_org AND m.status='ACTIVE' AND o.status='ACTIVE') THEN
   RAISE EXCEPTION 'Organization unavailable' USING ERRCODE='RV404';
 END IF;
 UPDATE public.sessions SET active_organization_id=p_org WHERE id=s.id;
 RETURN identity.profile(p_hash);
END $$;

CREATE FUNCTION identity._organization(p_user uuid,p_data jsonb) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE org_id uuid:=gen_random_uuid(); selected_plan uuid; period_start timestamptz;
BEGIN
 IF coalesce(length(p_data->>'name'),0) NOT BETWEEN 1 AND 150
 OR coalesce(p_data->>'slug','') !~ '^[a-z0-9]+(-[a-z0-9]+)*$'
 OR length(p_data->>'slug')>80 THEN RAISE EXCEPTION 'Invalid organization' USING ERRCODE='RV422'; END IF;
 SELECT id INTO selected_plan FROM public.plans WHERE code::text=p_data->>'plan' AND is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Plan unavailable' USING ERRCODE='RV422'; END IF;
 PERFORM set_config('app.identity_user_id',p_user::text,true);
 PERFORM set_config('app.organization_id',org_id::text,true);
 INSERT INTO public.organizations(id,name,slug,industry,description,timezone,status)
 VALUES(org_id,p_data->>'name',p_data->>'slug',p_data->>'industry',p_data->>'description',p_data->>'timezone','ACTIVE');
 INSERT INTO public.memberships(id,organization_id,user_id,role,status,joined_at)
 VALUES(gen_random_uuid(),org_id,p_user,'ADMIN','ACTIVE',clock_timestamp());
 period_start:=date_trunc('month',clock_timestamp() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
 INSERT INTO public.subscriptions(id,organization_id,plan_id,status,started_at,current_period_start,current_period_end)
 VALUES(gen_random_uuid(),org_id,selected_plan,'ACTIVE',clock_timestamp(),period_start,period_start+interval '1 month');
 RETURN org_id;
END $$;

CREATE FUNCTION identity.register(p_person jsonb,p_org jsonb,p_hash text,p_lifetime integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE user_id uuid:=gen_random_uuid(); org_id uuid;
BEGIN
 INSERT INTO public.users(id,first_name,last_name,email,password_hash,status)
 VALUES(user_id,p_person->>'firstName',p_person->>'lastName',p_person->>'email',p_person->>'passwordHash','ACTIVE');
 org_id:=identity._organization(user_id,p_org);
 PERFORM identity._new_session(user_id,p_hash,org_id,p_lifetime);
 RETURN identity.profile(p_hash);
END $$;

CREATE FUNCTION identity.create_organization(p_hash text,p_org jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE s public.sessions; org_id uuid;
BEGIN
 s:=identity._session(p_hash);
 org_id:=identity._organization(s.user_id,p_org);
 UPDATE public.sessions SET active_organization_id=org_id WHERE id=s.id;
 RETURN identity.profile(p_hash);
END $$;

CREATE FUNCTION identity._lock_organization(p_org uuid) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public,identity,pg_temp AS $$
BEGIN
 PERFORM 1 FROM public.organizations WHERE id=p_org AND status='ACTIVE' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Organization unavailable' USING ERRCODE='RV404'; END IF;
END $$;

CREATE FUNCTION identity._check_capacity(p_org uuid,p_new_seats integer) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE maximum integer; occupied bigint;
BEGIN
 SELECT p.max_users INTO maximum FROM public.subscriptions s JOIN public.plans p ON p.id=s.plan_id
 WHERE s.organization_id=p_org AND s.status='ACTIVE' AND p.is_active;
 IF NOT FOUND THEN RAISE EXCEPTION 'Subscription unavailable' USING ERRCODE='RV409'; END IF;
 SELECT (SELECT count(*) FROM public.memberships WHERE organization_id=p_org AND status='ACTIVE')
 +(SELECT count(*) FROM public.organization_invitations WHERE organization_id=p_org AND status='PENDING' AND expires_at>clock_timestamp()) INTO occupied;
 IF maximum IS NOT NULL AND occupied+p_new_seats>maximum THEN
   RAISE EXCEPTION 'No membership capacity' USING ERRCODE='RV409';
 END IF;
END $$;

CREATE FUNCTION identity.issue_invitation(p_session text,p_org uuid,p_email text,p_role public.membership_role,p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE s public.sessions; actor uuid; invitation_id uuid:=gen_random_uuid(); expires timestamptz:=clock_timestamp()+interval '48 hours';
BEGIN
 s:=identity._session(p_session);
 IF s.active_organization_id IS DISTINCT FROM p_org THEN RAISE EXCEPTION 'Organization unavailable' USING ERRCODE='RV404'; END IF;
 PERFORM set_config('app.organization_id',p_org::text,true);
 PERFORM identity._lock_organization(p_org);
 SELECT id INTO actor FROM public.memberships WHERE organization_id=p_org AND user_id=s.user_id AND status='ACTIVE' AND role='ADMIN' FOR SHARE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Administrator required' USING ERRCODE='RV403'; END IF;
 IF p_hash !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Invalid invitation settings' USING ERRCODE='RV422'; END IF;
 IF EXISTS(SELECT 1 FROM public.memberships m JOIN public.users u ON u.id=m.user_id WHERE m.organization_id=p_org AND u.email=lower(btrim(p_email))) THEN
   RAISE EXCEPTION 'Membership already exists' USING ERRCODE='RV409';
 END IF;
 UPDATE public.organization_invitations SET status='EXPIRED' WHERE organization_id=p_org AND status='PENDING' AND expires_at<=clock_timestamp();
 PERFORM identity._check_capacity(p_org,1);
 INSERT INTO public.organization_invitations(id,organization_id,email,role,invited_by_membership_id,invitation_token_hash,status,expires_at)
 VALUES(invitation_id,p_org,lower(btrim(p_email)),p_role,actor,p_hash,'PENDING',expires);
 RETURN jsonb_build_object('id',invitation_id,'email',lower(btrim(p_email)),'role',p_role,'expiresAt',expires);
END $$;

CREATE FUNCTION identity._invitation(p_hash text) RETURNS public.organization_invitations
LANGUAGE plpgsql SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE invitation public.organization_invitations;
BEGIN
 PERFORM set_config('app.invitation_hash',p_hash,true);
 SELECT * INTO invitation FROM public.organization_invitations WHERE invitation_token_hash=p_hash AND status='PENDING' AND expires_at>clock_timestamp();
 IF NOT FOUND THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='RV404'; END IF;
 RETURN invitation;
END $$;

CREATE FUNCTION identity.preview_invitation(p_hash text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE invitation public.organization_invitations; org_name text;
BEGIN
 invitation:=identity._invitation(p_hash);
 PERFORM set_config('app.organization_id',invitation.organization_id::text,true);
 SELECT name INTO org_name FROM public.organizations WHERE id=invitation.organization_id AND status='ACTIVE';
 IF NOT FOUND THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='RV404'; END IF;
 RETURN jsonb_build_object('organizationName',org_name,'email',invitation.email,'role',invitation.role,'expiresAt',invitation.expires_at);
END $$;

CREATE FUNCTION identity.accept_invitation(p_hash text,p_session text,p_person jsonb,p_new_session text,p_lifetime integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,identity,pg_temp AS $$
DECLARE invitation public.organization_invitations; s public.sessions; person public.users; v_user uuid;
BEGIN
 IF p_session IS NOT NULL THEN s:=identity._session(p_session); END IF;
 invitation:=identity._invitation(p_hash);
 PERFORM set_config('app.organization_id',invitation.organization_id::text,true);
 -- Every invitation mutation takes the organization lock BEFORE the invitation row lock.
 PERFORM identity._lock_organization(invitation.organization_id);
 SELECT * INTO invitation FROM public.organization_invitations WHERE id=invitation.id AND status='PENDING' AND expires_at>clock_timestamp() FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='RV404'; END IF;
 SELECT * INTO person FROM public.users WHERE email=invitation.email;
 IF FOUND THEN
   IF s.id IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='RV401'; END IF;
   IF s.user_id<>person.id THEN RAISE EXCEPTION 'Invitation account mismatch' USING ERRCODE='RV403'; END IF;
   v_user:=person.id;
 ELSE
   IF p_session IS NOT NULL THEN
     RAISE EXCEPTION 'Invitation account mismatch' USING ERRCODE='RV403';
   END IF;
   IF p_person IS NULL OR lower(btrim(p_person->>'email')) IS DISTINCT FROM invitation.email THEN
     RAISE EXCEPTION 'Invitation account mismatch' USING ERRCODE='RV422';
   END IF;
   v_user:=gen_random_uuid();
   INSERT INTO public.users(id,first_name,last_name,email,password_hash,status)
   VALUES(v_user,p_person->>'firstName',p_person->>'lastName',invitation.email,p_person->>'passwordHash','ACTIVE');
 END IF;
 PERFORM set_config('app.identity_user_id',v_user::text,true);
 PERFORM set_config('app.organization_id',invitation.organization_id::text,true);
 IF EXISTS(SELECT 1 FROM public.memberships WHERE organization_id=invitation.organization_id AND user_id=v_user) THEN
   RAISE EXCEPTION 'Membership already exists' USING ERRCODE='RV409';
 END IF;
 PERFORM identity._check_capacity(invitation.organization_id,0);
 INSERT INTO public.memberships(id,organization_id,user_id,role,status,joined_at)
 VALUES(gen_random_uuid(),invitation.organization_id,v_user,invitation.role,'ACTIVE',clock_timestamp());
 UPDATE public.organization_invitations SET status='ACCEPTED',accepted_at=clock_timestamp() WHERE id=invitation.id;
 IF s.id IS NOT NULL THEN UPDATE public.sessions SET revoked_at=clock_timestamp() WHERE id=s.id; END IF;
 PERFORM identity._new_session(v_user,p_new_session,invitation.organization_id,p_lifetime);
 RETURN identity.profile(p_new_session);
END $$;

-- Functions are created, secured and transferred in one transaction. Never expose helpers.
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA identity FROM PUBLIC,releasevantra_app,releasevantra_permission_test,releasevantra_auth;
DO $$
DECLARE f record;
BEGIN
 FOR f IN SELECT p.oid,p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='identity' LOOP
   EXECUTE format('ALTER FUNCTION %s OWNER TO releasevantra_identity_owner',f.oid::regprocedure);
   IF f.proname IN ('profile','credentials','login','logout','activate','register','create_organization','issue_invitation','preview_invitation','accept_invitation') THEN
     EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO releasevantra_auth',f.oid::regprocedure);
   END IF;
 END LOOP;
END $$;
REVOKE CREATE ON SCHEMA identity FROM releasevantra_identity_owner;

COMMIT;
