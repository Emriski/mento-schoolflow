-- Enforce SchoolFlow subscription access inside Postgres.
-- This migration is intentionally separate from the billing foundation migration.
-- It does not run automatically until the migration is applied to a Supabase project.

-- A school is operationally accessible only during its trial or paid period,
-- including the configured post-expiry grace window.
CREATE OR REPLACE FUNCTION private.schoolflow_subscription_access_allowed(p_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    (SELECT auth.uid()) IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.school_subscriptions s
      WHERE s.school_id = p_school_id
        AND (
          (
            s.plan_code = 'trial'
            AND s.trial_ends_at > now()
          )
          OR (
            s.plan_code IN ('monthly', 'annual')
            AND s.current_period_end IS NOT NULL
            AND s.current_period_end
                + make_interval(days => s.grace_days) >= now()
          )
        )
    );
$$;

-- Keep the raw subscription-period check internal. Authenticated users receive
-- only a caller-bound wrapper, so they cannot probe arbitrary school IDs.
REVOKE ALL ON FUNCTION private.schoolflow_subscription_access_allowed(uuid)
  FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION private.schoolflow_current_user_subscription_access_allowed(p_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $fn$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND private.schoolflow_subscription_access_allowed(p_school_id)
    AND (
      EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND p.school_id = p_school_id
      )
      OR EXISTS (
        SELECT 1
        FROM public.student_guardians g
        WHERE g.guardian_user_id = (SELECT auth.uid())
          AND g.school_id = p_school_id
      )
      OR (
        NOT EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = (SELECT auth.uid())
        )
        AND EXISTS (
          SELECT 1 FROM public.schools sc
          WHERE sc.id = p_school_id
            AND sc.created_by = (SELECT auth.uid())
        )
      )
    );
$fn$;

REVOKE ALL ON FUNCTION private.schoolflow_current_user_subscription_access_allowed(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_current_user_subscription_access_allowed(uuid)
  TO authenticated;

-- Resolve school ownership for rows that do not carry school_id directly.
CREATE OR REPLACE FUNCTION private.schoolflow_subscription_access_for_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.students s
    WHERE s.id = p_student_id
      AND private.schoolflow_current_user_subscription_access_allowed(s.school_id)
  );
$$;

CREATE OR REPLACE FUNCTION private.schoolflow_subscription_access_for_conversation(p_conversation_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.school_conversations c
    WHERE c.id = p_conversation_id
      AND private.schoolflow_current_user_subscription_access_allowed(c.school_id)
  );
$$;

REVOKE ALL ON FUNCTION private.schoolflow_subscription_access_for_student(uuid)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.schoolflow_subscription_access_for_conversation(uuid)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_subscription_access_for_student(uuid)
  TO authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_subscription_access_for_conversation(uuid)
  TO authenticated;

-- Restrictive policies are ANDed with the existing school/role/guardian policies.
-- This preserves current tenant and role boundaries while adding subscription status.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'attendance_sessions',
    'classes',
    'school_conversations',
    'school_expenses',
    'school_fee_payments',
    'school_fee_records',
    'school_finance_audit_log',
    'school_finance_permissions',
    'school_income_records',
    'school_invites',
    'school_ownership_history',
    'school_salary_payments',
    'school_salary_records',
    'student_results',
    'students'
  ]
  LOOP
    EXECUTE format(
      'DROP POLICY IF EXISTS %I ON public.%I',
      'subscription_access_' || table_name,
      table_name
    );
    EXECUTE format(
      'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (private.schoolflow_current_user_subscription_access_allowed(school_id)) WITH CHECK (private.schoolflow_current_user_subscription_access_allowed(school_id))',
      'subscription_access_' || table_name,
      table_name
    );
  END LOOP;
END;
$$;

-- A locked staff member must still be able to load their own profile so the
-- application can identify the account and show the renewal/paused-access view.
DROP POLICY IF EXISTS subscription_access_profiles ON public.profiles;
CREATE POLICY subscription_access_profiles
  ON public.profiles
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (
    id = (SELECT auth.uid())
    OR private.schoolflow_current_user_subscription_access_allowed(school_id)
  )
  WITH CHECK (private.schoolflow_current_user_subscription_access_allowed(school_id));

-- Parents may still read only their own guardian link after expiry. This keeps
-- parent authentication/context resolution working; student records and activity
-- remain blocked by the other restrictive policies.
DROP POLICY IF EXISTS subscription_access_student_guardians ON public.student_guardians;
CREATE POLICY subscription_access_student_guardians
  ON public.student_guardians
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    OR guardian_user_id = (SELECT auth.uid())
  )
  WITH CHECK (private.schoolflow_current_user_subscription_access_allowed(school_id));

