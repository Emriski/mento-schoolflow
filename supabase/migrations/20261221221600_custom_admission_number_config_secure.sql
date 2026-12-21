-- =============================================================================
-- SchoolFlow Additive Migration: Custom Admission Number Configuration
-- Safe, incremental, idempotent, multi-tenant, concurrency-safe PostgreSQL RPCs.
--
-- Data Protection Guarantees:
--   1. Never modifies or regenerates existing students' student_code values.
--   2. Preserves assigned admission numbers permanently via immutability trigger.
--   3. Never reuses previously allocated admission numbers (even after deletion).
--   4. Prevents concurrent duplicate allocation via transaction advisory lock +
--      atomic sequence upsert + unique index.
-- =============================================================================

-- 1. Per-school admission number configuration
CREATE TABLE IF NOT EXISTS public.school_admission_number_configs (
  school_id uuid PRIMARY KEY REFERENCES public.schools(id) ON DELETE CASCADE,
  prefix text NOT NULL DEFAULT 'SF' CHECK (prefix ~ '^[A-Z0-9]{1,12}$'),
  include_year boolean NOT NULL DEFAULT true,
  year_format text NOT NULL DEFAULT 'YYYY' CHECK (year_format IN ('YYYY')),
  starting_number integer NOT NULL DEFAULT 1 CHECK (starting_number >= 1 AND starting_number <= 99999999),
  number_length integer NOT NULL DEFAULT 3 CHECK (number_length BETWEEN 3 AND 10),
  separator text NOT NULL DEFAULT '/' CHECK (separator IN ('/', '-', '')),
  reset_policy text NOT NULL DEFAULT 'academic_year' CHECK (reset_policy IN ('academic_year', 'continuous')),
  current_academic_year text NOT NULL DEFAULT '',
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_adm_cfg_digits_cover_start_check
    CHECK (number_length >= char_length(starting_number::text))
);

-- 2. Per-school monotonic sequence counters (one per academic year or single 'CONTINUOUS')
CREATE TABLE IF NOT EXISTS public.school_admission_number_sequences (
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  sequence_key text NOT NULL CHECK (char_length(btrim(sequence_key)) BETWEEN 1 AND 64),
  last_number integer NOT NULL DEFAULT 0 CHECK (last_number >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, sequence_key)
);

-- 3. Permanent allocation & idempotency ledger (survives student deletions so numbers are never reused)
CREATE TABLE IF NOT EXISTS public.school_admission_number_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
  admission_number text NOT NULL CHECK (char_length(btrim(admission_number)) BETWEEN 3 AND 80),
  sequence_key text NOT NULL,
  sequence_number integer NOT NULL CHECK (sequence_number >= 1),
  idempotency_key text,
  allocated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS school_adm_alloc_school_number_uidx
  ON public.school_admission_number_allocations (school_id, lower(btrim(admission_number)));

CREATE UNIQUE INDEX IF NOT EXISTS school_adm_alloc_school_idempotency_uidx
  ON public.school_admission_number_allocations (school_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS school_adm_alloc_school_created_idx
  ON public.school_admission_number_allocations (school_id, created_at DESC);

-- 4. Guarded unique index on students(school_id, lower(btrim(student_code)))
-- Only creates if no pre-existing legacy duplicates exist, ensuring zero disruption to legacy data.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_indexes
    WHERE schemaname = 'public'
      AND tablename = 'students'
      AND indexname = 'students_school_student_code_uidx'
  ) THEN
    IF NOT EXISTS (
      SELECT 1
      FROM public.students
      WHERE student_code IS NOT NULL AND btrim(student_code) <> ''
      GROUP BY school_id, lower(btrim(student_code))
      HAVING count(*) > 1
    ) THEN
      CREATE UNIQUE INDEX students_school_student_code_uidx
        ON public.students (school_id, lower(btrim(student_code)))
        WHERE student_code IS NOT NULL AND btrim(student_code) <> '';
    END IF;
  END IF;
END $$;

-- 5. Permanent admission number preservation trigger on public.students
-- Prevents overwriting an already-assigned admission number while allowing legacy NULL codes to remain untouched.
CREATE OR REPLACE FUNCTION public.schoolflow_preserve_student_admission_number()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.student_code IS NOT NULL
     AND btrim(OLD.student_code) <> ''
     AND NEW.student_code IS DISTINCT FROM OLD.student_code THEN
    RAISE EXCEPTION 'Assigned admission numbers are permanent and cannot be modified.'
      USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_preserve_student_admission_number ON public.students;
