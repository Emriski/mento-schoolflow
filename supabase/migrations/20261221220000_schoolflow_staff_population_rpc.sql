-- Keep the exposed staff-population RPC as SECURITY INVOKER.
-- The private helper owns the aggregate query and role checks.
-- Count all active staff roles in the denominator, not only administrators/teachers.
BEGIN;

DROP INDEX IF EXISTS public.idx_school_memberships_active_staff_population;

CREATE INDEX idx_school_memberships_active_staff_population
  ON public.school_memberships (school_id, role_key, user_id)
  WHERE status = 'active'
    AND role_key IN ('admin', 'head_teacher', 'teacher', 'finance', 'staff');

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
