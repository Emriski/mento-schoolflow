-- Student account foundation: school login codes, unified student identities,
-- one-time activation codes, rate limiting, and own-record RLS.
BEGIN;

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS student_login_code text;

UPDATE public.schools
SET student_login_code = 'SF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
WHERE student_login_code IS NULL OR btrim(student_login_code) = '';

ALTER TABLE public.schools
  ALTER COLUMN student_login_code
  SET DEFAULT ('SF-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))),
  ALTER COLUMN student_login_code SET NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS schools_student_login_code_uidx
  ON public.schools (student_login_code);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.students'::regclass
      AND conname = 'students_school_id_id_key'
  ) THEN
    ALTER TABLE public.students
      ADD CONSTRAINT students_school_id_id_key UNIQUE (school_id, id);
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS students_school_student_code_normalized_uidx
  ON public.students (
    school_id,
    regexp_replace(upper(btrim(student_code)), '[[:space:]]+', '', 'g')
  )
  WHERE student_code IS NOT NULL AND btrim(student_code) <> '';

CREATE TABLE IF NOT EXISTS public.student_user_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  student_id uuid NOT NULL,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active'
    CHECK (status IN ('active','suspended','revoked')),
  activation_method text NOT NULL
    CHECK (activation_method IN ('school_managed','guardian_assisted')),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  activated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_user_links_school_student_fkey
    FOREIGN KEY (school_id, student_id)
    REFERENCES public.students(school_id, id) ON DELETE CASCADE,
  CONSTRAINT student_user_links_school_student_unique UNIQUE (school_id, student_id),
  CONSTRAINT student_user_links_school_user_unique UNIQUE (school_id, user_id)
);

CREATE INDEX IF NOT EXISTS student_user_links_user_status_idx
  ON public.student_user_links (user_id, status);

CREATE INDEX IF NOT EXISTS student_user_links_school_status_idx
  ON public.student_user_links (school_id, status);

ALTER TABLE public.student_user_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students read their own school links" ON public.student_user_links;
CREATE POLICY "Students read their own school links"
  ON public.student_user_links
  FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "School leadership read student account links" ON public.student_user_links;
CREATE POLICY "School leadership read student account links"
  ON public.student_user_links
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(school_id, ARRAY['admin','head_teacher']::text[])
  );

REVOKE ALL ON TABLE public.student_user_links FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.student_user_links TO authenticated;
GRANT ALL ON TABLE public.student_user_links TO service_role;

