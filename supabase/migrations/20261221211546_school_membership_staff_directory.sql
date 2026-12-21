-- Return the active staff directory from school-scoped memberships, not the
-- legacy one-school profile.school_id field.
BEGIN;

CREATE OR REPLACE FUNCTION private.schoolflow_list_school_staff_impl()
RETURNS TABLE(id uuid, full_name text, role text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_school_id uuid;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_school_id := public.schoolflow_my_school_id();
  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'No active school workspace';
  END IF;

  IF NOT (
    private.schoolflow_has_school_role(
      v_school_id,
      ARRAY['admin','head_teacher']::text[]
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = v_user_id
        AND p.school_id = v_school_id
        AND p.role IN ('admin','head_teacher')
    )
  ) THEN
    RAISE EXCEPTION 'School leadership access required';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription access is required';
  END IF;

  RETURN QUERY
  WITH staff_members AS (
    SELECT sm.user_id, sm.role_key::text AS role_key
    FROM public.school_memberships sm
    WHERE sm.school_id = v_school_id
      AND sm.status = 'active'
      AND sm.role_key IN ('admin','head_teacher','teacher')

    UNION

    SELECT p.id AS user_id, p.role::text AS role_key
    FROM public.profiles p
    WHERE p.school_id = v_school_id
      AND p.role IN ('admin','head_teacher','teacher')
      AND NOT EXISTS (
        SELECT 1
        FROM public.school_memberships sm
        WHERE sm.school_id = v_school_id
          AND sm.user_id = p.id
      )
  )
  SELECT
    m.user_id,
    COALESCE(NULLIF(btrim(p.full_name), ''), 'Staff member')::text,
    m.role_key
  FROM staff_members m
  LEFT JOIN public.profiles p ON p.id = m.user_id
  ORDER BY 2, 1;
END;
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_list_school_staff()
RETURNS TABLE(id uuid, full_name text, role text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT * FROM private.schoolflow_list_school_staff_impl();
$function$;

GRANT USAGE ON SCHEMA private TO authenticated;
REVOKE ALL ON FUNCTION private.schoolflow_list_school_staff_impl() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_list_school_staff_impl() TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_list_school_staff() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_list_school_staff() TO authenticated;

COMMIT;
