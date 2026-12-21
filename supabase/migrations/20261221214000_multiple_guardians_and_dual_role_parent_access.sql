-- Multi-guardian support and independent parent access for staff who are also guardians.
-- Existing guardian records are preserved; each receives a new stable row ID.
BEGIN;

ALTER TABLE public.student_guardians
  ADD COLUMN IF NOT EXISTS id uuid;

UPDATE public.student_guardians
SET id = gen_random_uuid()
WHERE id IS NULL;

ALTER TABLE public.student_guardians
  ALTER COLUMN id SET DEFAULT gen_random_uuid(),
  ALTER COLUMN id SET NOT NULL;

ALTER TABLE public.student_guardians
  DROP CONSTRAINT IF EXISTS student_guardians_pkey;

ALTER TABLE public.student_guardians
  ADD CONSTRAINT student_guardians_pkey PRIMARY KEY (id);

CREATE UNIQUE INDEX IF NOT EXISTS student_guardians_student_user_unique
  ON public.student_guardians (school_id, student_id, guardian_user_id)
  WHERE guardian_user_id IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS student_guardians_student_email_unique
  ON public.student_guardians (school_id, student_id, lower(trim(guardian_email)))
  WHERE guardian_email IS NOT NULL AND btrim(guardian_email) <> '';

CREATE INDEX IF NOT EXISTS student_guardians_school_student_idx
  ON public.student_guardians (school_id, student_id);

DROP POLICY IF EXISTS "Leadership reads student guardian details" ON public.student_guardians;
DROP POLICY IF EXISTS "Parents read their own guardian links" ON public.student_guardians;
DROP POLICY IF EXISTS "Admins insert student guardian details" ON public.student_guardians;
DROP POLICY IF EXISTS "Admins update student guardian details" ON public.student_guardians;
DROP POLICY IF EXISTS "Admins delete student guardian details" ON public.student_guardians;

CREATE POLICY "Leadership reads student guardian details"
  ON public.student_guardians
  FOR SELECT
  TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(
      school_id,
      ARRAY['admin','head_teacher']::text[]
    )
  );

CREATE POLICY "Parents read their own guardian links"
  ON public.student_guardians
  FOR SELECT
  TO authenticated
  USING (guardian_user_id = (SELECT auth.uid()));

CREATE POLICY "Admins insert student guardian details"
  ON public.student_guardians
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(school_id, ARRAY['admin']::text[])
    AND public.schoolflow_student_in_school(student_id, school_id)
  );

CREATE POLICY "Admins update student guardian details"
  ON public.student_guardians
  FOR UPDATE
  TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(school_id, ARRAY['admin']::text[])
  )
  WITH CHECK (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(school_id, ARRAY['admin']::text[])
    AND public.schoolflow_student_in_school(student_id, school_id)
  );

CREATE POLICY "Admins delete student guardian details"
  ON public.student_guardians
  FOR DELETE
  TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(school_id, ARRAY['admin']::text[])
  );

REVOKE ALL ON TABLE public.student_guardians FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.student_guardians TO authenticated;

-- Link an existing, verified parent account to the selected guardian record.
CREATE OR REPLACE FUNCTION private.schoolflow_link_parent_account_impl(
  p_student_id uuid,
  p_parent_email text
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_school_id uuid;
  v_parent_user_id uuid;
  v_updated integer := 0;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN
    RAISE EXCEPTION 'You must be signed in.';
  END IF;

  v_school_id := public.schoolflow_my_school_id();
  IF v_school_id IS NULL OR NOT private.schoolflow_has_school_role(
    v_school_id, ARRAY['admin','head_teacher']::text[]
  ) THEN
    RAISE EXCEPTION 'Only school leadership can link parent accounts.';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription access is required.';
  END IF;

  IF p_parent_email IS NULL OR length(trim(p_parent_email)) = 0 THEN
    RAISE EXCEPTION 'Enter the parent email address.';
  END IF;

  SELECT u.id INTO v_parent_user_id
  FROM auth.users u
  WHERE lower(u.email) = lower(trim(p_parent_email))
    AND u.email_confirmed_at IS NOT NULL
  ORDER BY u.created_at
  LIMIT 1;

  IF v_parent_user_id IS NULL THEN
    RAISE EXCEPTION 'No account with a confirmed email address was found. Ask the parent to create and confirm their account first.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = p_student_id AND s.school_id = v_school_id
  ) THEN
    RAISE EXCEPTION 'Student not found in your active school.';
  END IF;

  UPDATE public.student_guardians g
  SET guardian_user_id = v_parent_user_id
  WHERE g.student_id = p_student_id
    AND g.school_id = v_school_id
    AND lower(trim(g.guardian_email)) = lower(trim(p_parent_email))
    AND (g.guardian_user_id IS NULL OR g.guardian_user_id = v_parent_user_id);

  GET DIAGNOSTICS v_updated = ROW_COUNT;

  IF v_updated = 0 THEN
    RAISE EXCEPTION 'The guardian email does not match an unlinked guardian record, or it is already linked to another account.';
  END IF;

  RETURN v_updated;