DROP POLICY IF EXISTS subscription_access_attendance_records ON public.attendance_records;
CREATE POLICY subscription_access_attendance_records
  ON public.attendance_records
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (private.schoolflow_subscription_access_for_student(student_id))
  WITH CHECK (private.schoolflow_subscription_access_for_student(student_id));

DROP POLICY IF EXISTS subscription_access_school_messages ON public.school_messages;
CREATE POLICY subscription_access_school_messages
  ON public.school_messages
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (private.schoolflow_subscription_access_for_conversation(conversation_id))
  WITH CHECK (private.schoolflow_subscription_access_for_conversation(conversation_id));

DROP POLICY IF EXISTS subscription_access_conversation_participants ON public.school_conversation_participants;
CREATE POLICY subscription_access_conversation_participants
  ON public.school_conversation_participants
  AS RESTRICTIVE
  FOR ALL
  TO authenticated
  USING (private.schoolflow_subscription_access_for_conversation(conversation_id))
  WITH CHECK (private.schoolflow_subscription_access_for_conversation(conversation_id));

-- RLS can be bypassed by SECURITY DEFINER routines. A trigger guard applies to
-- direct writes and writes made by those routines alike.
CREATE OR REPLACE FUNCTION private.schoolflow_enforce_active_subscription()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  row_data jsonb;
  old_row_data jsonb;
  school_id_value uuid;
  old_school_id_value uuid;
BEGIN
  -- Do not bypass subscription enforcement based on trigger depth. Cascaded
  -- operations are checked normally; permitted parent operations already run
  -- under the same active-subscription rule.

  IF TG_TABLE_NAME = 'schools' AND TG_OP = 'INSERT' THEN
    IF (SELECT auth.uid()) IS NOT NULL
       AND NEW.created_by = (SELECT auth.uid()) THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'A signed-in school creator is required'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    row_data := to_jsonb(OLD);
  ELSE
    row_data := to_jsonb(NEW);
  END IF;

  IF TG_TABLE_NAME = 'schools' THEN
    school_id_value := (row_data ->> 'id')::uuid;
  ELSIF TG_TABLE_NAME = 'attendance_records' THEN
    SELECT s.school_id INTO school_id_value
    FROM public.students s
    WHERE s.id = (row_data ->> 'student_id')::uuid;
  ELSIF TG_TABLE_NAME IN ('school_messages', 'school_conversation_participants') THEN
    SELECT c.school_id INTO school_id_value
    FROM public.school_conversations c
    WHERE c.id = (row_data ->> 'conversation_id')::uuid;
  ELSE
    school_id_value := NULLIF(row_data ->> 'school_id', '')::uuid;
  END IF;

  -- Permit only genuine nested DELETE cascades whose owning school/parent row
  -- has already been removed. The parent row's own trigger has checked access.
  -- Never bypass nested INSERTs or UPDATEs, or deletes while the school remains.
  IF TG_OP = 'DELETE' AND pg_trigger_depth() > 1 THEN
    IF school_id_value IS NOT NULL
       AND NOT EXISTS (
         SELECT 1 FROM public.schools sc WHERE sc.id = school_id_value
       ) THEN
      RETURN OLD;
    END IF;

    IF school_id_value IS NULL
       AND TG_TABLE_NAME IN (
         'attendance_records',
         'school_messages',
         'school_conversation_participants'
       ) THEN
      RETURN OLD;
    END IF;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    old_row_data := to_jsonb(OLD);
    IF TG_TABLE_NAME = 'schools' THEN
      old_school_id_value := (old_row_data ->> 'id')::uuid;
    ELSIF TG_TABLE_NAME = 'attendance_records' THEN
      SELECT s.school_id INTO old_school_id_value
      FROM public.students s
      WHERE s.id = (old_row_data ->> 'student_id')::uuid;
    ELSIF TG_TABLE_NAME IN ('school_messages', 'school_conversation_participants') THEN
      SELECT c.school_id INTO old_school_id_value
      FROM public.school_conversations c
      WHERE c.id = (old_row_data ->> 'conversation_id')::uuid;
    ELSE
      old_school_id_value := NULLIF(old_row_data ->> 'school_id', '')::uuid;
    END IF;

    IF old_school_id_value IS DISTINCT FROM school_id_value
       AND NOT private.schoolflow_subscription_access_allowed(old_school_id_value) THEN
      RAISE EXCEPTION 'School subscription is inactive. Renew to continue using SchoolFlow.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF NOT private.schoolflow_subscription_access_allowed(school_id_value) THEN
    RAISE EXCEPTION 'School subscription is inactive. Renew to continue using SchoolFlow.'
      USING ERRCODE = '42501';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_enforce_active_subscription()
  FROM PUBLIC, anon, authenticated;

