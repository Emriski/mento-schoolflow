-- Keep the exposed RPC as SECURITY INVOKER and isolate elevated aggregate access
-- in the non-exposed private schema.
BEGIN;

CREATE OR REPLACE FUNCTION private.schoolflow_get_staff_population()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_school_id uuid;
  v_total_staff bigint := 0;
  v_total_teachers bigint := 0;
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
      ARRAY['admin', 'head_teacher', 'teacher']::text[]
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = v_user_id
        AND p.school_id = v_school_id
        AND p.role IN ('admin', 'head_teacher', 'teacher')
    )
  ) THEN
    RAISE EXCEPTION 'Staff workspace access required';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription access is required';
  END IF;

  WITH staff_members AS (
    SELECT sm.user_id, sm.role_key
    FROM public.school_memberships sm
    WHERE sm.school_id = v_school_id
      AND sm.status = 'active'
      AND sm.role_key IN ('admin', 'head_teacher', 'teacher')

    UNION ALL

    SELECT p.id AS user_id, p.role AS role_key
    FROM public.profiles p
    WHERE p.school_id = v_school_id
      AND p.role IN ('admin', 'head_teacher', 'teacher')
      AND NOT EXISTS (
        SELECT 1
        FROM public.school_memberships sm
        WHERE sm.school_id = v_school_id
          AND sm.user_id = p.id
      )
  )
  SELECT
    COUNT(DISTINCT user_id),
    COUNT(DISTINCT user_id) FILTER (WHERE role_key = 'teacher')
  INTO v_total_staff, v_total_teachers
  FROM staff_members;

  RETURN jsonb_build_object(
    'total_staff', COALESCE(v_total_staff, 0),
    'total_teachers', COALESCE(v_total_teachers, 0)
  );
END;
$function$;

REVOKE ALL ON FUNCTION private.schoolflow_get_staff_population() FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_get_staff_population() TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_get_staff_population()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.schoolflow_get_staff_population();
$function$;

REVOKE ALL ON FUNCTION public.schoolflow_get_staff_population() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_get_staff_population() TO authenticated;

COMMIT;
