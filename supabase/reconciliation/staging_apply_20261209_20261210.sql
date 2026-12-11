-- ============================================================================
-- SchoolFlow Staging Rollout Bundle (20261209120000 -> 20261210150000)
-- Safe, idempotent, additive-only SQL for Staging Supabase (jzrxzbejnudzkhbjyxai).
-- Preserves all existing schools, users, passwords, records, and RLS policies.
-- Paste into Supabase SQL Editor -> Run, then verify with: npm run db:verify-staging
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- Migration: 20261209120000_schoolflow_role_messaging_and_meetings.sql
-- ----------------------------------------------------------------------------
-- Mento SchoolFlow: Role-Based Messaging Restrictions & Zero-Cost Built-In Meetings
-- 1. Enforces strict parent messaging rules (parents can ONLY message teachers assigned to their
--    linked child(ren)'s class(es), or the school administrator).
-- 2. Adds teacher-to-teacher / staff-to-staff direct messaging (`staff_direct`) and admin-to-anyone.
-- 3. Adds `public.school_meetings` with school-isolated RLS for $0 WebRTC + optional external-link meetings.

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

-- ----------------------------------------------------------------------------
-- Migration: 20261209130000_parent_appointment_booking_rls.sql
-- ----------------------------------------------------------------------------
-- Additive migration: Allow linked parents to book & cancel 1-on-1 video/audio appointments
-- strictly with their child's assigned class teacher or their school administrator.

CREATE OR REPLACE FUNCTION private.schoolflow_book_parent_appointment_impl(
  p_school_id uuid,
  p_student_id uuid,
  p_host_user_id uuid,
  p_recipient_role text,
  p_title text,
  p_description text,
  p_call_mode text,
  p_scheduled_for timestamptz
)
RETURNS public.school_meetings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_class_id uuid;
  v_host_name text;
  v_host_role text;
  v_row public.school_meetings;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required';
  END IF;
  IF p_recipient_role NOT IN ('teacher', 'admin') THEN
    RAISE EXCEPTION 'Parents can only book with their child''s teacher or a school administrator.';
  END IF;
  IF p_call_mode NOT IN ('video', 'audio') THEN
    RAISE EXCEPTION 'Choose video or audio call mode.';
  END IF;
  IF char_length(trim(COALESCE(p_title, ''))) < 2 THEN
    RAISE EXCEPTION 'Enter an appointment title.';
  END IF;
  IF p_scheduled_for IS NULL THEN
    RAISE EXCEPTION 'Choose a valid appointment date and time.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.student_guardians g
    WHERE g.guardian_user_id = v_uid
      AND g.school_id = p_school_id
      AND g.student_id = p_student_id
  ) THEN
    RAISE EXCEPTION 'You are not linked to the selected student.';
  END IF;

  IF NOT private.schoolflow_subscription_access_allowed(p_school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive. Renew to continue using SchoolFlow.';
  END IF;

  SELECT st.class_id INTO v_class_id
  FROM public.students st
  WHERE st.id = p_student_id
    AND st.school_id = p_school_id
    AND st.active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Student record not found.';
  END IF;

  IF p_recipient_role = 'teacher' THEN
    IF v_class_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.classes c
      WHERE c.id = v_class_id
        AND c.school_id = p_school_id
        AND c.teacher_id = p_host_user_id
    ) THEN
      RAISE EXCEPTION 'Parents can only book appointments with teachers assigned to their child''s class.';
    END IF;
  ELSE
    IF NOT EXISTS (
      SELECT 1 FROM public.profiles p
      LEFT JOIN public.school_memberships sm
        ON sm.user_id = p.id AND sm.school_id = p_school_id AND sm.status = 'active'
      WHERE p.id = p_host_user_id
        AND (p.school_id = p_school_id OR sm.id IS NOT NULL)
        AND COALESCE(sm.role_key, p.role) IN ('admin', 'head_teacher')
    ) THEN
      RAISE EXCEPTION 'Selected school administrator was not found.';
    END IF;
  END IF;

  SELECT
    COALESCE(NULLIF(trim(p.full_name), ''), CASE WHEN p_recipient_role = 'teacher' THEN 'Class Teacher' ELSE 'School Admin' END),
    COALESCE(sm.role_key, p.role)::text
  INTO v_host_name, v_host_role
  FROM public.profiles p
  LEFT JOIN public.school_memberships sm
    ON sm.user_id = p.id AND sm.school_id = p_school_id AND sm.status = 'active'
  WHERE p.id = p_host_user_id
  LIMIT 1;

  IF v_host_role NOT IN ('admin', 'head_teacher', 'teacher') THEN
    v_host_role := CASE WHEN p_recipient_role = 'admin' THEN 'admin' ELSE 'teacher' END;
  END IF;

  INSERT INTO public.school_meetings (
    school_id, title, description, host_user_id, host_name, host_role,
    audience_type, class_id, student_id, target_user_id,
    call_mode, status, scheduled_for
  )
  VALUES (
    p_school_id, left(trim(p_title), 160), left(NULLIF(trim(COALESCE(p_description, '')), ''), 600),
    p_host_user_id, v_host_name, v_host_role,
    'direct_parent', v_class_id, p_student_id, v_uid,
    p_call_mode, 'scheduled', p_scheduled_for
  )
  RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_book_parent_appointment_impl(uuid, uuid, uuid, text, text, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_book_parent_appointment_impl(uuid, uuid, uuid, text, text, text, text, timestamptz) TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_book_parent_appointment(
  p_school_id uuid,
  p_student_id uuid,
  p_host_user_id uuid,
  p_recipient_role text,
  p_title text,
  p_description text,
  p_call_mode text,
  p_scheduled_for timestamptz
)
RETURNS public.school_meetings
LANGUAGE sql
SECURITY INVOKER
SET search_path = 'public', 'private', 'pg_temp'
AS $$
  SELECT private.schoolflow_book_parent_appointment_impl($1, $2, $3, $4, $5, $6, $7, $8);
$$;

REVOKE ALL ON FUNCTION public.schoolflow_book_parent_appointment(uuid, uuid, uuid, text, text, text, text, timestamptz) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_book_parent_appointment(uuid, uuid, uuid, text, text, text, text, timestamptz) TO authenticated;

-- Also allow parents to cancel their own booked scheduled appointments via RLS.
DROP POLICY IF EXISTS school_meetings_parent_cancel ON public.school_meetings;
CREATE POLICY school_meetings_parent_cancel ON public.school_meetings
  FOR UPDATE TO authenticated
  USING (
    audience_type = 'direct_parent'
    AND target_user_id = (SELECT auth.uid())
    AND status = 'scheduled'
  )
  WITH CHECK (
    audience_type = 'direct_parent'
    AND target_user_id = (SELECT auth.uid())
    AND status = 'cancelled'
  );

-- ----------------------------------------------------------------------------
-- Migration: 20261209140000_school_announcements_ticker.sql
-- ----------------------------------------------------------------------------
-- Additive Supabase Migration: School-Wide Announcement Ticker (Urgent Notifications)
-- Safe to run multiple times (idempotent).

CREATE TABLE IF NOT EXISTS public.school_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name text NOT NULL,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 2 AND 400),
  severity text NOT NULL DEFAULT 'urgent' CHECK (severity IN ('urgent', 'warning', 'info')),
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'staff', 'parents')),
  active boolean NOT NULL DEFAULT true,
  expires_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_school_announcements_school_active
  ON public.school_announcements (school_id, active, created_at DESC);