END;
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_link_parent_account(
  p_student_id uuid,
  p_parent_email text
)
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.schoolflow_link_parent_account_impl($1, $2);
$function$;

-- Add or update one guardian row without overwriting another guardian for the same student.
CREATE OR REPLACE FUNCTION private.schoolflow_link_sibling_guardian_impl(
  p_student_id uuid,
  p_guardian_email text,
  p_guardian_name text DEFAULT NULL,
  p_guardian_phone text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_actor_school uuid;
  v_student_school uuid;
  v_clean_email text;
  v_existing_user_id uuid;
  v_existing_row record;
  v_blank_row_id uuid;
  v_guardian_id uuid;
  v_linked boolean := false;
BEGIN
  v_actor_school := public.schoolflow_my_school_id();

  IF v_actor_school IS NULL OR NOT private.schoolflow_has_school_role(
    v_actor_school, ARRAY['admin','head_teacher']::text[]
  ) THEN
    RAISE EXCEPTION 'Only school administrators or head teachers can manage guardian links.';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_actor_school) THEN
    RAISE EXCEPTION 'School subscription access is required.';
  END IF;

  SELECT s.school_id INTO v_student_school
  FROM public.students s
  WHERE s.id = p_student_id;

  IF v_student_school IS NULL OR v_student_school <> v_actor_school THEN
    RAISE EXCEPTION 'Student not found in your active school workspace.';
  END IF;

  v_clean_email := lower(btrim(coalesce(p_guardian_email, '')));
  IF v_clean_email = '' OR v_clean_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
    RAISE EXCEPTION 'Enter a valid guardian email address.';
  END IF;

  SELECT u.id INTO v_existing_user_id
  FROM auth.users u
  WHERE lower(u.email) = v_clean_email
    AND u.email_confirmed_at IS NOT NULL
  ORDER BY u.created_at
  LIMIT 1;

  SELECT g.* INTO v_existing_row
  FROM public.student_guardians g
  WHERE g.school_id = v_actor_school
    AND g.student_id = p_student_id
    AND (
      lower(coalesce(g.guardian_email, '')) = v_clean_email
      OR (v_existing_user_id IS NOT NULL AND g.guardian_user_id = v_existing_user_id)
    )
  ORDER BY g.created_at, g.id
  LIMIT 1
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing_row.guardian_user_id IS NOT NULL
       AND v_existing_user_id IS NOT NULL
       AND v_existing_row.guardian_user_id <> v_existing_user_id THEN
      RAISE EXCEPTION 'This guardian record is already linked to a different account.';
    END IF;

    UPDATE public.student_guardians
    SET guardian_email = v_clean_email,
        guardian_name = coalesce(nullif(btrim(p_guardian_name), ''), guardian_name),
        guardian_phone = coalesce(nullif(btrim(p_guardian_phone), ''), guardian_phone),
        guardian_user_id = coalesce(guardian_user_id, v_existing_user_id)
    WHERE id = v_existing_row.id;

    v_guardian_id := v_existing_row.id;
    v_linked := coalesce(v_existing_row.guardian_user_id, v_existing_user_id) IS NOT NULL;
  ELSE
    SELECT g.id INTO v_blank_row_id
    FROM public.student_guardians g
    WHERE g.school_id = v_actor_school
      AND g.student_id = p_student_id
      AND g.guardian_user_id IS NULL
      AND nullif(btrim(coalesce(g.guardian_email, '')), '') IS NULL
    ORDER BY g.created_at, g.id
    LIMIT 1
    FOR UPDATE;

    IF v_blank_row_id IS NOT NULL THEN
      UPDATE public.student_guardians
      SET guardian_email = v_clean_email,
          guardian_name = coalesce(nullif(btrim(p_guardian_name), ''), guardian_name),
          guardian_phone = coalesce(nullif(btrim(p_guardian_phone), ''), guardian_phone),
          guardian_user_id = v_existing_user_id
      WHERE id = v_blank_row_id;

      v_guardian_id := v_blank_row_id;
    ELSE
      IF nullif(btrim(coalesce(p_guardian_phone, '')), '') IS NULL THEN
        RAISE EXCEPTION 'A guardian phone number is required when creating a new guardian record.';
      END IF;

      INSERT INTO public.student_guardians (
        school_id, student_id, guardian_name, guardian_phone,
        guardian_email, guardian_user_id
      )
      VALUES (
        v_actor_school, p_student_id,
        coalesce(nullif(btrim(p_guardian_name), ''), 'Parent / Guardian'),
        btrim(p_guardian_phone),
        v_clean_email, v_existing_user_id
      )
      RETURNING id INTO v_guardian_id;
    END IF;

    v_linked := v_existing_user_id IS NOT NULL;
  END IF;

  RETURN jsonb_build_object(
    'guardian_id', v_guardian_id,
    'student_id', p_student_id,
    'school_id', v_actor_school,
    'guardian_email', v_clean_email,
    'linked_existing_account', v_linked,
    'guardian_user_id', v_existing_user_id
  );