-- Apply the write guard to every operational school-data table. Billing tables
-- are deliberately excluded so administrators can still renew while locked.
DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    'schools',
    'profiles',
    'students',
    'student_guardians',
    'classes',
    'attendance_sessions',
    'attendance_records',
    'student_results',
    'school_invites',
    'school_conversations',
    'school_conversation_participants',
    'school_messages',
    'school_fee_records',
    'school_fee_payments',
    'school_expenses',
    'school_income_records',
    'school_salary_records',
    'school_salary_payments',
    'school_finance_permissions',
    'school_finance_audit_log',
    'school_ownership_history'
  ]
  LOOP
    EXECUTE format(
      'DROP TRIGGER IF EXISTS enforce_active_subscription ON public.%I',
      table_name
    );
    EXECUTE format(
      'CREATE TRIGGER enforce_active_subscription BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.schoolflow_enforce_active_subscription()',
      table_name
    );
  END LOOP;
END;
$$;

-- SECURITY DEFINER read helpers must also respect the subscription, because
-- they bypass the underlying table's RLS when called directly as RPCs.
CREATE OR REPLACE FUNCTION public.schoolflow_parent_has_session(
  p_session_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
  SELECT private.schoolflow_subscription_access_allowed(p_school_id)
    AND NOT EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1
      FROM public.attendance_records ar
      JOIN public.student_guardians g ON g.student_id = ar.student_id
      WHERE ar.session_id = p_session_id
        AND g.school_id = p_school_id
        AND g.guardian_user_id = (SELECT auth.uid())
    );
$$;

CREATE OR REPLACE FUNCTION public.schoolflow_parent_linked_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
  SELECT NOT EXISTS (
      SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1
      FROM public.student_guardians g
      JOIN public.students s ON s.id = g.student_id AND s.school_id = g.school_id
      WHERE g.student_id = p_student_id
        AND g.guardian_user_id = (SELECT auth.uid())
        AND private.schoolflow_subscription_access_allowed(g.school_id)
    );
$$;