ALTER TABLE public.school_announcements ENABLE ROW LEVEL SECURITY;

-- Staff can read announcements in their school matching staff or all (Admins/Head Teachers see all)
DROP POLICY IF EXISTS school_announcements_staff_select ON public.school_announcements;
CREATE POLICY school_announcements_staff_select
  ON public.school_announcements
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.school_id = school_announcements.school_id
        AND (
          p.role IN ('admin', 'head_teacher')
          OR (school_announcements.active = true AND school_announcements.audience IN ('all', 'staff'))
        )
    )
  );

-- Linked parents can read active announcements for parents or all in their child's school
DROP POLICY IF EXISTS school_announcements_parent_select ON public.school_announcements;
CREATE POLICY school_announcements_parent_select
  ON public.school_announcements
  FOR SELECT
  TO authenticated
  USING (
    school_announcements.active = true
    AND school_announcements.audience IN ('all', 'parents')
    AND EXISTS (
      SELECT 1
      FROM public.student_guardians sg
      WHERE sg.guardian_user_id = auth.uid()
        AND sg.school_id = school_announcements.school_id
    )
  );

-- Admins and Head Teachers can create, update (archive), and delete announcements in their school
DROP POLICY IF EXISTS school_announcements_admin_insert ON public.school_announcements;
CREATE POLICY school_announcements_admin_insert
  ON public.school_announcements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.school_id = school_announcements.school_id
        AND p.role IN ('admin', 'head_teacher')
    )
  );

DROP POLICY IF EXISTS school_announcements_admin_update ON public.school_announcements;
CREATE POLICY school_announcements_admin_update
  ON public.school_announcements
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.school_id = school_announcements.school_id
        AND p.role IN ('admin', 'head_teacher')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.school_id = school_announcements.school_id
        AND p.role IN ('admin', 'head_teacher')
    )
  );