END;
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_link_sibling_guardian(
  p_student_id uuid,
  p_guardian_email text,
  p_guardian_name text DEFAULT NULL,
  p_guardian_phone text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.schoolflow_link_sibling_guardian_impl($1, $2, $3, $4);
$function$;

-- Parent relationship checks no longer exclude users who also have staff profiles.
CREATE OR REPLACE FUNCTION private.schoolflow_parent_linked_student_impl(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.student_guardians g
      JOIN public.students s
        ON s.id = g.student_id AND s.school_id = g.school_id
      WHERE g.student_id = p_student_id
        AND g.guardian_user_id = (SELECT auth.uid())
        AND private.schoolflow_subscription_access_allowed(g.school_id)
    );
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_parent_linked_student(p_student_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.schoolflow_parent_linked_student_impl($1);
$function$;

CREATE OR REPLACE FUNCTION private.schoolflow_parent_linked_student_impl(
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
      FROM public.student_guardians g
      JOIN public.students s
        ON s.id = g.student_id AND s.school_id = g.school_id
      WHERE g.student_id = p_student_id
        AND g.school_id = p_school_id
        AND g.guardian_user_id = (SELECT auth.uid())
    );
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_parent_linked_student(
  p_student_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.schoolflow_parent_linked_student_impl($1, $2);
$function$;

CREATE OR REPLACE FUNCTION private.schoolflow_parent_has_session_impl(
  p_session_id uuid,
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
      FROM public.attendance_records ar
      JOIN public.student_guardians g
        ON g.student_id = ar.student_id
       AND g.school_id = p_school_id
      WHERE ar.session_id = p_session_id
        AND g.guardian_user_id = (SELECT auth.uid())
    );
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_parent_has_session(
  p_session_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.schoolflow_parent_has_session_impl($1, $2);
$function$;

-- School group membership now uses school-scoped memberships rather than one legacy profile school.
CREATE OR REPLACE FUNCTION private.schoolflow_create_school_groups_impl()
RETURNS TABLE(community_conversation_id uuid, staff_conversation_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_school_id uuid;
  v_community uuid;
  v_staff uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in.';
  END IF;

  v_school_id := public.schoolflow_my_school_id();
  IF v_school_id IS NULL OR NOT private.schoolflow_has_school_role(
    v_school_id, ARRAY['admin','head_teacher']::text[]
  ) THEN
    RAISE EXCEPTION 'Only school leadership can create or refresh school groups.';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_school_id) THEN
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
      SELECT 1 FROM public.student_guardians g
      WHERE g.school_id = v_school_id
        AND g.guardian_user_id = cp.user_id
    );

  -- Put verified guardians into the community group first so dual-role users
  -- keep parent context there; the separate staff group retains staff context.
  INSERT INTO public.school_conversation_participants
    (conversation_id, user_id, participant_role)
  SELECT DISTINCT v_community, g.guardian_user_id, 'parent'
  FROM public.student_guardians g
  WHERE g.school_id = v_school_id
    AND g.guardian_user_id IS NOT NULL
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  WITH active_staff AS (
    SELECT sm.user_id, sm.role_key::text AS role_key
    FROM public.school_memberships sm
    WHERE sm.school_id = v_school_id
      AND sm.status = 'active'
      AND sm.role_key IN ('admin','head_teacher','teacher')
    UNION
    SELECT p.id, p.role::text
    FROM public.profiles p
    WHERE p.school_id = v_school_id
      AND p.role IN ('admin','head_teacher','teacher')
      AND NOT EXISTS (
        SELECT 1 FROM public.school_memberships sm
        WHERE sm.school_id = v_school_id AND sm.user_id = p.id
      )
  )
  INSERT INTO public.school_conversation_participants
    (conversation_id, user_id, participant_role)
  SELECT v_community, s.user_id, s.role_key
  FROM active_staff s
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  WITH active_staff AS (
    SELECT sm.user_id, sm.role_key::text AS role_key
    FROM public.school_memberships sm
    WHERE sm.school_id = v_school_id
      AND sm.status = 'active'
      AND sm.role_key IN ('admin','head_teacher','teacher')
    UNION
    SELECT p.id, p.role::text
    FROM public.profiles p
    WHERE p.school_id = v_school_id
      AND p.role IN ('admin','head_teacher','teacher')
      AND NOT EXISTS (
        SELECT 1 FROM public.school_memberships sm
        WHERE sm.school_id = v_school_id AND sm.user_id = p.id
      )
  )
  INSERT INTO public.school_conversation_participants
    (conversation_id, user_id, participant_role)
  SELECT v_staff, s.user_id, s.role_key
  FROM active_staff s
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  RETURN QUERY SELECT v_community, v_staff;
END;
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_create_school_groups()
RETURNS TABLE(community_conversation_id uuid, staff_conversation_id uuid)
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT * FROM private.schoolflow_create_school_groups_impl();
$function$;

-- Parent messaging chooses guardian context first when one account has both roles.
CREATE OR REPLACE FUNCTION private.schoolflow_create_conversation_impl(
  p_type text,
  p_student_id uuid,
  p_recipient_user_id uuid,
  p_subject text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_staff_school_id uuid := public.schoolflow_my_school_id();
  v_staff_role text := public.schoolflow_my_role();
  v_school_id uuid;
  v_caller_role text;
  v_recipient_role text;
  v_subject text := COALESCE(NULLIF(trim(p_subject), ''), 'Conversation');
  v_conv_id uuid;
  v_is_assigned_teacher boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in.';
  END IF;
  IF p_recipient_user_id IS NULL OR p_recipient_user_id = v_uid THEN
    RAISE EXCEPTION 'Choose a valid recipient.';
  END IF;
  IF p_type NOT IN ('staff_direct', 'parent_teacher', 'parent_admin') THEN
    RAISE EXCEPTION 'Unsupported conversation type.';
  END IF;

  IF p_type = 'staff_direct' THEN
    IF v_staff_school_id IS NULL OR v_staff_role NOT IN ('admin', 'head_teacher', 'teacher') THEN
      RAISE EXCEPTION 'Only school staff can start staff direct messages.';
    END IF;
    v_school_id := v_staff_school_id;
    v_caller_role := v_staff_role;

    IF NOT private.schoolflow_subscription_access_allowed(v_school_id) THEN
      RAISE EXCEPTION 'School subscription is inactive. Renew to continue using SchoolFlow.';
    END IF;

    SELECT COALESCE(sm.role_key, p.role) INTO v_recipient_role
    FROM public.profiles p
    LEFT JOIN public.school_memberships sm
      ON sm.user_id = p.id AND sm.school_id = v_school_id AND sm.status = 'active'
    WHERE p.id = p_recipient_user_id
      AND (p.school_id = v_school_id OR sm.id IS NOT NULL)
      AND COALESCE(sm.role_key, p.role) IN ('admin', 'head_teacher', 'teacher')
    LIMIT 1;

    IF v_recipient_role IS NULL THEN
      RAISE EXCEPTION 'Selected colleague was not found in your school.';
    END IF;

    SELECT c.id INTO v_conv_id
    FROM public.school_conversations c
    WHERE c.school_id = v_school_id
      AND c.conversation_type = 'staff_direct'
      AND EXISTS (
        SELECT 1 FROM public.school_conversation_participants p1
        WHERE p1.conversation_id = c.id AND p1.user_id = v_uid
      )
      AND EXISTS (
        SELECT 1 FROM public.school_conversation_participants p2
        WHERE p2.conversation_id = c.id AND p2.user_id = p_recipient_user_id
      )
    ORDER BY c.updated_at DESC
    LIMIT 1;

    IF v_conv_id IS NOT NULL THEN
      RETURN v_conv_id;
    END IF;

    INSERT INTO public.school_conversations
      (school_id, student_id, conversation_type, subject, created_by)
    VALUES
      (v_school_id, NULL, 'staff_direct', left(v_subject, 160), v_uid)
    RETURNING id INTO v_conv_id;

    INSERT INTO public.school_conversation_participants
      (conversation_id, user_id, participant_role)
    VALUES
      (v_conv_id, v_uid, v_caller_role),
      (v_conv_id, p_recipient_user_id, v_recipient_role)
    ON CONFLICT (conversation_id, user_id) DO NOTHING;

    RETURN v_conv_id;
  END IF;

  IF p_student_id IS NULL THEN
    RAISE EXCEPTION 'Choose a student for this conversation.';
  END IF;

  -- A verified guardian link takes precedence over staff context for this student.
  SELECT g.school_id INTO v_school_id
  FROM public.student_guardians g
  JOIN public.students st
    ON st.id = g.student_id AND st.school_id = g.school_id
  WHERE g.guardian_user_id = v_uid
    AND g.student_id = p_student_id
    AND private.schoolflow_subscription_access_allowed(g.school_id)
  ORDER BY g.school_id
  LIMIT 1;

  IF v_school_id IS NOT NULL THEN
    v_caller_role := 'parent';

    IF p_type = 'parent_admin' THEN
      SELECT COALESCE(sm.role_key, p.role)::text INTO v_recipient_role
      FROM public.profiles p
      LEFT JOIN public.school_memberships sm
        ON sm.user_id = p.id AND sm.school_id = v_school_id AND sm.status = 'active'
      WHERE p.id = p_recipient_user_id
        AND (p.school_id = v_school_id OR sm.id IS NOT NULL)
        AND COALESCE(sm.role_key, p.role) IN ('admin', 'head_teacher')
      LIMIT 1;

      IF v_recipient_role IS NULL THEN
        RAISE EXCEPTION 'Selected school administrator was not found.';
      END IF;
    ELSE
      SELECT EXISTS (
        SELECT 1
        FROM public.students st
        JOIN public.classes c ON c.id = st.class_id AND c.school_id = v_school_id
        WHERE st.id = p_student_id
          AND st.school_id = v_school_id
          AND st.active = true
          AND c.teacher_id = p_recipient_user_id
      ) INTO v_is_assigned_teacher;

      IF NOT v_is_assigned_teacher THEN
        RAISE EXCEPTION 'Parents can only message teachers assigned to their child''s class.';
      END IF;
      v_recipient_role := 'teacher';
    END IF;

    INSERT INTO public.school_conversations
      (school_id, student_id, conversation_type, subject, created_by)
    VALUES
      (v_school_id, p_student_id, p_type, left(v_subject, 160), v_uid)
    RETURNING id INTO v_conv_id;

    INSERT INTO public.school_conversation_participants
      (conversation_id, user_id, participant_role)
    VALUES
      (v_conv_id, v_uid, v_caller_role),
      (v_conv_id, p_recipient_user_id, v_recipient_role)
    ON CONFLICT (conversation_id, user_id) DO NOTHING;

    RETURN v_conv_id;
  END IF;

  -- Otherwise this is a staff member contacting the guardian of a student.
  IF p_type = 'parent_admin' THEN
    RAISE EXCEPTION 'You are not linked as a guardian for the selected student.';
  END IF;

  v_school_id := v_staff_school_id;
  IF v_school_id IS NULL
     OR v_staff_role NOT IN ('admin', 'head_teacher', 'teacher')
     OR NOT EXISTS (
       SELECT 1 FROM public.students st
       WHERE st.id = p_student_id AND st.school_id = v_school_id
     ) THEN
    RAISE EXCEPTION 'You are not linked to this student and do not have staff access in the selected school.';
  END IF;

  IF NOT private.schoolflow_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive. Renew to continue using SchoolFlow.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.student_guardians g
    WHERE g.school_id = v_school_id
      AND g.student_id = p_student_id
      AND g.guardian_user_id = p_recipient_user_id
  ) THEN
    RAISE EXCEPTION 'Recipient is not linked as a guardian for the selected student.';
  END IF;

  IF v_staff_role = 'teacher' THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.students st
      JOIN public.classes c ON c.id = st.class_id AND c.school_id = v_school_id
      WHERE st.id = p_student_id
        AND st.school_id = v_school_id
        AND c.teacher_id = v_uid
    ) INTO v_is_assigned_teacher;

    IF NOT v_is_assigned_teacher THEN
      RAISE EXCEPTION 'Teachers can only message parents of students in their assigned class.';
    END IF;
  END IF;

  v_caller_role := v_staff_role;
  v_recipient_role := 'parent';

  INSERT INTO public.school_conversations
    (school_id, student_id, conversation_type, subject, created_by)
  VALUES
    (v_school_id, p_student_id, p_type, left(v_subject, 160), v_uid)
  RETURNING id INTO v_conv_id;

  INSERT INTO public.school_conversation_participants
    (conversation_id, user_id, participant_role)
  VALUES
    (v_conv_id, v_uid, v_caller_role),
    (v_conv_id, p_recipient_user_id, v_recipient_role)
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  RETURN v_conv_id;
END;
$function$;

-- Keep parent-school aggregation independent of the legacy one-school profile row.
CREATE OR REPLACE FUNCTION private.schoolflow_my_parent_schools()
RETURNS TABLE(school_id uuid, school_name text, student_count bigint)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT g.school_id, s.name, COUNT(DISTINCT g.student_id)::bigint
  FROM public.student_guardians g
  JOIN public.schools s ON s.id = g.school_id
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND g.guardian_user_id = (SELECT auth.uid())
  GROUP BY g.school_id, s.name
  ORDER BY s.name;
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_my_parent_schools()
RETURNS TABLE(school_id uuid, school_name text, student_count bigint)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT * FROM private.schoolflow_my_parent_schools();
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_parent_message_recipients_for_student(
  p_role text,
  p_student_id uuid DEFAULT NULL::uuid,
  p_school_id uuid DEFAULT NULL::uuid
)
RETURNS TABLE(id uuid, full_name text, role text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT * FROM private.schoolflow_parent_message_recipients_for_student($1, $2, $3);
$function$;

CREATE OR REPLACE FUNCTION public.schoolflow_create_conversation(
  p_type text,
  p_student_id uuid,
  p_recipient_user_id uuid,
  p_subject text
)
RETURNS uuid
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.schoolflow_create_conversation_impl($1, $2, $3, $4);
$function$;

-- Keep elevated helpers private and expose only authenticated invoker wrappers.
GRANT USAGE ON SCHEMA private TO authenticated;

REVOKE ALL ON FUNCTION private.schoolflow_link_parent_account_impl(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_link_parent_account_impl(uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_link_parent_account(uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_link_parent_account(uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION private.schoolflow_link_sibling_guardian_impl(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_link_sibling_guardian_impl(uuid,text,text,text) TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_link_sibling_guardian(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_link_sibling_guardian(uuid,text,text,text) TO authenticated;

REVOKE ALL ON FUNCTION private.schoolflow_parent_linked_student_impl(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_parent_linked_student_impl(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_parent_linked_student(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_parent_linked_student(uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.schoolflow_parent_linked_student_impl(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_parent_linked_student_impl(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_parent_linked_student(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_parent_linked_student(uuid,uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.schoolflow_parent_has_session_impl(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_parent_has_session_impl(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_parent_has_session(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_parent_has_session(uuid,uuid) TO authenticated;

REVOKE ALL ON FUNCTION private.schoolflow_create_school_groups_impl() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_create_school_groups_impl() TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_create_school_groups() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_create_school_groups() TO authenticated;

REVOKE ALL ON FUNCTION private.schoolflow_create_conversation_impl(text,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_create_conversation_impl(text,uuid,uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_create_conversation(text,uuid,uuid,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_create_conversation(text,uuid,uuid,text) TO authenticated;

REVOKE ALL ON FUNCTION private.schoolflow_my_parent_schools() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_my_parent_schools() TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_my_parent_schools() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_my_parent_schools() TO authenticated;

REVOKE ALL ON FUNCTION private.schoolflow_parent_message_recipients_for_student(text,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_parent_message_recipients_for_student(text,uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.schoolflow_parent_message_recipients_for_student(text,uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_parent_message_recipients_for_student(text,uuid,uuid) TO authenticated;

COMMIT;