CREATE OR REPLACE FUNCTION public.schoolflow_parent_linked_student(
  p_student_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
  SELECT private.schoolflow_subscription_access_allowed(p_school_id)
    AND EXISTS (
      SELECT 1
      FROM public.student_guardians g
      WHERE g.student_id = p_student_id
        AND g.school_id = p_school_id
        AND g.guardian_user_id = (SELECT auth.uid())
    );
$$;

CREATE OR REPLACE FUNCTION public.schoolflow_parent_message_recipients(p_role text)
RETURNS TABLE(id uuid, full_name text, role text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_school_id uuid;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Sign-in required';
  END IF;
  IF p_role NOT IN ('teacher', 'admin') THEN
    RAISE EXCEPTION 'Invalid recipient role';
  END IF;

  SELECT g.school_id INTO v_school_id
  FROM public.student_guardians g
  WHERE g.guardian_user_id = auth.uid()
  LIMIT 1;

  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'No linked student account found';
  END IF;
  IF NOT private.schoolflow_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive. Renew to continue using SchoolFlow.';
  END IF;

  RETURN QUERY
  SELECT p.id, p.full_name, p.role
  FROM public.profiles p
  WHERE p.school_id = v_school_id
    AND p.role = p_role
  ORDER BY p.full_name;
END;
$$;

CREATE OR REPLACE FUNCTION public.schoolflow_staff_can_access_attendance(
  p_session_id uuid,
  p_student_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.attendance_sessions s
    JOIN public.classes c ON c.id = s.class_id
    JOIN public.students st ON st.id = p_student_id
    WHERE s.id = p_session_id
      AND s.school_id = public.schoolflow_my_school_id()
      AND private.schoolflow_subscription_access_allowed(s.school_id)
      AND st.school_id = s.school_id
      AND st.class_id = c.id
      AND (
        public.schoolflow_my_role() = ANY (ARRAY['admin', 'head_teacher'])
        OR c.teacher_id = (SELECT auth.uid())
      )
  );
$$;

CREATE OR REPLACE FUNCTION public.schoolflow_staff_can_access_session(
  p_class_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
  SELECT private.schoolflow_subscription_access_allowed(p_school_id)
    AND EXISTS (
      SELECT 1
      FROM public.classes c
      WHERE c.id = p_class_id
        AND c.school_id = p_school_id
        AND (
          public.schoolflow_my_role() = ANY (ARRAY['admin', 'head_teacher'])
          OR c.teacher_id = (SELECT auth.uid())
        )
    );
$$;

COMMENT ON FUNCTION private.schoolflow_subscription_access_allowed(uuid) IS
  'Returns true only while the school trial or paid subscription/grace window is valid.';

COMMENT ON FUNCTION private.schoolflow_enforce_active_subscription() IS
  'Blocks writes to operational school data when the owning school subscription is inactive.';

-- Keep the student-membership validation helper from revealing usable school
-- membership after a subscription has expired.
CREATE OR REPLACE FUNCTION public.schoolflow_student_in_school(
  p_student_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = 'public', 'pg_temp'
AS $$
  SELECT private.schoolflow_current_user_subscription_access_allowed(p_school_id)
    AND EXISTS (
      SELECT 1
      FROM public.students s
      WHERE s.id = p_student_id
        AND s.school_id = p_school_id
    );
$$;

-- This routine can return existing group IDs without writing anything, so
-- enforce the subscription explicitly rather than relying only on write triggers.
CREATE OR REPLACE FUNCTION public.schoolflow_create_school_groups()
RETURNS TABLE(community_conversation_id uuid, staff_conversation_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_school_id uuid;
  v_role text;
  v_community uuid;
  v_staff uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in.';
  END IF;

  SELECT p.school_id, p.role
    INTO v_school_id, v_role
  FROM public.profiles p
  WHERE p.id = v_uid;

  IF v_school_id IS NULL OR v_role NOT IN ('admin', 'head_teacher') THEN
    RAISE EXCEPTION 'Only a school administrator can create or refresh school groups.';
  END IF;
  IF NOT private.schoolflow_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive. Renew to continue using SchoolFlow.';
  END IF;

  SELECT c.id INTO v_community
  FROM public.school_conversations c
  WHERE c.school_id = v_school_id
    AND c.conversation_type = 'school_community'
    AND c.subject = 'School Community'
  ORDER BY c.created_at
  LIMIT 1;

  IF v_community IS NULL THEN
    INSERT INTO public.school_conversations
      (school_id, student_id, conversation_type, subject, created_by)
    VALUES
      (v_school_id, NULL, 'school_community', 'School Community', v_uid)
    RETURNING id INTO v_community;
  END IF;

  SELECT c.id INTO v_staff
  FROM public.school_conversations c
  WHERE c.school_id = v_school_id
    AND c.conversation_type = 'staff_group'
    AND c.subject = 'Teachers & Administrators'
  ORDER BY c.created_at
  LIMIT 1;

  IF v_staff IS NULL THEN
    INSERT INTO public.school_conversations
      (school_id, student_id, conversation_type, subject, created_by)
    VALUES
      (v_school_id, NULL, 'staff_group', 'Teachers & Administrators', v_uid)
    RETURNING id INTO v_staff;
  END IF;

  DELETE FROM public.school_conversation_participants cp
  WHERE cp.conversation_id = v_community
    AND cp.participant_role = 'parent'
    AND NOT EXISTS (
      SELECT 1
      FROM public.student_guardians g
      WHERE g.school_id = v_school_id
        AND g.guardian_user_id = cp.user_id
    );

  INSERT INTO public.school_conversation_participants
    (conversation_id, user_id, participant_role)
  SELECT v_community, p.id, p.role
  FROM public.profiles p
  WHERE p.school_id = v_school_id
    AND p.role IN ('admin', 'head_teacher', 'teacher')
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  INSERT INTO public.school_conversation_participants
    (conversation_id, user_id, participant_role)
  SELECT v_community, g.guardian_user_id, 'parent'
  FROM public.student_guardians g
  WHERE g.school_id = v_school_id
    AND g.guardian_user_id IS NOT NULL
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  INSERT INTO public.school_conversation_participants
    (conversation_id, user_id, participant_role)
  SELECT v_staff, p.id, p.role
  FROM public.profiles p
  WHERE p.school_id = v_school_id
    AND p.role IN ('admin', 'head_teacher', 'teacher')
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  RETURN QUERY SELECT v_community, v_staff;
END;
$$;