DROP POLICY IF EXISTS school_announcements_admin_delete ON public.school_announcements;
CREATE POLICY school_announcements_admin_delete
  ON public.school_announcements
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.school_id = school_announcements.school_id
        AND p.role IN ('admin', 'head_teacher')
    )
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_announcements TO authenticated;
REVOKE ALL ON public.school_announcements FROM anon;

-- ----------------------------------------------------------------------------
-- Migration: 20261209150000_school_branding_logo.sql
-- ----------------------------------------------------------------------------
-- SchoolFlow School Branding Crest / Logo (Zero-Cost Cross-Portal Sync)
-- Stores an optional compact base64 PNG/JPEG/WebP crest per school so Staff Portal,
-- Parent Portal, Public Admissions, Report Cards, and Fee Receipts display the same school logo.

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS logo_data_url text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'schools_logo_data_url_check'
      AND conrelid = 'public.schools'::regclass
  ) THEN
    ALTER TABLE public.schools
      ADD CONSTRAINT schools_logo_data_url_check
      CHECK (
        logo_data_url IS NULL
        OR (
          char_length(logo_data_url) <= 220000
          AND logo_data_url ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
        )
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.schoolflow_update_school_logo(
  p_school_id uuid,
  p_logo_data_url text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_allowed boolean := false;
  v_clean text := NULLIF(btrim(COALESCE(p_logo_data_url, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = v_uid
      AND p.school_id = p_school_id
      AND p.role IN ('admin', 'head_teacher')
  ) OR EXISTS (
    SELECT 1
    FROM public.school_memberships m
    WHERE m.user_id = v_uid
      AND m.school_id = p_school_id
      AND m.role_key IN ('admin', 'head_teacher')
      AND m.status = 'active'
  )
  INTO v_allowed;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Only school admins or head teachers can update the school logo.';
  END IF;

  IF v_clean IS NOT NULL THEN
    IF char_length(v_clean) > 220000
       OR v_clean !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' THEN
      RAISE EXCEPTION 'Logo must be a valid PNG, JPEG, or WebP image under 220 KB.';
    END IF;
  END IF;

  UPDATE public.schools
  SET logo_data_url = v_clean
  WHERE id = p_school_id;

  RETURN v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_update_school_logo(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_update_school_logo(uuid, text) TO authenticated;

-- ----------------------------------------------------------------------------
-- Migration: 20261209160000_class_management_edit_delete_dedupe.sql
-- ----------------------------------------------------------------------------
-- SchoolFlow Class Management (Edit, Delete & Duplicate Cleanup)
-- 1. Ensures school admins & head teachers can insert, update, and delete classes for their school.
-- 2. Adds atomic RPC schoolflow_delete_class(p_class_id, p_reassign_class_id) that safely moves linked
--    students/records before deleting a class (or deletes cleanly when empty).
-- 3. Adds RPC schoolflow_dedupe_school_classes(p_school_id) that merges canonical duplicate classes
--    such as "JSS 1" / "JS1" / "JS 1" or "SSS 3" / "SS3" / "SS 3".

CREATE OR REPLACE FUNCTION public.schoolflow_canonical_class_key(p_name text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v text := lower(btrim(regexp_replace(coalesce(p_name, ''), '[._/]+', ' ', 'g')));
  m text[];
BEGIN
  v := regexp_replace(v, '\s+', ' ', 'g');
  IF v = '' THEN RETURN ''; END IF;

  m := regexp_match(v, '^pre[\s-]*nursery(?:\s+([a-z0-9]+))?$');
  IF m IS NOT NULL THEN
    RETURN CASE WHEN m[1] IS NOT NULL THEN 'pre-nursery ' || m[1] ELSE 'pre-nursery' END;
  END IF;

  m := regexp_match(v, '^(?:junior\s+secondary(?:\s+school)?|j\s*s\s*s|j\s*s)\s*(\d+)\s*([a-z][a-z0-9-]*)?$');
  IF m IS NOT NULL THEN
    RETURN CASE
      WHEN m[2] IS NOT NULL AND char_length(m[2]) = 1 THEN 'js ' || m[1] || m[2]
      WHEN m[2] IS NOT NULL THEN 'js ' || m[1] || ' ' || m[2]
      ELSE 'js ' || m[1]
    END;
  END IF;

  m := regexp_match(v, '^(?:senior\s+secondary(?:\s+school)?|s\s*s\s*s|s\s*s)\s*(\d+)\s*([a-z][a-z0-9-]*)?$');
  IF m IS NOT NULL THEN
    RETURN CASE
      WHEN m[2] IS NOT NULL AND char_length(m[2]) = 1 THEN 'ss ' || m[1] || m[2]
      WHEN m[2] IS NOT NULL THEN 'ss ' || m[1] || ' ' || m[2]
      ELSE 'ss ' || m[1]
    END;
  END IF;

  m := regexp_match(v, '^(?:primary|pry)\s*(\d+)\s*([a-z][a-z0-9-]*)?$');
  IF m IS NOT NULL THEN
    RETURN CASE
      WHEN m[2] IS NOT NULL AND char_length(m[2]) = 1 THEN 'primary ' || m[1] || m[2]
      WHEN m[2] IS NOT NULL THEN 'primary ' || m[1] || ' ' || m[2]
      ELSE 'primary ' || m[1]
    END;
  END IF;

  m := regexp_match(v, '^(?:nursery|nur)\s*(\d+)\s*([a-z][a-z0-9-]*)?$');
  IF m IS NOT NULL THEN
    RETURN CASE
      WHEN m[2] IS NOT NULL AND char_length(m[2]) = 1 THEN 'nursery ' || m[1] || m[2]
      WHEN m[2] IS NOT NULL THEN 'nursery ' || m[1] || ' ' || m[2]
      ELSE 'nursery ' || m[1]
    END;
  END IF;

  RETURN regexp_replace(v, '(\d)\s+([a-z])$', '\1\2');
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'classes' AND policyname = 'classes_leadership_delete'
  ) THEN
    CREATE POLICY classes_leadership_delete
      ON public.classes
      FOR DELETE
      TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = (SELECT auth.uid())
            AND p.school_id = classes.school_id
            AND p.role IN ('admin', 'head_teacher')
        )
        OR EXISTS (
          SELECT 1 FROM public.school_memberships m
          WHERE m.user_id = (SELECT auth.uid())
            AND m.school_id = classes.school_id
            AND m.role_key IN ('admin', 'head_teacher')
            AND m.status = 'active'
        )
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.schoolflow_delete_class(
  p_class_id uuid,
  p_reassign_class_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_school_id uuid;
  v_class_name text;
  v_allowed boolean := false;
  v_student_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT school_id, name INTO v_school_id, v_class_name
  FROM public.classes
  WHERE id = p_class_id;

  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'Class not found.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid AND p.school_id = v_school_id AND p.role IN ('admin', 'head_teacher')
  ) OR EXISTS (
    SELECT 1 FROM public.school_memberships m
    WHERE m.user_id = v_uid AND m.school_id = v_school_id AND m.role_key IN ('admin', 'head_teacher') AND m.status = 'active'
  )
  INTO v_allowed;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Only school admins or head teachers can delete classes.' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_student_count
  FROM public.students
  WHERE school_id = v_school_id AND class_id = p_class_id;

  IF p_reassign_class_id IS NOT NULL THEN
    IF p_reassign_class_id = p_class_id THEN
      RAISE EXCEPTION 'Choose a different destination class for student reassignment.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.classes WHERE id = p_reassign_class_id AND school_id = v_school_id
    ) THEN
      RAISE EXCEPTION 'Destination class does not belong to this school.';
    END IF;

    UPDATE public.students
    SET class_id = p_reassign_class_id
    WHERE school_id = v_school_id AND class_id = p_class_id;

    UPDATE public.attendance_sessions
    SET class_id = p_reassign_class_id
    WHERE school_id = v_school_id AND class_id = p_class_id
      AND NOT EXISTS (
        SELECT 1 FROM public.attendance_sessions existing
        WHERE existing.school_id = v_school_id
          AND existing.class_id = p_reassign_class_id
          AND existing.attendance_date = attendance_sessions.attendance_date
      );

    IF to_regclass('public.school_meetings') IS NOT NULL THEN
      EXECUTE 'UPDATE public.school_meetings SET class_id = $1 WHERE school_id = $2 AND class_id = $3'
        USING p_reassign_class_id, v_school_id, p_class_id;
    END IF;
  ELSIF v_student_count > 0 THEN
    RAISE EXCEPTION 'This class still has % student(s). Reassign them to another class before deleting.', v_student_count;
  END IF;

  DELETE FROM public.attendance_sessions
  WHERE school_id = v_school_id AND class_id = p_class_id;

  DELETE FROM public.classes
  WHERE id = p_class_id AND school_id = v_school_id;

  RETURN jsonb_build_object(
    'deleted_class_id', p_class_id,
    'deleted_class_name', v_class_name,
    'reassigned_students', v_student_count,
    'reassigned_to', p_reassign_class_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_delete_class(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_delete_class(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_dedupe_school_classes(p_school_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_allowed boolean := false;
  v_group record;
  v_dup record;
  v_merged_count integer := 0;
  v_moved_students integer := 0;
  v_moved integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid AND p.school_id = p_school_id AND p.role IN ('admin', 'head_teacher')
  ) OR EXISTS (
    SELECT 1 FROM public.school_memberships m
    WHERE m.user_id = v_uid AND m.school_id = p_school_id AND m.role_key IN ('admin', 'head_teacher') AND m.status = 'active'
  )
  INTO v_allowed;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Only school admins or head teachers can clean up duplicate classes.' USING ERRCODE = '42501';
  END IF;

  FOR v_group IN
    WITH ranked AS (
      SELECT
        c.id,
        c.name,
        c.teacher_id,
        public.schoolflow_canonical_class_key(c.name) AS ckey,
        (SELECT count(*) FROM public.students s WHERE s.school_id = p_school_id AND s.class_id = c.id) AS student_cnt,
        row_number() OVER (
          PARTITION BY public.schoolflow_canonical_class_key(c.name)
          ORDER BY
            (SELECT count(*) FROM public.students s WHERE s.school_id = p_school_id AND s.class_id = c.id) DESC,
            (c.teacher_id IS NOT NULL) DESC,
            (c.name ~ '\s') DESC,
            c.id ASC
        ) AS rn
      FROM public.classes c
      WHERE c.school_id = p_school_id
    )
    SELECT ckey, max(id::text) FILTER (WHERE rn = 1)::uuid AS keep_id
    FROM ranked
    GROUP BY ckey
    HAVING count(*) > 1
  LOOP
    FOR v_dup IN
      SELECT id FROM public.classes
      WHERE school_id = p_school_id
        AND public.schoolflow_canonical_class_key(name) = v_group.ckey
        AND id <> v_group.keep_id
    LOOP
      UPDATE public.students
      SET class_id = v_group.keep_id
      WHERE school_id = p_school_id AND class_id = v_dup.id;
      GET DIAGNOSTICS v_moved = ROW_COUNT;
      v_moved_students := v_moved_students + v_moved;

      UPDATE public.attendance_sessions
      SET class_id = v_group.keep_id
      WHERE school_id = p_school_id AND class_id = v_dup.id
        AND NOT EXISTS (
          SELECT 1 FROM public.attendance_sessions existing
          WHERE existing.school_id = p_school_id
            AND existing.class_id = v_group.keep_id
            AND existing.attendance_date = attendance_sessions.attendance_date
        );

      IF to_regclass('public.school_meetings') IS NOT NULL THEN
        EXECUTE 'UPDATE public.school_meetings SET class_id = $1 WHERE school_id = $2 AND class_id = $3'
          USING v_group.keep_id, p_school_id, v_dup.id;
      END IF;

      DELETE FROM public.attendance_sessions
      WHERE school_id = p_school_id AND class_id = v_dup.id;

      DELETE FROM public.classes
      WHERE id = v_dup.id AND school_id = p_school_id;

      v_merged_count := v_merged_count + 1;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'removed_duplicates', v_merged_count,
    'moved_students', v_moved_students
  );
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_dedupe_school_classes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_dedupe_school_classes(uuid) TO authenticated;

-- ----------------------------------------------------------------------------
-- Migration: 20261209170000_meetings_and_announcements_rls_fallback.sql
-- ----------------------------------------------------------------------------
-- Additive migration: ensure private.schoolflow_has_school_role also honors
-- legacy active public.profiles rows so school admins, head teachers, and teachers
-- without backfilled school_memberships rows can create/start/manage live meetings
-- and announcements without hitting RLS 42501 rejections.

CREATE OR REPLACE FUNCTION private.schoolflow_has_school_role(p_school_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND (
      EXISTS (
        SELECT 1 FROM public.school_memberships sm
        WHERE sm.school_id = p_school_id
          AND sm.user_id = (SELECT auth.uid())
          AND sm.status = 'active'
          AND sm.role_key = ANY(p_roles)
      )
      OR EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND p.school_id = p_school_id
          AND p.role = ANY(p_roles)
      )
      OR (
        'admin' = ANY(p_roles)
        AND EXISTS (
          SELECT 1 FROM public.schools s
          WHERE s.id = p_school_id
            AND private.schoolflow_is_organization_admin(s.organization_id)
        )
      )
    );
$function$;

REVOKE ALL ON FUNCTION private.schoolflow_has_school_role(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_has_school_role(uuid, text[]) TO authenticated;

-- ----------------------------------------------------------------------------
-- Migration: 20261210120000_class_grade_weightings.sql
-- ----------------------------------------------------------------------------
-- Additive Migration: Per-Class Grade Weightings Configuration
-- Allows teachers (for their assigned class) and admins / head teachers (for any class)
-- to configure percentage weights for Tests, Homework, and Exams (summing strictly to 100%).
-- Parents can read weightings for their linked children's classes.

create table if not exists public.class_grade_weightings (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  tests_pct integer not null default 20 check (tests_pct >= 0 and tests_pct <= 100),
  homework_pct integer not null default 20 check (homework_pct >= 0 and homework_pct <= 100),
  exams_pct integer not null default 60 check (exams_pct >= 0 and exams_pct <= 100),
  updated_by uuid references auth.users(id) on delete set null,
  updated_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint class_grade_weightings_total_100 check (tests_pct + homework_pct + exams_pct = 100),
  constraint class_grade_weightings_school_class_unique unique (school_id, class_id)
);

create index if not exists idx_class_grade_weightings_school_class
  on public.class_grade_weightings (school_id, class_id);

alter table public.class_grade_weightings enable row level security;

drop policy if exists "school_staff_select_grade_weightings" on public.class_grade_weightings;
create policy "school_staff_select_grade_weightings"
  on public.class_grade_weightings
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_grade_weightings.school_id
    )
    or exists (
      select 1
      from public.student_guardians sg
      join public.students st on st.id = sg.student_id
      where sg.guardian_user_id = auth.uid()
        and sg.school_id = class_grade_weightings.school_id
        and st.class_id = class_grade_weightings.class_id
    )
  );

drop policy if exists "school_staff_manage_grade_weightings" on public.class_grade_weightings;
create policy "school_staff_manage_grade_weightings"
  on public.class_grade_weightings
  for all
  to authenticated
  using (
    exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_grade_weightings.school_id
        and (
          p.role in ('admin', 'head_teacher')
          or (
            p.role = 'teacher'
            and exists (
              select 1
              from public.classes c
              where c.id = class_grade_weightings.class_id
                and c.school_id = class_grade_weightings.school_id
                and c.teacher_id = auth.uid()
            )
          )
        )
    )
  )
  with check (
    exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_grade_weightings.school_id
        and (
          p.role in ('admin', 'head_teacher')
          or (
            p.role = 'teacher'
            and exists (
              select 1
              from public.classes c
              where c.id = class_grade_weightings.class_id
                and c.school_id = class_grade_weightings.school_id
                and c.teacher_id = auth.uid()
            )
          )
        )
    )
  );

grant select, insert, update, delete on public.class_grade_weightings to authenticated;

-- ----------------------------------------------------------------------------
-- Migration: 20261210130000_subjects_timetable_homework_upgrade.sql
-- ----------------------------------------------------------------------------
-- Additive Migration: Subject Catalogue, Teacher Assignments, Timetable Rooms, Homework Submissions
-- Zero destructive changes. Strict school-scoped RLS enabled on all new tables.

-- 1. Canonical School Subject Catalogue
create table if not exists public.school_subjects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name text not null check (length(trim(name)) >= 2 and length(trim(name)) <= 100),
  code text check (code is null or length(trim(code)) <= 20),
  category text not null default 'Core' check (category in ('Core', 'Science', 'Arts', 'Commercial', 'Vocational', 'Languages', 'Other')),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_school_subjects_unique_name
  on public.school_subjects (school_id, lower(trim(name)));

create index if not exists idx_school_subjects_school
  on public.school_subjects (school_id, active);

alter table public.school_subjects enable row level security;

drop policy if exists "school_members_read_subjects" on public.school_subjects;
create policy "school_members_read_subjects"
  on public.school_subjects
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.school_id = school_subjects.school_id
    )
    or exists (
      select 1 from public.student_guardians sg
      where sg.guardian_user_id = auth.uid() and sg.school_id = school_subjects.school_id
    )
  );