CREATE TABLE IF NOT EXISTS private.student_auth_accounts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  login_alias text NOT NULL UNIQUE,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS private.student_activation_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL,
  student_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  method text NOT NULL CHECK (method IN ('school_managed','guardian_assisted')),
  guardian_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'issued'
    CHECK (status IN ('issued','processing','consumed','revoked')),
  processing_token uuid,
  processing_at timestamptz,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_activation_codes_school_student_fkey
    FOREIGN KEY (school_id, student_id)
    REFERENCES public.students(school_id, id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS student_activation_codes_one_open_per_student_uidx
  ON private.student_activation_codes (school_id, student_id)
  WHERE status IN ('issued','processing');

CREATE INDEX IF NOT EXISTS student_activation_codes_expiry_idx
  ON private.student_activation_codes (expires_at, status);

CREATE TABLE IF NOT EXISTS private.student_auth_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  flow_type text NOT NULL CHECK (flow_type IN ('login','activation')),
  identifier_hash text NOT NULL,
  ip_hash text NOT NULL,
  success boolean NOT NULL DEFAULT false,
  attempted_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS student_auth_attempts_identifier_idx
  ON private.student_auth_attempts (flow_type, identifier_hash, attempted_at DESC);

CREATE INDEX IF NOT EXISTS student_auth_attempts_ip_idx
  ON private.student_auth_attempts (flow_type, ip_hash, attempted_at DESC);

ALTER TABLE private.student_auth_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.student_activation_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.student_auth_attempts ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE private.student_auth_accounts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE private.student_activation_codes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE private.student_auth_attempts FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO service_role;
GRANT ALL ON TABLE private.student_auth_accounts TO service_role;
GRANT ALL ON TABLE private.student_activation_codes TO service_role;
GRANT ALL ON TABLE private.student_auth_attempts TO service_role;

-- Student-to-record authorization helper. It grants access only to the linked
-- student's own active record and requires an active student membership.
CREATE OR REPLACE FUNCTION private.schoolflow_student_linked_to_student_impl(
  p_student_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND private.schoolflow_subscription_access_allowed(p_school_id)
    AND EXISTS (
      SELECT 1
      FROM public.student_user_links l
      JOIN public.students s
        ON s.id = l.student_id AND s.school_id = l.school_id
      JOIN public.school_memberships sm
        ON sm.school_id = l.school_id
       AND sm.user_id = l.user_id
       AND sm.role_key = 'student'
       AND sm.status = 'active'
      WHERE l.user_id = (SELECT auth.uid())
        AND l.student_id = p_student_id
        AND l.school_id = p_school_id
        AND l.status = 'active'
        AND s.active = true
        AND s.admission_status = 'admitted'
    );
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_student_linked_to_student(
  p_student_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.schoolflow_student_linked_to_student_impl($1, $2);
$function$;

GRANT USAGE ON SCHEMA private TO authenticated;
REVOKE ALL ON FUNCTION private.schoolflow_student_linked_to_student_impl(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_student_linked_to_student_impl(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_student_linked_to_student(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_student_linked_to_student(uuid,uuid) TO authenticated;

-- User-scoped authorization checks used by the activation Edge Function.
CREATE OR REPLACE FUNCTION public.schoolflow_can_manage_student_activation(p_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND private.schoolflow_current_user_subscription_access_allowed(p_school_id)
    AND private.schoolflow_has_school_role(
      p_school_id, ARRAY['admin','head_teacher']::text[]
    );
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_can_guardian_activate_student(
  p_student_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND private.schoolflow_current_user_subscription_access_allowed(p_school_id)
    AND EXISTS (
      SELECT 1
      FROM public.student_guardians g
      JOIN public.students s
        ON s.id = g.student_id AND s.school_id = g.school_id
      WHERE g.student_id = p_student_id
        AND g.school_id = p_school_id
        AND g.guardian_user_id = (SELECT auth.uid())
        AND s.active = true
        AND s.admission_status = 'admitted'
    );
$function$;

REVOKE ALL ON FUNCTION public.schoolflow_can_manage_student_activation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_can_manage_student_activation(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_can_guardian_activate_student(uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_can_guardian_activate_student(uuid,uuid) TO authenticated;

-- Service-role-only rate-limit functions. Hashes are HMACs generated in the Edge Function.
CREATE OR REPLACE FUNCTION public.student_auth_rate_limit_check(
  p_flow text,
  p_identifier_hash text,
  p_ip_hash text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'blocked',
    (
      SELECT count(*) >= 5
      FROM private.student_auth_attempts a
      WHERE a.flow_type = p_flow
        AND a.identifier_hash = p_identifier_hash
        AND a.success = false
        AND a.attempted_at > now() - interval '15 minutes'
    )
    OR
    (
      SELECT count(*) >= 20
      FROM private.student_auth_attempts a
      WHERE a.flow_type = p_flow
        AND a.ip_hash = p_ip_hash
        AND a.success = false
        AND a.attempted_at > now() - interval '15 minutes'
    )
  );
$function$;

CREATE OR REPLACE FUNCTION public.student_auth_rate_limit_record(
  p_flow text,
  p_identifier_hash text,
  p_ip_hash text,
  p_success boolean
)
RETURNS void
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  INSERT INTO private.student_auth_attempts(flow_type, identifier_hash, ip_hash, success)
  VALUES (p_flow, p_identifier_hash, p_ip_hash, p_success);
$function$;

CREATE OR REPLACE FUNCTION public.student_login_lookup(
  p_school_code text,
  p_admission_number text
)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT jsonb_build_object(
    'school_id', sch.id,
    'school_name', sch.name,
    'student_id', st.id,
    'student_name', st.full_name,
    'student_code', st.student_code,
    'class_id', st.class_id,
    'user_id', l.user_id,
    'login_alias', a.login_alias
  )
  FROM public.schools sch
  JOIN public.students st ON st.school_id = sch.id
  JOIN public.student_user_links l
    ON l.school_id = st.school_id
   AND l.student_id = st.id
   AND l.status = 'active'
  JOIN public.school_memberships sm
    ON sm.school_id = l.school_id
   AND sm.user_id = l.user_id
   AND sm.role_key = 'student'
   AND sm.status = 'active'
  JOIN private.student_auth_accounts a ON a.user_id = l.user_id
  WHERE upper(btrim(sch.student_login_code)) = upper(btrim(p_school_code))
    AND regexp_replace(upper(btrim(st.student_code)), '[[:space:]]+', '', 'g')
      = regexp_replace(upper(btrim(p_admission_number)), '[[:space:]]+', '', 'g')
    AND st.active = true
    AND st.admission_status = 'admitted'
  LIMIT 1;
$function$;

-- Issue one active activation code per student. Only the Edge Function service role can call this.
CREATE OR REPLACE FUNCTION public.student_activation_issue_code(
  p_school_id uuid,
  p_student_id uuid,
  p_method text,
  p_guardian_user_id uuid,
  p_created_by uuid,
  p_token_hash text,
  p_expires_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_code_id uuid;
BEGIN
  IF p_method NOT IN ('school_managed','guardian_assisted') THEN
    RAISE EXCEPTION 'Invalid activation method';
  END IF;

  IF p_expires_at <= now() OR p_expires_at > now() + interval '24 hours' THEN
    RAISE EXCEPTION 'Activation expiry must be within 24 hours';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = p_student_id
      AND s.school_id = p_school_id
      AND s.active = true
      AND s.admission_status = 'admitted'
      AND nullif(btrim(s.student_code), '') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Student is not eligible for account activation';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.student_user_links l
    WHERE l.school_id = p_school_id AND l.student_id = p_student_id
  ) THEN
    RAISE EXCEPTION 'Student account is already activated';
  END IF;

  IF p_method = 'guardian_assisted' THEN
    IF p_guardian_user_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.student_guardians g
      WHERE g.school_id = p_school_id
        AND g.student_id = p_student_id
        AND g.guardian_user_id = p_guardian_user_id
    ) THEN
      RAISE EXCEPTION 'Verified guardian relationship required';
    END IF;
  ELSIF p_guardian_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'School-managed activation cannot be tied to a guardian account';
  END IF;

  UPDATE private.student_activation_codes
  SET status = 'revoked', revoked_at = now()
  WHERE school_id = p_school_id
    AND student_id = p_student_id
    AND status = 'issued';

  INSERT INTO private.student_activation_codes (
    school_id, student_id, token_hash, method,
    guardian_user_id, created_by, expires_at
  )
  VALUES (
    p_school_id, p_student_id, p_token_hash, p_method,
    p_guardian_user_id, p_created_by, p_expires_at
  )
  RETURNING id INTO v_code_id;

  RETURN jsonb_build_object('code_id', v_code_id, 'expires_at', p_expires_at);
END;
$function$;

-- Atomically claim a valid activation code so it cannot be used concurrently.
CREATE OR REPLACE FUNCTION public.student_activation_claim_code(
  p_school_code text,
  p_admission_number text,
  p_token_hash text,
  p_claim_token uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_code_id uuid;
  v_result jsonb;
BEGIN
  SELECT ac.id INTO v_code_id
  FROM private.student_activation_codes ac
  JOIN public.schools sch ON sch.id = ac.school_id
  JOIN public.students st ON st.id = ac.student_id AND st.school_id = ac.school_id
  WHERE upper(btrim(sch.student_login_code)) = upper(btrim(p_school_code))
    AND regexp_replace(upper(btrim(st.student_code)), '[[:space:]]+', '', 'g')
      = regexp_replace(upper(btrim(p_admission_number)), '[[:space:]]+', '', 'g')
    AND ac.token_hash = p_token_hash
    AND ac.status = 'issued'
    AND ac.expires_at > now()
    AND st.active = true
    AND st.admission_status = 'admitted'
    AND (
      ac.method <> 'guardian_assisted'
      OR EXISTS (
        SELECT 1 FROM public.student_guardians g
        WHERE g.school_id = ac.school_id
          AND g.student_id = ac.student_id
          AND g.guardian_user_id = ac.guardian_user_id
      )
    )
  FOR UPDATE OF ac
  LIMIT 1;

  IF v_code_id IS NULL THEN
    RETURN NULL;
  END IF;

  UPDATE private.student_activation_codes
  SET status = 'processing',
      processing_token = p_claim_token,
      processing_at = now()
  WHERE id = v_code_id AND status = 'issued';

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT jsonb_build_object(
    'code_id', ac.id,
    'school_id', ac.school_id,
    'school_name', sch.name,
    'student_id', st.id,
    'student_name', st.full_name,
    'student_code', st.student_code,
    'class_id', st.class_id,
    'method', ac.method,
    'guardian_user_id', ac.guardian_user_id,
    'created_by', ac.created_by,
    'existing_user_id', l.user_id,
    'existing_login_alias', aa.login_alias
  )
  INTO v_result
  FROM private.student_activation_codes ac
  JOIN public.schools sch ON sch.id = ac.school_id
  JOIN public.students st ON st.id = ac.student_id AND st.school_id = ac.school_id
  LEFT JOIN public.student_user_links l
    ON l.school_id = ac.school_id AND l.student_id = ac.student_id
  LEFT JOIN private.student_auth_accounts aa ON aa.user_id = l.user_id
  WHERE ac.id = v_code_id;

  RETURN v_result;
END;
$function$;

-- Complete activation, create the school membership, and consume the code in one transaction.
CREATE OR REPLACE FUNCTION public.student_activation_complete(
  p_code_id uuid,
  p_claim_token uuid,
  p_user_id uuid,
  p_login_alias text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_code record;
  v_existing_user_id uuid;
  v_existing_link_status text;
  v_existing_role text;
  v_existing_membership_status text;
  v_existing_alias text;
BEGIN
  SELECT
    ac.*,
    st.full_name AS student_name,
    st.student_code,
    st.class_id,
    sch.name AS school_name
  INTO v_code
  FROM private.student_activation_codes ac
  JOIN public.students st ON st.id = ac.student_id AND st.school_id = ac.school_id
  JOIN public.schools sch ON sch.id = ac.school_id
  WHERE ac.id = p_code_id
    AND ac.status = 'processing'
    AND ac.processing_token = p_claim_token
    AND ac.expires_at > now()
    AND st.active = true
    AND st.admission_status = 'admitted'
    AND (
      ac.method <> 'guardian_assisted'
      OR EXISTS (
        SELECT 1 FROM public.student_guardians g
        WHERE g.school_id = ac.school_id
          AND g.student_id = ac.student_id
          AND g.guardian_user_id = ac.guardian_user_id
      )
    )
  FOR UPDATE OF ac;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Activation claim is invalid or expired';
  END IF;

  SELECT l.user_id, l.status
  INTO v_existing_user_id, v_existing_link_status
  FROM public.student_user_links l
  WHERE l.school_id = v_code.school_id
    AND l.student_id = v_code.student_id
  FOR UPDATE;

  IF v_existing_user_id IS NOT NULL AND v_existing_user_id <> p_user_id THEN
    RAISE EXCEPTION 'Student is already linked to another account';
  END IF;

  IF v_existing_link_status IS NOT NULL AND v_existing_link_status <> 'active' THEN
    RAISE EXCEPTION 'Student account link is not active';
  END IF;

  IF p_login_alias IS NULL OR p_login_alias !~ '^sf-[0-9a-f-]+@students[.]schoolflow[.]invalid$' THEN
    RAISE EXCEPTION 'Invalid internal student login identifier';
  END IF;

  SELECT a.login_alias INTO v_existing_alias
  FROM private.student_auth_accounts a
  WHERE a.user_id = p_user_id
  FOR UPDATE;

  IF v_existing_alias IS NULL THEN
    INSERT INTO private.student_auth_accounts(user_id, login_alias, created_by)
    VALUES (p_user_id, p_login_alias, v_code.created_by);
  ELSIF v_existing_alias <> p_login_alias THEN
    RAISE EXCEPTION 'Student account identifier mismatch';
  END IF;

  SELECT sm.role_key, sm.status
  INTO v_existing_role, v_existing_membership_status
  FROM public.school_memberships sm
  WHERE sm.school_id = v_code.school_id
    AND sm.user_id = p_user_id
  FOR UPDATE;

  IF v_existing_role IS NOT NULL
     AND (v_existing_role <> 'student' OR v_existing_membership_status <> 'active') THEN
    RAISE EXCEPTION 'This account already has a different or inactive role in this school';
  END IF;

  IF v_existing_user_id IS NULL THEN
    INSERT INTO public.student_user_links(
      school_id, student_id, user_id, status, activation_method, created_by, activated_at
    )
    VALUES (
      v_code.school_id, v_code.student_id, p_user_id,
      'active', v_code.method, v_code.created_by, now()
    );
  END IF;

  IF v_existing_role IS NULL THEN
    INSERT INTO public.school_memberships(school_id, user_id, role_key, status)
    VALUES (v_code.school_id, p_user_id, 'student', 'active');
  END IF;

  UPDATE private.student_activation_codes
  SET status = 'consumed',
      consumed_at = now(),
      processing_token = NULL,
      processing_at = NULL
  WHERE id = p_code_id
    AND status = 'processing'
    AND processing_token = p_claim_token;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Activation code could not be consumed';
  END IF;

  RETURN jsonb_build_object(
    'school_id', v_code.school_id,
    'school_name', v_code.school_name,
    'student_id', v_code.student_id,
    'student_name', v_code.student_name,
    'student_code', v_code.student_code,
    'class_id', v_code.class_id,
    'user_id', p_user_id,
    'activation_method', v_code.method
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.student_activation_release_code(
  p_code_id uuid,
  p_claim_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
BEGIN
  UPDATE private.student_activation_codes
  SET status = CASE WHEN expires_at > now() THEN 'issued' ELSE 'revoked' END,
      revoked_at = CASE WHEN expires_at > now() THEN revoked_at ELSE now() END,
      processing_token = NULL,
      processing_at = NULL
  WHERE id = p_code_id
    AND status = 'processing'
    AND processing_token = p_claim_token;

  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.student_auth_get_account(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT jsonb_build_object('user_id', a.user_id, 'login_alias', a.login_alias)
  FROM private.student_auth_accounts a
  WHERE a.user_id = p_user_id;
$function$;

-- Service-role-only functions must never be callable by anon/authenticated clients.
REVOKE ALL ON FUNCTION public.student_auth_rate_limit_check(text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_auth_rate_limit_check(text,text,text) TO service_role;
REVOKE ALL ON FUNCTION public.student_auth_rate_limit_record(text,text,text,boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_auth_rate_limit_record(text,text,text,boolean) TO service_role;
REVOKE ALL ON FUNCTION public.student_login_lookup(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_login_lookup(text,text) TO service_role;
REVOKE ALL ON FUNCTION public.student_activation_issue_code(uuid,uuid,text,uuid,uuid,text,timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_activation_issue_code(uuid,uuid,text,uuid,uuid,text,timestamptz) TO service_role;
REVOKE ALL ON FUNCTION public.student_activation_claim_code(text,text,text,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_activation_claim_code(text,text,text,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.student_activation_complete(uuid,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_activation_complete(uuid,uuid,uuid,text) TO service_role;
REVOKE ALL ON FUNCTION public.student_activation_release_code(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_activation_release_code(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION public.student_auth_get_account(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.student_auth_get_account(uuid) TO service_role;

-- Students can read only their own record and learning data for their own class.
DROP POLICY IF EXISTS "Students read their own student record" ON public.students;
CREATE POLICY "Students read their own student record"
  ON public.students FOR SELECT TO authenticated
  USING (public.schoolflow_student_linked_to_student(id, school_id));

DROP POLICY IF EXISTS "Students read their own results" ON public.student_results;
CREATE POLICY "Students read their own results"
  ON public.student_results FOR SELECT TO authenticated
  USING (public.schoolflow_student_linked_to_student(student_id, school_id));

DROP POLICY IF EXISTS "Students read own homework submissions" ON public.homework_submissions;
CREATE POLICY "Students read own homework submissions"
  ON public.homework_submissions FOR SELECT TO authenticated
  USING (public.schoolflow_student_linked_to_student(student_id, school_id));

DROP POLICY IF EXISTS "Students read homework for their class" ON public.class_homework;
CREATE POLICY "Students read homework for their class"
  ON public.class_homework FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.students st
      WHERE st.school_id = class_homework.school_id
        AND st.class_id = class_homework.class_id
        AND public.schoolflow_student_linked_to_student(st.id, st.school_id)
    )
  );

DROP POLICY IF EXISTS "Students read subject assignments for their class" ON public.class_subject_assignments;
CREATE POLICY "Students read subject assignments for their class"
  ON public.class_subject_assignments FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.students st
      WHERE st.school_id = class_subject_assignments.school_id
        AND st.class_id = class_subject_assignments.class_id
        AND public.schoolflow_student_linked_to_student(st.id, st.school_id)
    )
  );

DROP POLICY IF EXISTS "Students read subjects assigned to their class" ON public.school_subjects;
CREATE POLICY "Students read subjects assigned to their class"
  ON public.school_subjects FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.class_subject_assignments csa
      JOIN public.students st
        ON st.school_id = csa.school_id
       AND st.class_id = csa.class_id
      WHERE csa.school_id = school_subjects.school_id
        AND csa.subject_id = school_subjects.id
        AND public.schoolflow_student_linked_to_student(st.id, st.school_id)
    )
  );

DROP POLICY IF EXISTS "Students read timetable for their class" ON public.class_timetables;
CREATE POLICY "Students read timetable for their class"
  ON public.class_timetables FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.students st
      WHERE st.school_id = class_timetables.school_id
        AND st.class_id = class_timetables.class_id
        AND public.schoolflow_student_linked_to_student(st.id, st.school_id)
    )
  );

DROP POLICY IF EXISTS "Students read attendance sessions for their class" ON public.attendance_sessions;
CREATE POLICY "Students read attendance sessions for their class"
  ON public.attendance_sessions FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.students st
      WHERE st.school_id = attendance_sessions.school_id
        AND st.class_id = attendance_sessions.class_id
        AND public.schoolflow_student_linked_to_student(st.id, st.school_id)
    )
  );

DROP POLICY IF EXISTS "Students read their own attendance records" ON public.attendance_records;
CREATE POLICY "Students read their own attendance records"
  ON public.attendance_records FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attendance_sessions sess
      WHERE sess.id = attendance_records.session_id
        AND public.schoolflow_student_linked_to_student(
          attendance_records.student_id, sess.school_id
        )
    )
  );

ALTER TABLE public.school_announcements
  DROP CONSTRAINT IF EXISTS school_announcements_audience_check;

ALTER TABLE public.school_announcements
  ADD CONSTRAINT school_announcements_audience_check
  CHECK (audience IN ('all','staff','parents','students'));

DROP POLICY IF EXISTS "Students read school announcements" ON public.school_announcements;
CREATE POLICY "Students read school announcements"
  ON public.school_announcements FOR SELECT TO authenticated
  USING (
    private.schoolflow_subscription_access_allowed(school_id)
    AND active = true
    AND (expires_at IS NULL OR expires_at > now())
    AND audience IN ('all','students')
    AND EXISTS (
      SELECT 1
      FROM public.student_user_links l
      WHERE l.school_id = school_announcements.school_id
        AND l.user_id = (SELECT auth.uid())
        AND l.status = 'active'
    )
  );

COMMIT;
