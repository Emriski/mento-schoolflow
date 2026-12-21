-- Make admission review respect the selected school membership.
-- Prevent non-admin members from using the exposed student-existence helper to probe IDs.
BEGIN;

CREATE OR REPLACE FUNCTION public.schoolflow_review_admission(
  p_student_id uuid,
  p_decision text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_user_id uuid := (SELECT auth.uid());
  v_school_id uuid;
  v_updated integer;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501';
  END IF;

  IF p_decision NOT IN ('approve', 'reject') THEN
    RAISE EXCEPTION 'Decision must be approve or reject';
  END IF;

  v_school_id := public.schoolflow_my_school_id();
  IF v_school_id IS NULL OR NOT (
    private.schoolflow_has_school_role(
      v_school_id,
      ARRAY['admin', 'head_teacher']::text[]
    )
    OR EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = v_user_id
        AND p.school_id = v_school_id
        AND p.role IN ('admin', 'head_teacher')
    )
  ) THEN
    RAISE EXCEPTION 'Only school leadership can review admissions'
      USING ERRCODE = '42501';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription access is required';
  END IF;

  UPDATE public.students s
  SET admission_status = CASE
        WHEN p_decision = 'approve' THEN 'admitted'
        ELSE 'rejected'
      END,
      active = (p_decision = 'approve')
  WHERE s.id = p_student_id
    AND s.school_id = v_school_id
    AND s.admission_status = 'pending';

  GET DIAGNOSTICS v_updated = ROW_COUNT;
  IF v_updated = 0 THEN
    RAISE EXCEPTION 'Pending admission not found in your active school workspace, or it has already been reviewed';
  END IF;

  RETURN jsonb_build_object(
    'student_id', p_student_id,
    'school_id', v_school_id,
    'decision', p_decision,
    'updated', v_updated
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_student_in_school(
  p_student_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT
    (SELECT auth.uid()) IS NOT NULL
    AND private.schoolflow_current_user_subscription_access_allowed(p_school_id)
    AND (
      private.schoolflow_has_school_role(p_school_id, ARRAY['admin']::text[])
      OR EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND p.school_id = p_school_id
          AND p.role = 'admin'
      )
    )
    AND EXISTS (
      SELECT 1
      FROM public.students s
      WHERE s.id = p_student_id
        AND s.school_id = p_school_id
    );
$function$;

REVOKE ALL ON FUNCTION public.schoolflow_review_admission(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_review_admission(uuid, text) TO authenticated;

REVOKE ALL ON FUNCTION public.schoolflow_student_in_school(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_student_in_school(uuid, uuid) TO authenticated;

COMMIT;