drop policy if exists "school_admins_manage_subjects" on public.school_subjects;
create policy "school_admins_manage_subjects"
  on public.school_subjects
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = school_subjects.school_id
        and p.role in ('admin', 'head_teacher')
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = school_subjects.school_id
        and p.role in ('admin', 'head_teacher')
    )
  );

grant select, insert, update, delete on public.school_subjects to authenticated;

-- 2. Class-to-Subject Teacher Assignments
create table if not exists public.class_subject_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid not null references public.school_subjects(id) on delete cascade,
  teacher_id uuid references auth.users(id) on delete set null,
  teacher_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint class_subject_assignments_unique unique (school_id, class_id, subject_id)
);

create index if not exists idx_class_subject_assignments_school_class
  on public.class_subject_assignments (school_id, class_id);

create index if not exists idx_class_subject_assignments_teacher
  on public.class_subject_assignments (school_id, teacher_id);

alter table public.class_subject_assignments enable row level security;

drop policy if exists "school_members_read_subject_assignments" on public.class_subject_assignments;
create policy "school_members_read_subject_assignments"
  on public.class_subject_assignments
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.school_id = class_subject_assignments.school_id
    )
    or exists (
      select 1 from public.student_guardians sg
      join public.students st on st.id = sg.student_id
      where sg.guardian_user_id = auth.uid()
        and sg.school_id = class_subject_assignments.school_id
        and st.class_id = class_subject_assignments.class_id
    )
  );