CREATE TRIGGER trg_preserve_student_admission_number
  BEFORE UPDATE OF student_code ON public.students
  FOR EACH ROW
  EXECUTE FUNCTION public.schoolflow_preserve_student_admission_number();

-- 6. Row Level Security (strict multi-tenant + admin/owner write isolation)
ALTER TABLE public.school_admission_number_configs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_admission_number_sequences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_admission_number_allocations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS school_adm_cfg_select_staff ON public.school_admission_number_configs;
CREATE POLICY school_adm_cfg_select_staff
  ON public.school_admission_number_configs
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(public.school_admission_number_configs.school_id)
    AND public.school_admission_number_configs.school_id = public.schoolflow_my_school_id()
    AND (
      EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid()) AND p.school_id = public.school_admission_number_configs.school_id
          AND p.role IN ('admin', 'head_teacher')
      )
      OR EXISTS (
        SELECT 1 FROM public.school_memberships m
        WHERE m.user_id = (SELECT auth.uid()) AND m.school_id = public.school_admission_number_configs.school_id
          AND m.role_key IN ('admin', 'head_teacher') AND m.status = 'active'
      )
      OR EXISTS (
        SELECT 1 FROM public.school_ownership_history oh
        WHERE oh.school_id = public.school_admission_number_configs.school_id
          AND oh.owner_user_id = (SELECT auth.uid())
          AND oh.is_current = true AND oh.effective_to IS NULL
      )
      OR EXISTS (
        SELECT 1 FROM public.schools s
        JOIN public.organizations o ON o.id = s.organization_id AND o.status = 'active'
        JOIN public.organization_memberships om
          ON om.organization_id = o.id AND om.user_id = (SELECT auth.uid())
         AND om.status = 'active'
         AND om.role_key IN ('organization_owner', 'organization_admin')
        WHERE s.id = public.school_admission_number_configs.school_id
      )
    )
  );

DROP POLICY IF EXISTS school_adm_seq_select_staff ON public.school_admission_number_sequences;
CREATE POLICY school_adm_seq_select_staff
  ON public.school_admission_number_sequences
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(public.school_admission_number_sequences.school_id)
    AND public.school_admission_number_sequences.school_id = public.schoolflow_my_school_id()
    AND (
      EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid()) AND p.school_id = public.school_admission_number_sequences.school_id
          AND p.role IN ('admin', 'head_teacher')
      )
      OR EXISTS (
        SELECT 1 FROM public.school_memberships m
        WHERE m.user_id = (SELECT auth.uid()) AND m.school_id = public.school_admission_number_sequences.school_id
          AND m.role_key IN ('admin', 'head_teacher') AND m.status = 'active'
      )
      OR EXISTS (
        SELECT 1 FROM public.school_ownership_history oh
        WHERE oh.school_id = public.school_admission_number_sequences.school_id
          AND oh.owner_user_id = (SELECT auth.uid())
          AND oh.is_current = true AND oh.effective_to IS NULL
      )
      OR EXISTS (
        SELECT 1 FROM public.schools s
        JOIN public.organizations o ON o.id = s.organization_id AND o.status = 'active'
        JOIN public.organization_memberships om
          ON om.organization_id = o.id AND om.user_id = (SELECT auth.uid())
         AND om.status = 'active'
         AND om.role_key IN ('organization_owner', 'organization_admin')
        WHERE s.id = public.school_admission_number_sequences.school_id
      )
    )
  );

DROP POLICY IF EXISTS school_adm_alloc_select_staff ON public.school_admission_number_allocations;
CREATE POLICY school_adm_alloc_select_staff
  ON public.school_admission_number_allocations
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(public.school_admission_number_allocations.school_id)
    AND public.school_admission_number_allocations.school_id = public.schoolflow_my_school_id()
    AND (
      EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid()) AND p.school_id = public.school_admission_number_allocations.school_id
          AND p.role IN ('admin', 'head_teacher')
      )
      OR EXISTS (
        SELECT 1 FROM public.school_memberships m
        WHERE m.user_id = (SELECT auth.uid()) AND m.school_id = public.school_admission_number_allocations.school_id
          AND m.role_key IN ('admin', 'head_teacher') AND m.status = 'active'
      )
      OR EXISTS (
        SELECT 1 FROM public.school_ownership_history oh
        WHERE oh.school_id = public.school_admission_number_allocations.school_id
          AND oh.owner_user_id = (SELECT auth.uid())
          AND oh.is_current = true AND oh.effective_to IS NULL
      )
      OR EXISTS (
        SELECT 1 FROM public.schools s
        JOIN public.organizations o ON o.id = s.organization_id AND o.status = 'active'
        JOIN public.organization_memberships om
          ON om.organization_id = o.id AND om.user_id = (SELECT auth.uid())
         AND om.status = 'active'
         AND om.role_key IN ('organization_owner', 'organization_admin')
        WHERE s.id = public.school_admission_number_allocations.school_id
      )
    )
  );

