-- SchoolFlow: Additive multi-child parent & student profile enhancements
-- Safe, non-destructive migration:
-- 1. Preserves all existing users, student_guardians rows, and RLS policies.
-- 2. Adds optional student photo_url column for displaying child profile photos.
-- 3. Adds composite index on student_guardians(guardian_user_id, school_id, student_id)
--    for fast multi-child parent lookups without scanning.
-- 4. Provides an idempotent helper RPC schoolflow_link_sibling_guardian so school
--    leadership can link an additional child to an existing parent email/account
--    without creating duplicate parent accounts.

ALTER TABLE public.students
  ADD COLUMN IF NOT EXISTS photo_url text;

CREATE INDEX IF NOT EXISTS idx_student_guardians_user_school_student
  ON public.student_guardians (guardian_user_id, school_id, student_id)
  WHERE guardian_user_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_student_guardians_school_email
  ON public.student_guardians (school_id, lower(guardian_email))
  WHERE guardian_email IS NOT NULL;

CREATE OR REPLACE FUNCTION public.schoolflow_link_sibling_guardian(
  p_student_id uuid,
  p_guardian_email text,
  p_guardian_name text DEFAULT NULL,
  p_guardian_phone text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth, pg_temp
AS $$
DECLARE
  v_actor_school uuid;
  v_actor_role text;
  v_student_school uuid;
  v_clean_email text;
  v_existing_user_id uuid;
  v_existing_row record;
  v_linked boolean := false;
BEGIN
  v_actor_school := public.schoolflow_my_school_id();
  v_actor_role := public.schoolflow_my_role();

  IF v_actor_school IS NULL OR v_actor_role NOT IN ('admin', 'head_teacher') THEN
    RAISE EXCEPTION 'Only school administrators or head teachers can manage guardian links.';
  END IF;

  SELECT s.school_id INTO v_student_school
  FROM public.students s
  WHERE s.id = p_student_id;

  IF v_student_school IS NULL OR v_student_school <> v_actor_school THEN
    RAISE EXCEPTION 'Student not found in your active school workspace.';
  END IF;

  v_clean_email := lower(btrim(COALESCE(p_guardian_email, '')));
  IF v_clean_email = '' OR v_clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'Enter a valid guardian email address.';
  END IF;

  -- Reuse an existing verified parent auth user (never staff, never creates duplicates).
  SELECT u.id INTO v_existing_user_id
  FROM auth.users u
  WHERE lower(u.email) = v_clean_email
    AND u.email_confirmed_at IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = u.id)
  ORDER BY u.created_at ASC
  LIMIT 1;

  SELECT * INTO v_existing_row
  FROM public.student_guardians g
  WHERE g.school_id = v_actor_school
    AND g.student_id = p_student_id
    AND (
      lower(COALESCE(g.guardian_email, '')) = v_clean_email
      OR (v_existing_user_id IS NOT NULL AND g.guardian_user_id = v_existing_user_id)
    )
  LIMIT 1;

  IF FOUND THEN
    UPDATE public.student_guardians
    SET guardian_email = v_clean_email,
        guardian_name = COALESCE(NULLIF(btrim(p_guardian_name), ''), guardian_name),
        guardian_phone = COALESCE(NULLIF(btrim(p_guardian_phone), ''), guardian_phone),
        guardian_user_id = COALESCE(guardian_user_id, v_existing_user_id)
    WHERE student_id = p_student_id
      AND school_id = v_actor_school
      AND (
        lower(COALESCE(guardian_email, '')) = v_clean_email
        OR (v_existing_user_id IS NOT NULL AND guardian_user_id = v_existing_user_id)
      );
    v_linked := (v_existing_user_id IS NOT NULL OR v_existing_row.guardian_user_id IS NOT NULL);
  ELSE
    -- Try updating an unlinked guardian row on this student with no email yet;
    -- otherwise insert an additional guardian row when the table allows multiple guardians per student.
    UPDATE public.student_guardians
    SET guardian_email = v_clean_email,
        guardian_name = COALESCE(NULLIF(btrim(p_guardian_name), ''), guardian_name),
        guardian_phone = COALESCE(NULLIF(btrim(p_guardian_phone), ''), guardian_phone),
        guardian_user_id = COALESCE(guardian_user_id, v_existing_user_id)
    WHERE student_id = p_student_id
      AND school_id = v_actor_school
      AND guardian_user_id IS NULL
      AND NULLIF(btrim(COALESCE(guardian_email, '')), '') IS NULL;

    IF NOT FOUND THEN
      INSERT INTO public.student_guardians (
        school_id,
        student_id,
        guardian_name,
        guardian_phone,
        guardian_email,
        guardian_user_id
      )
      VALUES (
        v_actor_school,
        p_student_id,
        COALESCE(NULLIF(btrim(p_guardian_name), ''), 'Parent / Guardian'),
        NULLIF(btrim(COALESCE(p_guardian_phone, '')), ''),
        v_clean_email,
        v_existing_user_id
      );
    END IF;
    v_linked := (v_existing_user_id IS NOT NULL);
  END IF;

  RETURN jsonb_build_object(
    'student_id', p_student_id,
    'school_id', v_actor_school,
    'guardian_email', v_clean_email,
    'linked_existing_account', v_linked,
    'guardian_user_id', v_existing_user_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_link_sibling_guardian(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_link_sibling_guardian(uuid, text, text, text) TO authenticated;