drop policy if exists "school_admins_manage_subject_assignments" on public.class_subject_assignments;
create policy "school_admins_manage_subject_assignments"
  on public.class_subject_assignments
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_subject_assignments.school_id
        and p.role in ('admin', 'head_teacher')
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_subject_assignments.school_id
        and p.role in ('admin', 'head_teacher')
    )
  );

grant select, insert, update, delete on public.class_subject_assignments to authenticated;

-- 3. Additive Timetable Room & Teacher ID columns
alter table if exists public.class_timetables
  add column if not exists room text,
  add column if not exists teacher_id uuid references auth.users(id) on delete set null;

-- 4. Homework Student Submission Tracking
create table if not exists public.homework_submissions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  homework_id uuid not null references public.class_homework(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'submitted', 'missing', 'excused')),
  score numeric(6,2) check (score is null or score >= 0),
  teacher_note text check (teacher_note is null or length(teacher_note) <= 300),
  marked_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint homework_submissions_unique unique (homework_id, student_id)
);

create index if not exists idx_homework_submissions_school_hw
  on public.homework_submissions (school_id, homework_id);

create index if not exists idx_homework_submissions_student
  on public.homework_submissions (school_id, student_id);

alter table public.homework_submissions enable row level security;

drop policy if exists "school_members_read_homework_submissions" on public.homework_submissions;
create policy "school_members_read_homework_submissions"
  on public.homework_submissions
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.school_id = homework_submissions.school_id
    )
    or exists (
      select 1 from public.student_guardians sg
      where sg.guardian_user_id = auth.uid()
        and sg.school_id = homework_submissions.school_id
        and sg.student_id = homework_submissions.student_id
    )
  );