REVOKE ALL ON public.school_admission_number_configs FROM PUBLIC, anon;
REVOKE ALL ON public.school_admission_number_sequences FROM PUBLIC, anon;
REVOKE ALL ON public.school_admission_number_allocations FROM PUBLIC, anon;
GRANT SELECT ON public.school_admission_number_configs TO authenticated;
GRANT SELECT ON public.school_admission_number_sequences TO authenticated;
GRANT SELECT ON public.school_admission_number_allocations TO authenticated;

-- 7. Pure SQL formatter matching src/admission-number-utils.js
CREATE OR REPLACE FUNCTION public.schoolflow_format_admission_number(
  p_prefix text,
  p_include_year boolean,
  p_year_digits text,
  p_separator text,
  p_number_length integer,
  p_sequence_number integer
)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_seq_str text := p_sequence_number::text;
  v_padded text;
BEGIN
  IF char_length(v_seq_str) < GREATEST(1, COALESCE(p_number_length, 3)) THEN
    v_padded := lpad(v_seq_str, GREATEST(1, COALESCE(p_number_length, 3)), '0');
  ELSE
    v_padded := v_seq_str;
  END IF;

  IF COALESCE(p_include_year, true) THEN
    RETURN COALESCE(p_prefix, 'SF') || COALESCE(p_separator, '/') || COALESCE(p_year_digits, to_char(now(), 'YYYY')) || COALESCE(p_separator, '/') || v_padded;
  END IF;
  RETURN COALESCE(p_prefix, 'SF') || COALESCE(p_separator, '/') || v_padded;
END;
$$;

-- Helper: resolve effective academic year (configured > default Sept-Aug)
CREATE OR REPLACE FUNCTION public.schoolflow_resolve_academic_year(
  p_requested_year text,
  p_configured_year text
)
RETURNS text
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
DECLARE
  v_req text := btrim(COALESCE(p_requested_year, ''));
  v_cfg text := btrim(COALESCE(p_configured_year, ''));
  v_start integer;
BEGIN
  IF v_req ~ '^\d{4}(/\d{4})?$' THEN
    RETURN v_req;
  END IF;
  IF v_cfg ~ '^\d{4}(/\d{4})?$' THEN
    RETURN v_cfg;
  END IF;
  v_start := CASE
    WHEN extract(month FROM now()) >= 9 THEN extract(year FROM now())::integer
    ELSE extract(year FROM now())::integer - 1
  END;
  RETURN v_start::text || '/' || (v_start + 1)::text;
END;
$$;

-- Helper: verify caller is admin or current school owner for a school
CREATE OR REPLACE FUNCTION private.schoolflow_can_manage_admission_config_impl(
  p_school_id uuid, p_user_id uuid
)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT p_user_id IS NOT NULL
    AND p_school_id IS NOT NULL
    AND (p_user_id = (SELECT auth.uid()) OR (SELECT auth.role()) = 'service_role')
    AND (
      EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = p_user_id AND p.school_id = p_school_id AND p.role = 'admin'
      )
      OR EXISTS (
        SELECT 1 FROM public.school_memberships m
        WHERE m.user_id = p_user_id AND m.school_id = p_school_id
          AND m.role_key = 'admin' AND m.status = 'active'
      )
      OR EXISTS (
        SELECT 1 FROM public.school_ownership_history oh
        WHERE oh.school_id = p_school_id AND oh.owner_user_id = p_user_id
          AND oh.is_current = true AND oh.effective_to IS NULL
      )
      OR EXISTS (
        SELECT 1
        FROM public.schools s
        JOIN public.organizations o ON o.id = s.organization_id AND o.status = 'active'
        JOIN public.organization_memberships om
          ON om.organization_id = o.id AND om.user_id = p_user_id
         AND om.status = 'active'
         AND om.role_key IN ('organization_owner', 'organization_admin')
        WHERE s.id = p_school_id
      )
    );
$$;

