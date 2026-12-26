-- Mento SchoolFlow: Persistent Real-Time Meeting-Start Notifications
-- 1. Creates public.school_notifications with strict school/recipient RLS and idempotency unique key.
-- 2. Adds SECURITY DEFINER RPC schoolflow_dispatch_meeting_started_notifications(p_meeting_id) so
--    notifications are created server-side atomically and idempotently (works with or without service_role).
-- 3. Extends public.school_meetings SELECT RLS so eligible students can read school_community and
--    their own class's virtual classroom meetings.
-- 4. Adds public.school_notifications and public.school_meetings to supabase_realtime publication.

BEGIN;

CREATE TABLE IF NOT EXISTS public.school_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL CHECK (event_type IN ('meeting_started')),
  entity_type text NOT NULL DEFAULT 'school_meeting' CHECK (entity_type IN ('school_meeting')),
  entity_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 600),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  dismissed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Idempotency guarantee: at most one notification per (school, recipient, event_type, entity_id)
CREATE UNIQUE INDEX IF NOT EXISTS idx_school_notifications_unique_delivery
  ON public.school_notifications (school_id, recipient_user_id, event_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_school_notifications_recipient_recent
  ON public.school_notifications (recipient_user_id, school_id, created_at DESC)
  WHERE dismissed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_school_notifications_entity
  ON public.school_notifications (school_id, entity_type, entity_id);

ALTER TABLE public.school_notifications ENABLE ROW LEVEL SECURITY;

-- Helper: verify caller has an active relationship with p_school_id (staff, guardian, or linked student)
CREATE OR REPLACE FUNCTION private.schoolflow_user_belongs_to_school(p_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND (
      private.schoolflow_has_school_role(p_school_id, ARRAY['admin', 'head_teacher', 'teacher'])
      OR EXISTS (
        SELECT 1 FROM public.student_guardians g
        WHERE g.school_id = p_school_id
          AND g.guardian_user_id = (SELECT auth.uid())
      )
      OR EXISTS (
        SELECT 1 FROM public.student_user_links l
        WHERE l.school_id = p_school_id
          AND l.user_id = (SELECT auth.uid())
          AND l.status = 'active'
      )
    );
$$;

REVOKE ALL ON FUNCTION private.schoolflow_user_belongs_to_school(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_user_belongs_to_school(uuid) TO authenticated;

-- Strict SELECT: users can ONLY read their own notifications inside schools they belong to
DROP POLICY IF EXISTS school_notifications_read_own ON public.school_notifications;
CREATE POLICY school_notifications_read_own ON public.school_notifications
  FOR SELECT TO authenticated
  USING (
    recipient_user_id = (SELECT auth.uid())
    AND private.schoolflow_user_belongs_to_school(school_id)
  );

-- Strict UPDATE: users can ONLY mark/dismiss their own notifications; immutable fields protected by trigger below
DROP POLICY IF EXISTS school_notifications_update_own ON public.school_notifications;
CREATE POLICY school_notifications_update_own ON public.school_notifications
  FOR UPDATE TO authenticated
  USING (
    recipient_user_id = (SELECT auth.uid())
    AND private.schoolflow_user_belongs_to_school(school_id)
  )
  WITH CHECK (
    recipient_user_id = (SELECT auth.uid())
    AND private.schoolflow_user_belongs_to_school(school_id)
  );

-- Guard trigger so authenticated users updating read/dismiss state cannot tamper with immutable notification fields
CREATE OR REPLACE FUNCTION private.schoolflow_guard_notification_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (SELECT auth.role()) = 'authenticated' THEN
    IF NEW.school_id IS DISTINCT FROM OLD.school_id
       OR NEW.recipient_user_id IS DISTINCT FROM OLD.recipient_user_id
       OR NEW.event_type IS DISTINCT FROM OLD.event_type
       OR NEW.entity_type IS DISTINCT FROM OLD.entity_type
       OR NEW.entity_id IS DISTINCT FROM OLD.entity_id
       OR NEW.title IS DISTINCT FROM OLD.title
       OR NEW.body IS DISTINCT FROM OLD.body
       OR NEW.metadata IS DISTINCT FROM OLD.metadata
       OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Only read and dismissed fields can be updated on notifications.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_school_notifications_guard_update ON public.school_notifications;
CREATE TRIGGER trg_school_notifications_guard_update
  BEFORE UPDATE ON public.school_notifications
  FOR EACH ROW
  EXECUTE FUNCTION private.schoolflow_guard_notification_update();

-- Never allow direct client INSERT or DELETE from authenticated/anon roles
REVOKE ALL ON public.school_notifications FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.school_notifications TO authenticated;
GRANT ALL ON public.school_notifications TO service_role;

-- Server-authoritative fan-out RPC: resolves eligible recipients inside the meeting's school
-- and inserts idempotent persistent notifications (safe when called via user JWT or service_role).
CREATE OR REPLACE FUNCTION private.schoolflow_dispatch_meeting_started_notifications_impl(
  p_meeting_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_role text := (SELECT auth.role());
  v_meeting public.school_meetings%ROWTYPE;
  v_inserted integer := 0;
  v_title text;
  v_body text;
  v_meta jsonb;
BEGIN
  IF p_meeting_id IS NULL THEN
    RAISE EXCEPTION 'Meeting ID is required.';
  END IF;

  SELECT * INTO v_meeting
  FROM public.school_meetings
  WHERE id = p_meeting_id
  LIMIT 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Meeting not found.';
  END IF;

  IF v_meeting.status <> 'live' THEN
    RETURN 0;
  END IF;

  -- Authorization check when called by an authenticated user (service_role bypasses)
  IF v_role <> 'service_role' THEN
    IF v_uid IS NULL THEN
      RAISE EXCEPTION 'Authentication required.';
    END IF;
    IF NOT (
      private.schoolflow_has_school_role(v_meeting.school_id, ARRAY['admin', 'head_teacher'])
      OR (
        private.schoolflow_has_school_role(v_meeting.school_id, ARRAY['teacher'])
        AND v_meeting.host_user_id = v_uid
      )
    ) THEN
      RAISE EXCEPTION 'Not authorized to dispatch notifications for this meeting.';
    END IF;
  END IF;

  v_title := left('Meeting started: ' || COALESCE(NULLIF(trim(v_meeting.title), ''), 'SchoolFlow Meeting'), 200);
  v_body := left(
    COALESCE(NULLIF(trim(v_meeting.host_name), ''), 'School Staff') ||
    ' started a live ' ||
    CASE WHEN v_meeting.call_mode = 'audio' THEN 'audio' ELSE 'video' END ||
    ' meeting. Tap Join Meeting to enter now.',
    600
  );
  v_meta := jsonb_build_object(
    'meetingId', v_meeting.id,
    'meetingTitle', v_meeting.title,
    'hostUserId', v_meeting.host_user_id,
    'hostName', COALESCE(v_meeting.host_name, 'School Staff'),
    'hostRole', v_meeting.host_role,
    'audienceType', v_meeting.audience_type,
    'classId', v_meeting.class_id,
    'studentId', v_meeting.student_id,
    'targetUserId', v_meeting.target_user_id,
    'callMode', v_meeting.call_mode,
    'externalUrl', v_meeting.external_url,
    'startedAt', COALESCE(v_meeting.started_at, now())
  );

  WITH school_staff AS (
    SELECT DISTINCT uid, role_key FROM (
      SELECT sm.user_id AS uid, sm.role_key::text AS role_key
      FROM public.school_memberships sm
      WHERE sm.school_id = v_meeting.school_id
        AND sm.status = 'active'
        AND sm.role_key IN ('admin', 'head_teacher', 'teacher')
      UNION ALL
      SELECT p.id AS uid, p.role::text AS role_key
      FROM public.profiles p
      WHERE p.school_id = v_meeting.school_id
        AND p.role IN ('admin', 'head_teacher', 'teacher')
    ) s
  ),
  eligible_recipients AS (
    -- 1. staff_only
    SELECT ss.uid AS recipient_user_id
    FROM school_staff ss
    WHERE v_meeting.audience_type = 'staff_only'
      AND (v_meeting.target_user_id IS NULL OR ss.uid = v_meeting.target_user_id)

    UNION

    -- 2. school_community: all active staff, linked parents, and active linked students in the school
    SELECT ss.uid AS recipient_user_id
    FROM school_staff ss
    WHERE v_meeting.audience_type = 'school_community'
    UNION
    SELECT g.guardian_user_id AS recipient_user_id
    FROM public.student_guardians g
    WHERE v_meeting.audience_type = 'school_community'
      AND g.school_id = v_meeting.school_id
      AND g.guardian_user_id IS NOT NULL
    UNION
    SELECT l.user_id AS recipient_user_id
    FROM public.student_user_links l
    JOIN public.students st ON st.id = l.student_id AND st.school_id = l.school_id AND st.active = true
    WHERE v_meeting.audience_type = 'school_community'
      AND l.school_id = v_meeting.school_id
      AND l.status = 'active'

    UNION

    -- 3. class_parents: leadership, class homeroom/subject teachers, parents of active students in class, and active linked students in class
    SELECT ss.uid AS recipient_user_id
    FROM school_staff ss
    WHERE v_meeting.audience_type = 'class_parents'
      AND v_meeting.class_id IS NOT NULL
      AND ss.role_key IN ('admin', 'head_teacher')
    UNION
    SELECT c.teacher_id AS recipient_user_id
    FROM public.classes c
    WHERE v_meeting.audience_type = 'class_parents'
      AND v_meeting.class_id IS NOT NULL
      AND c.id = v_meeting.class_id
      AND c.school_id = v_meeting.school_id
      AND c.teacher_id IS NOT NULL
    UNION
    SELECT csa.teacher_id AS recipient_user_id
    FROM public.class_subject_assignments csa
    WHERE v_meeting.audience_type = 'class_parents'
      AND v_meeting.class_id IS NOT NULL
      AND csa.class_id = v_meeting.class_id
      AND csa.school_id = v_meeting.school_id
      AND csa.teacher_id IS NOT NULL
    UNION
    SELECT g.guardian_user_id AS recipient_user_id
    FROM public.student_guardians g
    JOIN public.students st ON st.id = g.student_id AND st.school_id = g.school_id
    WHERE v_meeting.audience_type = 'class_parents'
      AND v_meeting.class_id IS NOT NULL
      AND g.school_id = v_meeting.school_id
      AND st.class_id = v_meeting.class_id
      AND st.active = true
      AND g.guardian_user_id IS NOT NULL
    UNION
    SELECT l.user_id AS recipient_user_id
    FROM public.student_user_links l
    JOIN public.students st ON st.id = l.student_id AND st.school_id = l.school_id
    WHERE v_meeting.audience_type = 'class_parents'
      AND v_meeting.class_id IS NOT NULL
      AND l.school_id = v_meeting.school_id
      AND st.class_id = v_meeting.class_id
      AND st.active = true
      AND l.status = 'active'

    UNION

    -- 4. direct_parent: targeted parent / guardians of target student + host/class teacher (never unrelated users)
    SELECT v_meeting.target_user_id AS recipient_user_id
    WHERE v_meeting.audience_type = 'direct_parent'
      AND v_meeting.target_user_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.student_guardians g
        WHERE g.school_id = v_meeting.school_id
          AND g.guardian_user_id = v_meeting.target_user_id
      )
    UNION
    SELECT g.guardian_user_id AS recipient_user_id
    FROM public.student_guardians g
    WHERE v_meeting.audience_type = 'direct_parent'
      AND v_meeting.student_id IS NOT NULL
      AND g.school_id = v_meeting.school_id
      AND g.student_id = v_meeting.student_id
      AND g.guardian_user_id IS NOT NULL
    UNION
    SELECT v_meeting.host_user_id AS recipient_user_id
    WHERE v_meeting.audience_type = 'direct_parent'
      AND v_meeting.host_user_id IS NOT NULL
  ),
  inserted_rows AS (
    INSERT INTO public.school_notifications (
      school_id,
      recipient_user_id,
      event_type,
      entity_type,
      entity_id,
      title,
      body,
      metadata
    )
    SELECT DISTINCT
      v_meeting.school_id,
      er.recipient_user_id,
      'meeting_started',
      'school_meeting',
      v_meeting.id,
      v_title,
      v_body,
      v_meta
    FROM eligible_recipients er
    WHERE er.recipient_user_id IS NOT NULL
      AND (v_uid IS NULL OR er.recipient_user_id <> v_uid)
    ON CONFLICT (school_id, recipient_user_id, event_type, entity_id) DO NOTHING
    RETURNING id
  )
  SELECT count(*)::integer INTO v_inserted FROM inserted_rows;

  RETURN v_inserted;
END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_dispatch_meeting_started_notifications_impl(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_dispatch_meeting_started_notifications_impl(uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.schoolflow_dispatch_meeting_started_notifications(p_meeting_id uuid)
RETURNS integer
LANGUAGE sql
SECURITY INVOKER
SET search_path = 'public', 'private', 'pg_temp'
AS $$
  SELECT private.schoolflow_dispatch_meeting_started_notifications_impl($1);
$$;

REVOKE ALL ON FUNCTION public.schoolflow_dispatch_meeting_started_notifications(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_dispatch_meeting_started_notifications(uuid) TO authenticated, service_role;

-- Extend public.school_meetings SELECT RLS so active linked students can read eligible meetings
DROP POLICY IF EXISTS school_meetings_student_read ON public.school_meetings;
CREATE POLICY school_meetings_student_read ON public.school_meetings
  FOR SELECT TO authenticated
  USING (
    status <> 'cancelled'
    AND (
      (
        audience_type = 'school_community'
        AND EXISTS (
          SELECT 1
          FROM public.student_user_links l
          JOIN public.students st ON st.id = l.student_id AND st.school_id = l.school_id
          WHERE l.user_id = (SELECT auth.uid())
            AND l.school_id = school_meetings.school_id
            AND l.status = 'active'
            AND st.active = true
        )
      )
      OR (
        audience_type = 'class_parents'
        AND class_id IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.student_user_links l
          JOIN public.students st ON st.id = l.student_id AND st.school_id = l.school_id
          WHERE l.user_id = (SELECT auth.uid())
            AND l.school_id = school_meetings.school_id
            AND l.status = 'active'
            AND st.active = true
            AND st.class_id = school_meetings.class_id
        )
      )
    )
  );

-- Enable Supabase Realtime postgres_changes delivery for notifications and meetings
DO $$
BEGIN
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.school_notifications;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
  END;
  BEGIN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.school_meetings;
  EXCEPTION
    WHEN duplicate_object THEN NULL;
    WHEN undefined_object THEN NULL;
  END;
END
$$;

COMMIT;