drop policy if exists "school_staff_manage_homework_submissions" on public.homework_submissions;
create policy "school_staff_manage_homework_submissions"
  on public.homework_submissions
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = homework_submissions.school_id
        and p.role in ('admin', 'head_teacher', 'teacher')
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = homework_submissions.school_id
        and p.role in ('admin', 'head_teacher', 'teacher')
    )
  );

grant select, insert, update, delete on public.homework_submissions to authenticated;

-- ----------------------------------------------------------------------------
-- Migration: 20261210140000_announcement_reads_scales_and_reversals.sql
-- ----------------------------------------------------------------------------
-- Additive Migration: Announcement Read Acknowledgements, School Grading Scales, and Atomic Fee Payment Reversals
-- Zero destructive changes. Preserves all existing data, accounts, and RLS policies.

-- 1. Announcement Read Acknowledgements
create table if not exists public.announcement_reads (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  announcement_id uuid not null references public.school_announcements(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reader_name text,
  reader_role text,
  read_at timestamptz not null default now(),
  constraint announcement_reads_unique unique (announcement_id, user_id)
);

create index if not exists idx_announcement_reads_school_ann
  on public.announcement_reads (school_id, announcement_id);

alter table public.announcement_reads enable row level security;

drop policy if exists "school_members_read_announcement_reads" on public.announcement_reads;
create policy "school_members_read_announcement_reads"
  on public.announcement_reads
  for select
  to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = announcement_reads.school_id
        and p.role in ('admin', 'head_teacher')
    )
  );

