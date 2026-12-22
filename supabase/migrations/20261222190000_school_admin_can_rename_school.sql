BEGIN;

CREATE OR REPLACE FUNCTION public.schoolflow_update_school_name(p_school_name text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_school_id uuid;
  v_name text;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  v_name := btrim(COALESCE(p_school_name, ''));
  IF char_length(v_name) < 2 OR char_length(v_name) > 120 THEN
    RAISE EXCEPTION 'School name must be between 2 and 120 characters.';
  END IF;

  v_school_id := public.schoolflow_my_school_id();
  IF v_school_id IS NULL
     OR NOT private.schoolflow_announcement_has_role(v_school_id, ARRAY['admin']::text[]) THEN
    RAISE EXCEPTION 'Only a school administrator can change the school name.'
      USING ERRCODE = '42501';
  END IF;

  UPDATE public.schools
  SET name = v_name
  WHERE id = v_school_id
  RETURNING name INTO v_name;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'School workspace not found.';
  END IF;

  RETURN v_name;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_update_school_name(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_update_school_name(text) TO authenticated;

COMMIT;
NOTIFY pgrst, 'reload schema';