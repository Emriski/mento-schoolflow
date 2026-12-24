-- Store student profile photos with a narrowly scoped, school-aware RPC.
-- The browser compresses images and stores small PNG/JPEG/WebP data URLs in students.photo_url.
-- The RPC verifies the signed-in user's active school, role, and subscription before changing one photo.

ALTER TABLE public.students ADD COLUMN IF NOT EXISTS photo_url text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.students'::regclass
      AND conname='students_photo_url_safe_data_url_check'
  ) THEN
    ALTER TABLE public.students
      ADD CONSTRAINT students_photo_url_safe_data_url_check
      CHECK (
        photo_url IS NULL OR (
          length(photo_url) <= 240000
          AND photo_url ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
        )
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.schoolflow_update_student_photo(
  p_student_id uuid,
  p_photo_url text
)
RETURNS TABLE (id uuid, photo_url text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_school_id uuid;
  v_role text;
  v_sub_allowed boolean := true;
  v_updated_id uuid;
  v_updated_photo text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in is required to update a student photo.' USING ERRCODE='42501';
  END IF;
  IF p_student_id IS NULL THEN
    RAISE EXCEPTION 'A valid student must be selected.' USING ERRCODE='22023';
  END IF;
  IF p_photo_url IS NOT NULL AND (
    length(p_photo_url) > 240000 OR
    p_photo_url !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
  ) THEN
    RAISE EXCEPTION 'Student photo must be a compressed PNG, JPEG, or WebP image.' USING ERRCODE='22023';
  END IF;

  IF to_regprocedure('public.schoolflow_my_school_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.schoolflow_my_school_id()' INTO v_school_id;
  END IF;
  IF v_school_id IS NULL THEN
    SELECT p.school_id INTO v_school_id FROM public.profiles p WHERE p.id=v_uid LIMIT 1;
  END IF;
  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'Active school workspace not found.' USING ERRCODE='42501';
  END IF;

  IF to_regprocedure('public.schoolflow_my_role()') IS NOT NULL THEN
    EXECUTE 'SELECT public.schoolflow_my_role()' INTO v_role;
  ELSE
    SELECT p.role INTO v_role FROM public.profiles p WHERE p.id=v_uid AND p.school_id=v_school_id LIMIT 1;
  END IF;
  IF v_role NOT IN ('admin','head_teacher') THEN
    RAISE EXCEPTION 'Only school administrators and head teachers can manage student photos.' USING ERRCODE='42501';
  END IF;

  IF to_regprocedure('private.schoolflow_current_user_subscription_access_allowed(uuid)') IS NOT NULL THEN
    EXECUTE 'SELECT private.schoolflow_current_user_subscription_access_allowed($1)' INTO v_sub_allowed USING v_school_id;
    IF NOT coalesce(v_sub_allowed,false) THEN
      RAISE EXCEPTION 'Your school subscription is currently locked. Renew to update student photos.' USING ERRCODE='42501';
    END IF;
  END IF;

  UPDATE public.students s
  SET photo_url=p_photo_url
  WHERE s.id=p_student_id AND s.school_id=v_school_id
  RETURNING s.id,s.photo_url INTO v_updated_id,v_updated_photo;
  IF v_updated_id IS NULL THEN
    RAISE EXCEPTION 'Student not found in the active school workspace.' USING ERRCODE='P0002';
  END IF;
  RETURN QUERY SELECT v_updated_id,v_updated_photo;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_update_student_photo(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_update_student_photo(uuid,text) TO authenticated, service_role;
NOTIFY pgrst, 'reload schema';