REVOKE ALL ON FUNCTION private.schoolflow_can_manage_admission_config_impl(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_can_manage_admission_config_impl(uuid, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.schoolflow_can_manage_admission_config(
  p_school_id uuid, p_user_id uuid
)
RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT private.schoolflow_can_manage_admission_config_impl($1, $2);
$$;

-- 8. Read configuration + live sequence status for caller's active school
CREATE OR REPLACE FUNCTION public.schoolflow_get_admission_number_config(
  p_academic_year text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_school_id uuid := public.schoolflow_my_school_id();
  v_can_view boolean := false;
  v_can_edit boolean := false;
  v_cfg record;
  v_prefix text := 'SF';
  v_include_year boolean := true;
  v_year_format text := 'YYYY';
  v_starting_number integer := 1;
  v_number_length integer := 3;
  v_separator text := '/';
  v_reset_policy text := 'academic_year';
  v_cfg_ay text := '';
  v_effective_ay text;
  v_year_digits text;
  v_seq_key text;
  v_last_num integer := 0;
  v_next_num integer := 1;
  v_next_preview text;
  v_total_allocated integer := 0;
BEGIN
  IF v_uid IS NULL OR v_school_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and active school workspace required.' USING ERRCODE = '42501';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription access is required.' USING ERRCODE = '42501';
  END IF;

  v_can_edit := public.schoolflow_can_manage_admission_config(v_school_id, v_uid);
  v_can_view := v_can_edit OR EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid AND p.school_id = v_school_id AND p.role IN ('admin', 'head_teacher')
  ) OR EXISTS (
    SELECT 1 FROM public.school_memberships m
    WHERE m.user_id = v_uid AND m.school_id = v_school_id AND m.role_key IN ('admin', 'head_teacher') AND m.status = 'active'
  );

  IF NOT v_can_view THEN
    RAISE EXCEPTION 'Only authorized school administrators can access admission number configuration.' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_cfg
  FROM public.school_admission_number_configs
  WHERE school_id = v_school_id;

  IF FOUND THEN
    v_prefix := v_cfg.prefix;
    v_include_year := v_cfg.include_year;
    v_year_format := v_cfg.year_format;
    v_starting_number := v_cfg.starting_number;
    v_number_length := v_cfg.number_length;
    v_separator := v_cfg.separator;
    v_reset_policy := v_cfg.reset_policy;
    v_cfg_ay := COALESCE(v_cfg.current_academic_year, '');
  END IF;

  v_effective_ay := public.schoolflow_resolve_academic_year(p_academic_year, v_cfg_ay);
  v_year_digits := substring(v_effective_ay FROM '^(\d{4})');
  v_seq_key := CASE WHEN v_reset_policy = 'continuous' THEN 'CONTINUOUS' ELSE 'AY:' || v_effective_ay END;

  SELECT COALESCE(last_number, 0) INTO v_last_num
  FROM public.school_admission_number_sequences
  WHERE school_id = v_school_id AND sequence_key = v_seq_key;

  v_last_num := COALESCE(v_last_num, 0);
  v_next_num := GREATEST(v_last_num + 1, v_starting_number);

  -- Preview advances past any already-assigned legacy student_code or allocation
  LOOP
    v_next_preview := public.schoolflow_format_admission_number(
      v_prefix, v_include_year, v_year_digits, v_separator, v_number_length, v_next_num
    );
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.students st
      WHERE st.school_id = v_school_id AND lower(btrim(COALESCE(st.student_code, ''))) = lower(v_next_preview)
    ) AND NOT EXISTS (
      SELECT 1 FROM public.school_admission_number_allocations al
      WHERE al.school_id = v_school_id AND lower(btrim(al.admission_number)) = lower(v_next_preview)
    );
    v_next_num := v_next_num + 1;
  END LOOP;

  SELECT count(*)::integer INTO v_total_allocated
  FROM public.school_admission_number_allocations
  WHERE school_id = v_school_id;

  RETURN jsonb_build_object(
    'can_edit', v_can_edit,
    'config', jsonb_build_object(
      'prefix', v_prefix,
      'include_year', v_include_year,
      'year_format', v_year_format,
      'starting_number', v_starting_number,
      'number_length', v_number_length,
      'separator', v_separator,
      'reset_policy', v_reset_policy,
      'current_academic_year', v_effective_ay
    ),
    'status', jsonb_build_object(
      'sequence_key', v_seq_key,
      'active_academic_year', v_effective_ay,
      'last_number', v_last_num,
      'next_number', v_next_num,
      'next_preview', v_next_preview,
      'total_allocated', v_total_allocated
    )
  );
END;
$$;

-- 9. Save configuration (admin/owner only, validates rules + duplicate conflict check)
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
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_school_id uuid := public.schoolflow_my_school_id();
  v_prefix text := upper(btrim(COALESCE(p_prefix, '')));
  v_include_year boolean := COALESCE(p_include_year, true);
  v_year_format text := upper(btrim(COALESCE(p_year_format, 'YYYY')));
  v_start integer := COALESCE(p_starting_number, 1);
  v_len integer := COALESCE(p_number_length, 3);
  v_sep text := COALESCE(p_separator, '/');
  v_policy text := lower(btrim(COALESCE(p_reset_policy, 'academic_year')));
  v_ay text := btrim(COALESCE(p_academic_year, ''));
  v_effective_ay text;
  v_year_digits text;
  v_seq_key text;
  v_last_num integer := 0;
  v_candidate_num integer;
  v_candidate_code text;
BEGIN
  IF v_uid IS NULL OR v_school_id IS NULL THEN
    RAISE EXCEPTION 'Authentication and active school workspace required.' USING ERRCODE = '42501';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription access is required.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.schoolflow_can_manage_admission_config(v_school_id, v_uid) THEN
    RAISE EXCEPTION 'Only school administrators or owners can update admission number settings.' USING ERRCODE = '42501';
  END IF;

  IF v_prefix !~ '^[A-Z0-9]{1,12}$' THEN
    RAISE EXCEPTION 'Prefix must be 1 to 12 letters or numbers only (A-Z, 0-9).' USING ERRCODE = '22023';
  END IF;
  IF v_start < 1 OR v_start > 99999999 THEN
    RAISE EXCEPTION 'Starting number must be a positive integer.' USING ERRCODE = '22023';
  END IF;
  IF v_len < 3 OR v_len > 10 THEN
    RAISE EXCEPTION 'Number of digits must be between 3 and 10.' USING ERRCODE = '22023';
  END IF;
  IF v_len < char_length(v_start::text) THEN
    RAISE EXCEPTION 'Number of digits must be sufficient to display the starting number.' USING ERRCODE = '22023';
  END IF;
  IF v_sep NOT IN ('/', '-', '') THEN
    RAISE EXCEPTION 'Separator must be slash (/), hyphen (-), or empty.' USING ERRCODE = '22023';
  END IF;
  IF v_year_format <> 'YYYY' THEN
    RAISE EXCEPTION 'Year format must be YYYY.' USING ERRCODE = '22023';
  END IF;
  IF v_policy NOT IN ('academic_year', 'continuous') THEN
    RAISE EXCEPTION 'Reset policy must be academic_year or continuous.' USING ERRCODE = '22023';
  END IF;
  IF v_ay <> '' AND v_ay !~ '^\d{4}(/\d{4})?$' THEN
    RAISE EXCEPTION 'Academic year must use YYYY or YYYY/YYYY format.' USING ERRCODE = '22023';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext('schoolflow_adm:' || v_school_id::text));

  v_effective_ay := public.schoolflow_resolve_academic_year(v_ay, '');
  v_year_digits := substring(v_effective_ay FROM '^(\d{4})');
  v_seq_key := CASE WHEN v_policy = 'continuous' THEN 'CONTINUOUS' ELSE 'AY:' || v_effective_ay END;

  SELECT COALESCE(last_number, 0) INTO v_last_num
  FROM public.school_admission_number_sequences
  WHERE school_id = v_school_id AND sequence_key = v_seq_key;

  v_candidate_num := GREATEST(COALESCE(v_last_num, 0) + 1, v_start);
  v_candidate_code := public.schoolflow_format_admission_number(
    v_prefix, v_include_year, v_year_digits, v_sep, v_len, v_candidate_num
  );

  -- Reject configuration if the next generated number would collide with an existing student or prior allocation
  IF EXISTS (
    SELECT 1 FROM public.students st
    WHERE st.school_id = v_school_id
      AND lower(btrim(COALESCE(st.student_code, ''))) = lower(v_candidate_code)
  ) OR EXISTS (
    SELECT 1 FROM public.school_admission_number_allocations al
    WHERE al.school_id = v_school_id
      AND lower(btrim(al.admission_number)) = lower(v_candidate_code)
  ) THEN
    RAISE EXCEPTION 'This configuration would generate "%", which is already assigned to a student in your school. Increase the starting number or change the format.', v_candidate_code
      USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.school_admission_number_configs (
    school_id, prefix, include_year, year_format, starting_number,
    number_length, separator, reset_policy, current_academic_year,
    updated_by, updated_at
  ) VALUES (
    v_school_id, v_prefix, v_include_year, v_year_format, v_start,
    v_len, v_sep, v_policy, v_effective_ay,
    v_uid, now()
  )
  ON CONFLICT (school_id) DO UPDATE SET
    prefix = EXCLUDED.prefix,
    include_year = EXCLUDED.include_year,
    year_format = EXCLUDED.year_format,
    starting_number = EXCLUDED.starting_number,
    number_length = EXCLUDED.number_length,
    separator = EXCLUDED.separator,
    reset_policy = EXCLUDED.reset_policy,
    current_academic_year = EXCLUDED.current_academic_year,
    updated_by = EXCLUDED.updated_by,
    updated_at = now();

  RETURN public.schoolflow_get_admission_number_config(v_effective_ay);
