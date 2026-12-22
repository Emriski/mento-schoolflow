-- SECURITY DEFINER bypasses table RLS, so enforce subscription access inside the invite RPC.
CREATE OR REPLACE FUNCTION public.schoolflow_create_invite(p_email text, p_role text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_school uuid := public.schoolflow_my_school_id();
  v_role text := public.schoolflow_my_role();
  v_id uuid;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;

  IF v_school IS NULL THEN
    RAISE EXCEPTION 'Choose an active school workspace before inviting staff' USING ERRCODE = '42501';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_school) THEN
    RAISE EXCEPTION 'School subscription access is required to invite staff' USING ERRCODE = '42501';
  END IF;

  IF v_role NOT IN ('admin','head_teacher') THEN
    RAISE EXCEPTION 'Only school leadership can invite staff' USING ERRCODE = '42501';
  END IF;

  IF p_role NOT IN ('teacher','head_teacher','admin') THEN
    RAISE EXCEPTION 'Invalid staff role';
  END IF;

  IF p_role = 'admin' AND v_role <> 'admin' THEN
    RAISE EXCEPTION 'Only an existing administrator can appoint another administrator' USING ERRCODE = '42501';
  END IF;

  IF coalesce(trim(p_email),'') = '' THEN
    RAISE EXCEPTION 'Email is required';
  END IF;

  INSERT INTO public.school_invites(school_id,email,role,created_by)
  VALUES(v_school,lower(trim(p_email)),p_role,(SELECT auth.uid()))
  ON CONFLICT (school_id,email)
  DO UPDATE SET
    role=excluded.role,
    created_by=excluded.created_by,
    accepted_by=NULL,
    accepted_at=NULL
  RETURNING id INTO v_id;

  RETURN jsonb_build_object(
    'invite_id',v_id,
    'email',lower(trim(p_email)),
    'role',p_role
  );
END;
$function$;