drop policy if exists "school_members_insert_own_announcement_read" on public.announcement_reads;
create policy "school_members_insert_own_announcement_read"
  on public.announcement_reads
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and (
      exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.school_id = announcement_reads.school_id
      )
      or exists (
        select 1 from public.student_guardians sg
        where sg.guardian_user_id = auth.uid() and sg.school_id = announcement_reads.school_id
      )
    )
  );

grant select, insert on public.announcement_reads to authenticated;

-- 2. School-Configurable Grading Scales (A-F or WAEC A1-F9)
create table if not exists public.school_grading_scales (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  scale_name text not null default 'Nigerian Standard (A-F)',
  bands_json jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  constraint school_grading_scales_school_unique unique (school_id)
);

alter table public.school_grading_scales enable row level security;

drop policy if exists "school_members_read_grading_scales" on public.school_grading_scales;
create policy "school_members_read_grading_scales"
  on public.school_grading_scales
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.school_id = school_grading_scales.school_id
    )
    or exists (
      select 1 from public.student_guardians sg
      where sg.guardian_user_id = auth.uid() and sg.school_id = school_grading_scales.school_id
    )
  );

drop policy if exists "school_admins_manage_grading_scales" on public.school_grading_scales;
create policy "school_admins_manage_grading_scales"
  on public.school_grading_scales
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = school_grading_scales.school_id
        and p.role in ('admin', 'head_teacher')
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = school_grading_scales.school_id
        and p.role in ('admin', 'head_teacher')
    )
  );