END;
$$;

-- 10. Atomic, concurrency-safe, idempotent admission number allocator
CREATE OR REPLACE FUNCTION public.schoolflow_allocate_admission_number(
  p_school_id uuid,
  p_academic_year text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_student_id uuid DEFAULT NULL
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_idem text := NULLIF(btrim(COALESCE(p_idempotency_key, '')), '');
  v_existing_code text;
  v_cfg record;
  v_prefix text := 'SF';
  v_include_year boolean := true;
  v_starting_number integer := 1;
  v_number_length integer := 3;
  v_separator text := '/';
  v_reset_policy text := 'academic_year';
  v_cfg_ay text := '';
  v_effective_ay text;
  v_year_digits text;
  v_seq_key text;
  v_last_num integer := 0;
  v_next_num integer;
  v_candidate text;
BEGIN
  IF p_school_id IS NULL THEN
    RAISE EXCEPTION 'School ID is required to allocate an admission number.' USING ERRCODE = '22023';
  END IF;

  IF p_student_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.students st WHERE st.id = p_student_id AND st.school_id = p_school_id
  ) THEN
    RAISE EXCEPTION 'Student does not belong to the requested school.' USING ERRCODE = '22023';
  END IF;

  -- Serialize all allocations for this school within the current transaction
  PERFORM pg_advisory_xact_lock(hashtext('schoolflow_adm:' || p_school_id::text));

  -- Idempotency check: retry with the same key returns the exact same allocated number
  IF v_idem IS NOT NULL THEN
    SELECT admission_number INTO v_existing_code
    FROM public.school_admission_number_allocations
    WHERE school_id = p_school_id AND idempotency_key = v_idem
    LIMIT 1;
    IF v_existing_code IS NOT NULL THEN
      RETURN v_existing_code;
    END IF;
  END IF;

  SELECT * INTO v_cfg
  FROM public.school_admission_number_configs
  WHERE school_id = p_school_id;

  IF FOUND THEN
    v_prefix := v_cfg.prefix;
    v_include_year := v_cfg.include_year;
    v_starting_number := v_cfg.starting_number;
    v_number_length := v_cfg.number_length;
    v_separator := v_cfg.separator;
    v_reset_policy := v_cfg.reset_policy;
    v_cfg_ay := COALESCE(v_cfg.current_academic_year, '');
  END IF;

  v_effective_ay := public.schoolflow_resolve_academic_year(p_academic_year, v_cfg_ay);
  v_year_digits := substring(v_effective_ay FROM '^(\d{4})');
  v_seq_key := CASE WHEN v_reset_policy = 'continuous' THEN 'CONTINUOUS' ELSE 'AY:' || v_effective_ay END;

  INSERT INTO public.school_admission_number_sequences (school_id, sequence_key, last_number, updated_at)
  VALUES (p_school_id, v_seq_key, 0, now())
  ON CONFLICT (school_id, sequence_key) DO NOTHING;

  SELECT last_number INTO v_last_num
  FROM public.school_admission_number_sequences
  WHERE school_id = p_school_id AND sequence_key = v_seq_key
  FOR UPDATE;

  v_next_num := GREATEST(COALESCE(v_last_num, 0) + 1, v_starting_number);

  -- Skip any pre-existing legacy student_code or permanent historical allocation
  LOOP
    v_candidate := public.schoolflow_format_admission_number(
      v_prefix, v_include_year, v_year_digits, v_separator, v_number_length, v_next_num
    );
    EXIT WHEN NOT EXISTS (
      SELECT 1 FROM public.students st
      WHERE st.school_id = p_school_id AND lower(btrim(COALESCE(st.student_code, ''))) = lower(v_candidate)
    ) AND NOT EXISTS (
      SELECT 1 FROM public.school_admission_number_allocations al
      WHERE al.school_id = p_school_id AND lower(btrim(al.admission_number)) = lower(v_candidate)
    );
    v_next_num := v_next_num + 1;
  END LOOP;

  UPDATE public.school_admission_number_sequences
  SET last_number = v_next_num, updated_at = now()
  WHERE school_id = p_school_id AND sequence_key = v_seq_key;

  INSERT INTO public.school_admission_number_allocations (
    school_id, student_id, admission_number, sequence_key, sequence_number, idempotency_key, allocated_by
  ) VALUES (
    p_school_id, p_student_id, v_candidate, v_seq_key, v_next_num, v_idem, auth.uid()
  );

  RETURN v_candidate;
