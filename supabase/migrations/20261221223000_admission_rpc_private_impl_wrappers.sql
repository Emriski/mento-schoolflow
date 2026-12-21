-- Move authenticated admission-number implementations out of the exposed public schema.
-- Public RPC names remain stable as SECURITY INVOKER wrappers.
BEGIN;

ALTER FUNCTION public.schoolflow_get_admission_number_config(text) SET SCHEMA private;
ALTER FUNCTION private.schoolflow_get_admission_number_config(text) RENAME TO schoolflow_get_admission_number_config_impl;

ALTER FUNCTION public.schoolflow_save_admission_number_config(text,boolean,text,integer,integer,text,text,text) SET SCHEMA private;
ALTER FUNCTION private.schoolflow_save_admission_number_config(text,boolean,text,integer,integer,text,text,text) RENAME TO schoolflow_save_admission_number_config_impl;

ALTER FUNCTION public.schoolflow_register_student_with_admission_number(uuid,text,text,date,date,text,text,text,text,text,text) SET SCHEMA private;
ALTER FUNCTION private.schoolflow_register_student_with_admission_number(uuid,text,text,date,date,text,text,text,text,text,text) RENAME TO schoolflow_register_student_with_admission_number_impl;

CREATE OR REPLACE FUNCTION public.schoolflow_get_admission_number_config(
  p_academic_year text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.schoolflow_get_admission_number_config_impl($1);
$$;

CREATE OR REPLACE FUNCTION public.schoolflow_save_admission_number_config(
  p_prefix text,
  p_include_year boolean,
  p_year_format text,
  p_starting_number integer,
  p_number_length integer,
  p_separator text,
  p_reset_policy text,
  p_academic_year text DEFAULT ''
)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.schoolflow_save_admission_number_config_impl($1,$2,$3,$4,$5,$6,$7,$8);
$$;

CREATE OR REPLACE FUNCTION public.schoolflow_register_student_with_admission_number(
  p_class_id uuid,
  p_full_name text,
  p_admission_status text DEFAULT 'admitted',
  p_admission_date date DEFAULT CURRENT_DATE,
  p_date_of_birth date DEFAULT NULL,
  p_guardian_name text DEFAULT NULL,
  p_guardian_phone text DEFAULT NULL,
  p_guardian_email text DEFAULT NULL,
  p_explicit_student_code text DEFAULT NULL,
  p_academic_year text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
VOLATILE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.schoolflow_register_student_with_admission_number_impl(
    $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11
  );
$$;

REVOKE ALL ON FUNCTION private.schoolflow_get_admission_number_config_impl(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.schoolflow_save_admission_number_config_impl(text,boolean,text,integer,integer,text,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.schoolflow_register_student_with_admission_number_impl(uuid,text,text,date,date,text,text,text,text,text,text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION private.schoolflow_get_admission_number_config_impl(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.schoolflow_save_admission_number_config_impl(text,boolean,text,integer,integer,text,text,text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.schoolflow_register_student_with_admission_number_impl(uuid,text,text,date,date,text,text,text,text,text,text) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.schoolflow_get_admission_number_config(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.schoolflow_save_admission_number_config(text,boolean,text,integer,integer,text,text,text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.schoolflow_register_student_with_admission_number(uuid,text,text,date,date,text,text,text,text,text,text) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.schoolflow_get_admission_number_config(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_save_admission_number_config(text,boolean,text,integer,integer,text,text,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_register_student_with_admission_number(uuid,text,text,date,date,text,text,text,text,text,text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
