-- Mento SchoolFlow: Role-Based Messaging Restrictions & Zero-Cost Built-In Meetings
-- 1. Enforces strict parent messaging rules (parents can ONLY message teachers assigned to their
--    linked child(ren)'s class(es), or the school administrator).
-- 2. Adds teacher-to-teacher / staff-to-staff direct messaging (`staff_direct`) and admin-to-anyone.
-- 3. Adds `public.school_meetings` with school-isolated RLS for $0 WebRTC + optional external-link meetings.

BEGIN;

-- Ensure `school_conversations.conversation_type` allows `staff_direct` alongside existing types.
DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.school_conversations'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%conversation_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.school_conversations DROP CONSTRAINT %I', v_conname);
  END LOOP;

  ALTER TABLE public.school_conversations
    ADD CONSTRAINT school_conversations_conversation_type_check
    CHECK (conversation_type IN ('parent_teacher', 'parent_admin', 'staff_direct', 'school_community', 'staff_group'));
END
$$;

-- Helper: list eligible message recipients for a parent, scoped to a specific child & school.
-- Parents can ONLY message:
--   - `admin`: admins / head teachers of that school
--   - `teacher`: teachers assigned to the parent's linked child's class (or across their linked children in that school)
CREATE OR REPLACE FUNCTION private.schoolflow_parent_message_recipients_for_student(
  p_role text,
  p_student_id uuid DEFAULT NULL,
  p_school_id uuid DEFAULT NULL
)
RETURNS TABLE(id uuid, full_name text, role text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_school_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required';
  END IF;
  IF p_role NOT IN ('teacher', 'admin') THEN
    RAISE EXCEPTION 'Invalid recipient role';
  END IF;

  IF p_student_id IS NOT NULL THEN
    SELECT g.school_id INTO v_school_id
    FROM public.student_guardians g
    WHERE g.guardian_user_id = v_uid
      AND g.student_id = p_student_id
      AND (p_school_id IS NULL OR g.school_id = p_school_id)
    LIMIT 1;
  ELSIF p_school_id IS NOT NULL THEN
    SELECT g.school_id INTO v_school_id
    FROM public.student_guardians g
    WHERE g.guardian_user_id = v_uid
      AND g.school_id = p_school_id
    LIMIT 1;
  ELSE
    SELECT g.school_id INTO v_school_id
    FROM public.student_guardians g
    WHERE g.guardian_user_id = v_uid
    ORDER BY g.school_id
    LIMIT 1;
  END IF;

  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'No linked student account found';
  END IF;

  IF NOT private.schoolflow_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive. Renew to continue using SchoolFlow.';
  END IF;

  IF p_role = 'admin' THEN
    RETURN QUERY
    SELECT DISTINCT p.id, COALESCE(NULLIF(trim(p.full_name), ''), 'School Admin') AS full_name,
      COALESCE(sm.role_key, p.role)::text AS role
    FROM public.profiles p
    LEFT JOIN public.school_memberships sm
      ON sm.user_id = p.id AND sm.school_id = v_school_id AND sm.status = 'active'
    WHERE (p.school_id = v_school_id OR sm.id IS NOT NULL)
      AND COALESCE(sm.role_key, p.role) IN ('admin', 'head_teacher')
    ORDER BY 2;
    RETURN;
  END IF;

  -- p_role = 'teacher': strictly teachers assigned to the parent's linked student(s)' class(es).
  RETURN QUERY
  SELECT DISTINCT p.id, COALESCE(NULLIF(trim(p.full_name), ''), 'Class Teacher') AS full_name,
    COALESCE(sm.role_key, p.role)::text AS role
  FROM public.student_guardians g
  JOIN public.students st
    ON st.id = g.student_id AND st.school_id = v_school_id AND st.active = true
  JOIN public.classes c
    ON c.id = st.class_id AND c.school_id = v_school_id AND c.teacher_id IS NOT NULL
  JOIN public.profiles p
    ON p.id = c.teacher_id
  LEFT JOIN public.school_memberships sm
    ON sm.user_id = p.id AND sm.school_id = v_school_id AND sm.status = 'active'
  WHERE g.guardian_user_id = v_uid
    AND g.school_id = v_school_id
    AND (p_student_id IS NULL OR g.student_id = p_student_id)
  ORDER BY 2;
END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_parent_message_recipients_for_student(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_parent_message_recipients_for_student(text, uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_parent_message_recipients_for_student(
  p_role text,
  p_student_id uuid DEFAULT NULL,
  p_school_id uuid DEFAULT NULL
)
RETURNS TABLE(id uuid, full_name text, role text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = 'public', 'private', 'pg_temp'
AS $$
  SELECT * FROM private.schoolflow_parent_message_recipients_for_student($1, $2, $3);
$$;

REVOKE ALL ON FUNCTION public.schoolflow_parent_message_recipients_for_student(text, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_parent_message_recipients_for_student(text, uuid, uuid) TO authenticated;

-- Update legacy 1-arg RPC so older clients also get the teacher-of-student restriction automatically.
CREATE OR REPLACE FUNCTION public.schoolflow_parent_message_recipients(p_role text)
RETURNS TABLE(id uuid, full_name text, role text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = 'public', 'private', 'pg_temp'
AS $$
  SELECT * FROM private.schoolflow_parent_message_recipients_for_student($1, NULL, NULL);
$$;

REVOKE ALL ON FUNCTION public.schoolflow_parent_message_recipients(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_parent_message_recipients(text) TO authenticated;

-- Helper: list active staff colleagues in the caller's active school (for staff-to-staff DMs).
CREATE OR REPLACE FUNCTION private.schoolflow_staff_message_recipients()
RETURNS TABLE(id uuid, full_name text, role text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_school_id uuid := public.schoolflow_my_school_id();
  v_role text := public.schoolflow_my_role();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required';
  END IF;
  IF v_school_id IS NULL OR v_role NOT IN ('admin', 'head_teacher', 'teacher') THEN
    RAISE EXCEPTION 'Only active school staff can message colleagues.';
  END IF;
  IF NOT private.schoolflow_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive. Renew to continue using SchoolFlow.';
  END IF;

  RETURN QUERY
  SELECT DISTINCT p.id, COALESCE(NULLIF(trim(p.full_name), ''), 'Staff Member') AS full_name,
    COALESCE(sm.role_key, p.role)::text AS role
  FROM public.profiles p
  LEFT JOIN public.school_memberships sm
    ON sm.user_id = p.id AND sm.school_id = v_school_id AND sm.status = 'active'
  WHERE p.id <> v_uid
    AND (p.school_id = v_school_id OR sm.id IS NOT NULL)
    AND COALESCE(sm.role_key, p.role) IN ('admin', 'head_teacher', 'teacher')
  ORDER BY 2;
END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_staff_message_recipients() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_staff_message_recipients() TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_staff_message_recipients()
RETURNS TABLE(id uuid, full_name text, role text)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = 'public', 'private', 'pg_temp'
AS $$
  SELECT * FROM private.schoolflow_staff_message_recipients();
$$;

REVOKE ALL ON FUNCTION public.schoolflow_staff_message_recipients() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_staff_message_recipients() TO authenticated;

-- Role-enforced conversation creation RPC:
-- - `staff_direct`: teachers/head_teachers/admins can DM any colleague in the same school.
-- - `parent_teacher`: parents can ONLY message a teacher assigned to `p_student_id`'s class;
--                     teachers can ONLY message parents of students in their assigned class;
--                     admins/head_teachers can message any linked parent in their school.
-- - `parent_admin`: linked parents can message school admins/head_teachers, and admins/head_teachers can message any linked parent.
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
AS $$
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

    -- Reuse existing 1-on-1 staff conversation between the same two staff members if present.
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

    INSERT INTO public.school_conversation_participants (conversation_id, user_id, participant_role)
    VALUES
      (v_conv_id, v_uid, v_caller_role),
      (v_conv_id, p_recipient_user_id, v_recipient_role)
    ON CONFLICT (conversation_id, user_id) DO NOTHING;

    RETURN v_conv_id;
  END IF;

  -- Parent <-> Staff conversations require a valid linked student.
  IF p_student_id IS NULL THEN
    RAISE EXCEPTION 'Choose a student for this conversation.';
  END IF;

  -- Determine whether caller is acting as staff in this student's school or as a linked parent.
  IF v_staff_school_id IS NOT NULL
     AND v_staff_role IN ('admin', 'head_teacher', 'teacher')
     AND EXISTS (
       SELECT 1 FROM public.students st
       WHERE st.id = p_student_id AND st.school_id = v_staff_school_id
     )
  THEN
    -- Staff initiating chat with a linked parent of p_student_id.
    v_school_id := v_staff_school_id;
    v_caller_role := v_staff_role;
    v_recipient_role := 'parent';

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

    IF v_caller_role = 'teacher' THEN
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
  ELSE
    -- Parent initiating chat with teacher or admin.
    SELECT g.school_id INTO v_school_id
    FROM public.student_guardians g
    WHERE g.guardian_user_id = v_uid
      AND g.student_id = p_student_id
    LIMIT 1;

    IF v_school_id IS NULL THEN
      RAISE EXCEPTION 'You are not linked to the selected student.';
    END IF;

    IF NOT private.schoolflow_subscription_access_allowed(v_school_id) THEN
      RAISE EXCEPTION 'School subscription is inactive. Renew to continue using SchoolFlow.';
    END IF;

    v_caller_role := 'parent';

    IF p_type = 'parent_admin' THEN
      SELECT COALESCE(sm.role_key, p.role) INTO v_recipient_role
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
      -- parent_teacher: STRICTLY verify recipient is assigned teacher for p_student_id's class.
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
  END IF;

  INSERT INTO public.school_conversations
    (school_id, student_id, conversation_type, subject, created_by)
  VALUES
    (v_school_id, p_student_id, p_type, left(v_subject, 160), v_uid)
  RETURNING id INTO v_conv_id;

  INSERT INTO public.school_conversation_participants (conversation_id, user_id, participant_role)
  VALUES
    (v_conv_id, v_uid, v_caller_role),
    (v_conv_id, p_recipient_user_id, v_recipient_role)
  ON CONFLICT (conversation_id, user_id) DO NOTHING;

  RETURN v_conv_id;
END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_create_conversation_impl(text, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_create_conversation_impl(text, uuid, uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_create_conversation(
  p_type text,
  p_student_id uuid,
  p_recipient_user_id uuid,
  p_subject text
)
RETURNS uuid
LANGUAGE sql
SECURITY INVOKER
SET search_path = 'public', 'private', 'pg_temp'
AS $$
  SELECT private.schoolflow_create_conversation_impl($1, $2, $3, $4);
$$;

REVOKE ALL ON FUNCTION public.schoolflow_create_conversation(text, uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_create_conversation(text, uuid, uuid, text) TO authenticated;

-- Zero-Cost Built-In School Meetings (WebRTC Audio/Video + Optional External PTA Link)
CREATE TABLE IF NOT EXISTS public.school_meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 160),
  description text,
  host_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  host_name text,
  host_role text NOT NULL CHECK (host_role IN ('admin', 'head_teacher', 'teacher')),
  audience_type text NOT NULL CHECK (audience_type IN ('staff_only', 'direct_parent', 'class_parents', 'school_community')),
  class_id uuid REFERENCES public.classes(id) ON DELETE SET NULL,
  student_id uuid REFERENCES public.students(id) ON DELETE SET NULL,
  target_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  call_mode text NOT NULL DEFAULT 'video' CHECK (call_mode IN ('video', 'audio')),
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'live', 'ended', 'cancelled')),
  scheduled_for timestamptz,
  started_at timestamptz,
  ended_at timestamptz,
  external_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_school_meetings_school_status
  ON public.school_meetings (school_id, status, scheduled_for DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_school_meetings_class_id
  ON public.school_meetings (class_id) WHERE class_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_school_meetings_student_id
  ON public.school_meetings (student_id) WHERE student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_school_meetings_target_user
  ON public.school_meetings (target_user_id) WHERE target_user_id IS NOT NULL;

ALTER TABLE public.school_meetings ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS school_meetings_read ON public.school_meetings;
CREATE POLICY school_meetings_read ON public.school_meetings
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher'])
    OR (
      private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
      AND (
        host_user_id = (SELECT auth.uid())
        OR target_user_id = (SELECT auth.uid())
        OR audience_type IN ('staff_only', 'school_community')
        OR (
          class_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.classes c
            WHERE c.id = school_meetings.class_id
              AND c.school_id = school_meetings.school_id
              AND c.teacher_id = (SELECT auth.uid())
          )
        )
      )
    )
    OR (
      audience_type = 'school_community'
      AND EXISTS (
        SELECT 1 FROM public.student_guardians g
        WHERE g.guardian_user_id = (SELECT auth.uid())
          AND g.school_id = school_meetings.school_id
      )
    )
    OR (
      audience_type = 'class_parents'
      AND class_id IS NOT NULL
      AND EXISTS (
        SELECT 1
        FROM public.student_guardians g
        JOIN public.students st ON st.id = g.student_id AND st.school_id = g.school_id
        WHERE g.guardian_user_id = (SELECT auth.uid())
          AND g.school_id = school_meetings.school_id
          AND st.class_id = school_meetings.class_id
          AND st.active = true
      )
    )
    OR (
      audience_type = 'direct_parent'
      AND (
        target_user_id = (SELECT auth.uid())
        OR (
          student_id IS NOT NULL AND EXISTS (
            SELECT 1 FROM public.student_guardians g
            WHERE g.guardian_user_id = (SELECT auth.uid())
              AND g.school_id = school_meetings.school_id
              AND g.student_id = school_meetings.student_id
          )
        )
      )
    )
  );

DROP POLICY IF EXISTS school_meetings_insert ON public.school_meetings;
CREATE POLICY school_meetings_insert ON public.school_meetings
  FOR INSERT TO authenticated
  WITH CHECK (
    host_user_id = (SELECT auth.uid())
    AND (
      private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher'])
      OR (
        private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
        AND audience_type IN ('staff_only', 'class_parents', 'direct_parent')
      )
    )
  );

DROP POLICY IF EXISTS school_meetings_update ON public.school_meetings;
CREATE POLICY school_meetings_update ON public.school_meetings
  FOR UPDATE TO authenticated
  USING (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher'])
    OR (
      private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
      AND host_user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher'])
    OR (
      private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
      AND host_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS school_meetings_delete ON public.school_meetings;
CREATE POLICY school_meetings_delete ON public.school_meetings
  FOR DELETE TO authenticated
  USING (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher'])
    OR (
      private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
      AND host_user_id = (SELECT auth.uid())
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_meetings TO authenticated;
REVOKE ALL ON public.school_meetings FROM anon;

COMMIT;