END;
$$;

-- 11. Atomic single-transaction student registration + admission number allocation
-- Used by Admin Student Registration, Quick Add, Admission Application, and Bulk CSV Import.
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
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_school_id uuid := public.schoolflow_my_school_id();
  v_full_name text := btrim(COALESCE(p_full_name, ''));
  v_status text := CASE WHEN lower(btrim(COALESCE(p_admission_status, 'admitted'))) = 'pending' THEN 'pending' ELSE 'admitted' END;
  v_active boolean := (v_status = 'admitted');
  v_explicit text := NULLIF(btrim(COALESCE(p_explicit_student_code, '')), '');
  v_idem text := NULLIF(btrim(COALESCE(p_idempotency_key, '')), '');
  v_existing record;
  v_code text;
  v_student_id uuid;
BEGIN
  IF v_uid IS NULL OR v_school_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription access is required.' USING ERRCODE = '42501';
  END IF;

  IF NOT public.schoolflow_can_manage_admission_config(v_school_id, v_uid) THEN
    RAISE EXCEPTION 'Only school administrators can register students.' USING ERRCODE = '42501';
  END IF;

  IF char_length(v_full_name) < 2 OR char_length(v_full_name) > 160 THEN
    RAISE EXCEPTION 'Enter a valid student full name (2 to 160 characters).' USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.classes c
    WHERE c.id = p_class_id AND c.school_id = v_school_id AND c.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Selected class does not belong to your active school.' USING ERRCODE = '22023';
  END IF;

  -- Idempotent retry check: if this registration request already succeeded, return the created student
  IF v_idem IS NOT NULL THEN
    SELECT al.student_id, al.admission_number, st.admission_status INTO v_existing
    FROM public.school_admission_number_allocations al
    JOIN public.students st ON st.id = al.student_id AND st.school_id = al.school_id
    WHERE al.school_id = v_school_id
      AND al.idempotency_key = v_idem
      AND al.student_id IS NOT NULL
    LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object(
        'student_id', v_existing.student_id,
        'student_code', v_existing.admission_number,
        'admission_status', v_existing.admission_status,
        'idempotent_replay', true
      );
    END IF;
  END IF;

  IF v_explicit IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('schoolflow_adm:' || v_school_id::text));
    IF EXISTS (
      SELECT 1 FROM public.students st
      WHERE st.school_id = v_school_id AND lower(btrim(COALESCE(st.student_code, ''))) = lower(v_explicit)
    ) OR EXISTS (
      SELECT 1 FROM public.school_admission_number_allocations al
      WHERE al.school_id = v_school_id AND lower(btrim(al.admission_number)) = lower(v_explicit)
    ) THEN
      RAISE EXCEPTION 'Admission number "%" is already in use in this school.', v_explicit USING ERRCODE = '23505';
    END IF;
    v_code := v_explicit;
  ELSE
    v_code := public.schoolflow_allocate_admission_number(v_school_id, p_academic_year, v_idem, NULL);
  END IF;

  INSERT INTO public.students (
    school_id, class_id, full_name, student_code, admission_date, admission_status, active
  ) VALUES (
    v_school_id, p_class_id, v_full_name, v_code, COALESCE(p_admission_date, CURRENT_DATE), v_status, v_active
  )
  RETURNING id INTO v_student_id;

  IF v_explicit IS NOT NULL THEN
    INSERT INTO public.school_admission_number_allocations (
      school_id, student_id, admission_number, sequence_key, sequence_number, idempotency_key, allocated_by
    ) VALUES (
      v_school_id, v_student_id, v_code, 'MANUAL', 1, v_idem, v_uid
    )
    ON CONFLICT DO NOTHING;
  ELSE
    UPDATE public.school_admission_number_allocations
    SET student_id = v_student_id
    WHERE school_id = v_school_id
      AND lower(btrim(admission_number)) = lower(v_code)
      AND student_id IS NULL;
  END IF;

  IF NULLIF(btrim(COALESCE(p_guardian_name, '')), '') IS NOT NULL
     AND NULLIF(btrim(COALESCE(p_guardian_phone, '')), '') IS NOT NULL THEN
    INSERT INTO public.student_guardians (
      school_id, student_id, date_of_birth, guardian_name, guardian_phone, guardian_email
    ) VALUES (
      v_school_id,
      v_student_id,
      p_date_of_birth,
      btrim(p_guardian_name),
      btrim(p_guardian_phone),
      NULLIF(lower(btrim(COALESCE(p_guardian_email, ''))), '')
    );
  END IF;

  RETURN jsonb_build_object(
    'student_id', v_student_id,
    'student_code', v_code,
    'admission_status', v_status,
    'idempotent_replay', false
  );