grant select, insert, update, delete on public.school_grading_scales to authenticated;

-- 3. Immutable Fee Payment Reversal Columns + Admin-Only Atomic Reversal RPC
alter table if exists public.school_fee_payments
  add column if not exists is_reversed boolean not null default false,
  add column if not exists reversed_at timestamptz,
  add column if not exists reversed_by uuid references auth.users(id) on delete set null,
  add column if not exists reversal_reason text;

create or replace function public.schoolflow_reverse_fee_payment(
  p_payment_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $function$
declare
  v_school_id uuid;
  v_role text;
  v_reason text;
  v_payment record;
  v_record record;
  v_new_paid numeric(14,2);
  v_new_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  v_school_id := public.schoolflow_my_school_id();
  v_role := public.schoolflow_my_role();

  if v_school_id is null or v_role <> 'admin' then
    raise exception 'Only the School Administrator can reverse recorded fee payments';
  end if;

  v_reason := trim(coalesce(p_reason, ''));
  if length(v_reason) < 10 or length(v_reason) > 300 then
    raise exception 'Provide a clear audit reason (10 to 300 characters) for this payment reversal';
  end if;

  select *
    into v_payment
  from public.school_fee_payments
  where id = p_payment_id
    and school_id = v_school_id
  for update;

  if not found then
    raise exception 'Fee payment record not found in your school';
  end if;

  if coalesce(v_payment.is_reversed, false) then
    raise exception 'This fee payment has already been reversed';
  end if;

  select *
    into v_record
  from public.school_fee_records
  where id = v_payment.fee_record_id
    and school_id = v_school_id
  for update;

  if not found then
    raise exception 'Linked fee bill record not found';
  end if;

  v_new_paid := greatest(0, coalesce(v_record.amount_paid, 0) - coalesce(v_payment.amount, 0));
  v_new_status := case
    when v_new_paid <= 0 then 'unpaid'
    when v_new_paid >= coalesce(v_record.amount_due, 0) then 'paid'
    else 'part_payment'
  end;

  update public.school_fee_payments
     set is_reversed = true,
         reversed_at = now(),
         reversed_by = auth.uid(),
         reversal_reason = v_reason
   where id = v_payment.id;

  update public.school_fee_records
     set amount_paid = v_new_paid,
         payment_status = v_new_status,
         updated_at = now()
   where id = v_record.id;

  -- Record immutable entry in finance audit log when available
  begin
    insert into public.school_finance_audit_log
      (school_id, actor_id, entity_type, entity_id, action, summary, metadata)
    values (
      v_school_id,
      auth.uid(),
      'fee_payment',
      v_payment.id,
      'payment_reversed',
      'Reversed fee payment of ' || coalesce(v_payment.amount, 0)::text || ' — Reason: ' || v_reason,
      jsonb_build_object(
        'fee_record_id', v_record.id,
        'student_id', v_record.student_id,
        'amount_reversed', v_payment.amount,
        'previous_amount_paid', v_record.amount_paid,
        'new_amount_paid', v_new_paid,
        'payment_method', v_payment.payment_method,
        'reference', v_payment.reference,
        'reason', v_reason
      )
    );
  exception when undefined_table or undefined_column then
    null;
  end;

  return jsonb_build_object(
    'payment_id', v_payment.id,
    'fee_record_id', v_record.id,
    'amount_reversed', v_payment.amount,
    'new_amount_paid', v_new_paid,
    'new_payment_status', v_new_status,
    'reversed_at', now(),
    'reversal_reason', v_reason
  );
end;
$function$;

revoke all on function public.schoolflow_reverse_fee_payment(uuid, text) from public;
revoke all on function public.schoolflow_reverse_fee_payment(uuid, text) from anon;
grant execute on function public.schoolflow_reverse_fee_payment(uuid, text) to authenticated;

-- ----------------------------------------------------------------------------
-- Migration: 20261210150000_multi_child_parent_guardians.sql
-- ----------------------------------------------------------------------------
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

COMMIT;

-- Immediately refresh PostgREST schema cache so new tables and columns are live.
NOTIFY pgrst, 'reload schema';
