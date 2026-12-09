-- Additive migration: Allow linked parents to book & cancel 1-on-1 video/audio appointments
-- strictly with their child's assigned class teacher or their school administrator.

BEGIN;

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

COMMIT;
