-- Scope active workspace selection to the authenticated Supabase session.
BEGIN;
ALTER TABLE public.user_active_school_contexts ADD COLUMN IF NOT EXISTS session_id uuid;
UPDATE public.user_active_school_contexts SET session_id=gen_random_uuid() WHERE session_id IS NULL;
ALTER TABLE public.user_active_school_contexts ALTER COLUMN session_id SET NOT NULL;
DO $$
DECLARE pk_name text;
BEGIN
  SELECT conname INTO pk_name FROM pg_constraint
  WHERE conrelid='public.user_active_school_contexts'::regclass AND contype='p';
  IF pk_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.user_active_school_contexts DROP CONSTRAINT %I',pk_name);
  END IF;
END $$;
ALTER TABLE public.user_active_school_contexts
  ADD CONSTRAINT user_active_school_contexts_pkey PRIMARY KEY (user_id,session_id);
DROP POLICY IF EXISTS user_active_school_contexts_read_self ON public.user_active_school_contexts;
CREATE POLICY user_active_school_contexts_read_self ON public.user_active_school_contexts
  FOR SELECT TO authenticated
  USING (user_id=(SELECT auth.uid()) AND session_id=((SELECT auth.jwt())->>'session_id')::uuid);

CREATE OR REPLACE FUNCTION public.schoolflow_set_active_school(p_school_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_session_id uuid := NULLIF((SELECT auth.jwt())->>'session_id','')::uuid;
  v_organization_id uuid; v_school_name text; v_organization_name text; v_role text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE='42501'; END IF;
  IF v_session_id IS NULL THEN RAISE EXCEPTION 'A valid authenticated session is required' USING ERRCODE='42501'; END IF;
  SELECT s.organization_id,s.name,o.name INTO v_organization_id,v_school_name,v_organization_name
  FROM public.schools s JOIN public.organizations o ON o.id=s.organization_id
  WHERE s.id=p_school_id AND o.status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'School workspace not found or inactive'; END IF;
  IF NOT private.schoolflow_is_school_member(p_school_id)
    AND NOT private.schoolflow_is_organization_admin(v_organization_id) THEN
    RAISE EXCEPTION 'You do not have access to this school workspace' USING ERRCODE='42501';
  END IF;
  SELECT sm.role_key INTO v_role FROM public.school_memberships sm
  WHERE sm.school_id=p_school_id AND sm.user_id=v_uid AND sm.status='active';
  IF v_role IS NULL THEN v_role:='admin'; END IF;
  INSERT INTO public.user_active_school_contexts(user_id,session_id,school_id,updated_at)
  VALUES (v_uid,v_session_id,p_school_id,now())
  ON CONFLICT (user_id,session_id)
  DO UPDATE SET school_id=EXCLUDED.school_id,updated_at=now();
  RETURN jsonb_build_object('organization_id',v_organization_id,'organization_name',v_organization_name,
    'school_id',p_school_id,'school_name',v_school_name,'role',v_role);
END;
$$;
REVOKE ALL ON FUNCTION public.schoolflow_set_active_school(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_set_active_school(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_my_school_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT c.school_id FROM public.user_active_school_contexts c
      JOIN public.schools s ON s.id=c.school_id
      WHERE c.user_id=(SELECT auth.uid())
        AND c.session_id=((SELECT auth.jwt())->>'session_id')::uuid
        AND (private.schoolflow_is_school_member(c.school_id)
          OR private.schoolflow_is_organization_admin(s.organization_id)) LIMIT 1),
    (SELECT p.school_id FROM public.profiles p
      WHERE p.id=(SELECT auth.uid()) AND private.schoolflow_is_school_member(p.school_id) LIMIT 1)
  );
$$;
REVOKE ALL ON FUNCTION public.schoolflow_my_school_id() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_my_school_id() TO authenticated;
COMMIT;