END;
$$;

-- 12. Upgrade public admissions atomic RPC so public applications also use the school's unified generator
CREATE OR REPLACE FUNCTION public.schoolflow_submit_public_admission(
  p_school_id uuid,
  p_class_id uuid,
  p_full_name text,
  p_date_of_birth date,
  p_student_code text,
  p_guardian_name text,
  p_guardian_phone text,
  p_guardian_email text DEFAULT NULL
)
RETURNS TABLE(student_id uuid, student_code text, class_name text, school_name text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $function$
DECLARE
  v_school_name text;
  v_class_name text;
  v_student_id uuid;
  v_allocated_code text;
BEGIN
  IF p_school_id IS NULL OR p_class_id IS NULL THEN
    RAISE EXCEPTION 'A valid school and class are required';
  END IF;

  IF NOT private.schoolflow_subscription_access_allowed(p_school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive. Renew to continue using SchoolFlow.';
  END IF;
  IF length(trim(coalesce(p_full_name, ''))) < 2 THEN
    RAISE EXCEPTION 'Student name is required';
  END IF;
  IF length(trim(coalesce(p_guardian_name, ''))) < 2
     OR length(regexp_replace(coalesce(p_guardian_phone, ''), '\D', '', 'g')) < 7 THEN
    RAISE EXCEPTION 'Valid parent or guardian details are required';
  END IF;

  SELECT s.name, c.name INTO v_school_name, v_class_name
  FROM public.schools s
  JOIN public.classes c ON c.school_id = s.id
  WHERE s.id = p_school_id AND c.id = p_class_id AND c.archived_at IS NULL
  LIMIT 1;
  IF v_school_name IS NULL OR v_class_name IS NULL THEN
    RAISE EXCEPTION 'Selected class does not belong to this school';
  END IF;

  v_allocated_code := public.schoolflow_allocate_admission_number(p_school_id, NULL, NULL, NULL);

  INSERT INTO public.students
    (school_id, class_id, full_name, student_code, admission_date, active, admission_status)
  VALUES
    (p_school_id, p_class_id, trim(p_full_name), v_allocated_code, CURRENT_DATE, false, 'pending')
  RETURNING id INTO v_student_id;

  UPDATE public.school_admission_number_allocations
  SET student_id = v_student_id
  WHERE school_id = p_school_id
    AND lower(btrim(admission_number)) = lower(v_allocated_code)
    AND student_id IS NULL;

  INSERT INTO public.student_guardians
    (school_id, student_id, date_of_birth, guardian_name, guardian_phone, guardian_email)
  VALUES
    (p_school_id, v_student_id, p_date_of_birth, trim(p_guardian_name),
     trim(p_guardian_phone), nullif(lower(trim(coalesce(p_guardian_email, ''))), ''));

  RETURN QUERY SELECT v_student_id, v_allocated_code, v_class_name, v_school_name;
END;
$function$;

-- 13. Function permissions
REVOKE ALL ON FUNCTION public.schoolflow_can_manage_admission_config(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_can_manage_admission_config(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.schoolflow_get_admission_number_config(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_get_admission_number_config(text) TO authenticated;

REVOKE ALL ON FUNCTION public.schoolflow_save_admission_number_config(text, boolean, text, integer, integer, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_save_admission_number_config(text, boolean, text, integer, integer, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.schoolflow_allocate_admission_number(uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_allocate_admission_number(uuid, text, text, uuid) TO service_role;

REVOKE ALL ON FUNCTION public.schoolflow_register_student_with_admission_number(uuid, text, text, date, date, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_register_student_with_admission_number(uuid, text, text, date, date, text, text, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.schoolflow_submit_public_admission(uuid, uuid, text, date, text, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_submit_public_admission(uuid, uuid, text, date, text, text, text, text) TO service_role;

NOTIFY pgrst, 'reload schema';
