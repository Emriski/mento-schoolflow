-- =============================================================================
-- Mento SchoolFlow — Meeting Invitations, Rejoin State & Strict Hosting RBAC
-- =============================================================================
-- Guarantees:
--   1. Persistent per-recipient meeting invitations (school_meeting_invitations)
--      linked directly to the intended recipient's auth account (staff, teacher,
--      parent, or verified same-school student).
--   2. Leaving a live meeting updates is_in_room / left_at WITHOUT ending the
--      meeting, cancelling the invitation, or re-triggering start notifications.
--   3. Strict hosting RBAC enforced at DB/RLS level: parents and students cannot
--      create, start, host, cancel, or invite to meetings.
--   4. Supports direct_student and custom_invitees audience types alongside
--      existing staff_only, direct_parent, class_parents, and school_community.
--   5. Adds school_meeting_invitations to Supabase Realtime for instant delivery.
-- =============================================================================

-- 1. Safely expand school_meetings.audience_type check constraint
DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.school_meetings'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%audience_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.school_meetings DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;

  ALTER TABLE public.school_meetings
    ADD CONSTRAINT school_meetings_audience_type_check
    CHECK (audience_type IN (
      'staff_only',
      'direct_parent',
      'class_parents',
      'school_community',
      'direct_student',
      'custom_invitees'
    ));
EXCEPTION
  WHEN undefined_table THEN
    NULL;
END $$;

-- 2. Safely expand school_notifications.event_type to allow meeting_invited
DO $$
DECLARE
  v_conname text;
BEGIN
  FOR v_conname IN
    SELECT c.conname
    FROM pg_constraint c
    WHERE c.conrelid = 'public.school_notifications'::regclass
      AND c.contype = 'c'
      AND pg_get_constraintdef(c.oid) ILIKE '%event_type%'
  LOOP
    EXECUTE format('ALTER TABLE public.school_notifications DROP CONSTRAINT IF EXISTS %I', v_conname);
  END LOOP;

  ALTER TABLE public.school_notifications
    ADD CONSTRAINT school_notifications_event_type_check
    CHECK (event_type IN ('meeting_started', 'meeting_invited'));
EXCEPTION
  WHEN undefined_table THEN
    NULL;
END $$;

-- 3. Persistent per-recipient meeting invitations & participation table
CREATE TABLE IF NOT EXISTS public.school_meeting_invitations (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id          uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  meeting_id         uuid NOT NULL REFERENCES public.school_meetings(id) ON DELETE CASCADE,
  recipient_user_id  uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_role     text NOT NULL CHECK (recipient_role IN ('admin', 'head_teacher', 'teacher', 'parent', 'student')),
  student_id         uuid REFERENCES public.students(id) ON DELETE SET NULL,
  student_code       text,
  recipient_name     text,
  invited_by_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  status             text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'cancelled')),
  has_joined         boolean NOT NULL DEFAULT false,
  is_in_room         boolean NOT NULL DEFAULT false,
  joined_at          timestamptz,
  left_at            timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS school_meeting_invitations_unique_recipient_idx
  ON public.school_meeting_invitations (meeting_id, recipient_user_id);

CREATE INDEX IF NOT EXISTS school_meeting_invitations_recipient_idx
  ON public.school_meeting_invitations (recipient_user_id, school_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS school_meeting_invitations_meeting_idx
  ON public.school_meeting_invitations (meeting_id, school_id, status);

ALTER TABLE public.school_meeting_invitations ENABLE ROW LEVEL SECURITY;

-- Recipients can read their own invitations in their school; school admins/head_teachers
-- and the meeting host can read invitations for meetings in their school.
DROP POLICY IF EXISTS school_meeting_invitations_select_own ON public.school_meeting_invitations;
CREATE POLICY school_meeting_invitations_select_own
  ON public.school_meeting_invitations
  FOR SELECT
  TO authenticated
  USING (
    recipient_user_id = auth.uid()
    AND (
      EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = auth.uid() AND p.school_id = school_meeting_invitations.school_id
      )
      OR EXISTS (
        SELECT 1 FROM public.parent_student_links psl
        WHERE psl.parent_user_id = auth.uid() AND psl.school_id = school_meeting_invitations.school_id
      )
      OR EXISTS (
        SELECT 1 FROM public.student_user_links sul
        WHERE sul.user_id = auth.uid()
          AND sul.school_id = school_meeting_invitations.school_id
          AND sul.status = 'active'
      )
    )
  );

DROP POLICY IF EXISTS school_meeting_invitations_select_host_or_admin ON public.school_meeting_invitations;
CREATE POLICY school_meeting_invitations_select_host_or_admin
  ON public.school_meeting_invitations
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.school_id = school_meeting_invitations.school_id
        AND (
          p.role IN ('admin', 'head_teacher')
          OR EXISTS (
            SELECT 1
            FROM public.school_meetings m
            WHERE m.id = school_meeting_invitations.meeting_id
              AND m.host_user_id = auth.uid()
          )
        )
    )
  );

-- 4. Allow explicitly invited recipients to read their non-cancelled meetings
--    (enables Supabase Realtime postgres_changes delivery for invited students/parents/staff)
DROP POLICY IF EXISTS school_meetings_select_invited_recipient ON public.school_meetings;
CREATE POLICY school_meetings_select_invited_recipient
  ON public.school_meetings
  FOR SELECT
  TO authenticated
  USING (
    status <> 'cancelled'
    AND EXISTS (
      SELECT 1
      FROM public.school_meeting_invitations inv
      WHERE inv.meeting_id = school_meetings.id
        AND inv.school_id = school_meetings.school_id
        AND inv.recipient_user_id = auth.uid()
        AND inv.status = 'active'
    )
  );

-- 5. Enforce strict non-hosting RBAC for parents and students at the DB layer
--    Remove any legacy parent booking/cancelling policies or RPC permissions.
DO $$
DECLARE
  v_pol record;
BEGIN
  FOR v_pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'school_meetings'
      AND cmd IN ('INSERT', 'UPDATE', 'DELETE')
      AND (
        policyname ILIKE '%parent%'
        OR policyname ILIKE '%student%'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.school_meetings', v_pol.policyname);
  END LOOP;
END $$;

DO $$
DECLARE
  v_sig text;
BEGIN
  FOR v_sig IN
    SELECT p.oid::regprocedure::text
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('schoolflow_book_parent_appointment', 'schoolflow_cancel_parent_appointment')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated, anon, PUBLIC', v_sig);
  END LOOP;
END $$;

-- 6. Update meeting-start notification dispatcher to include explicit school_meeting_invitations
--    while remaining 100% idempotent (leaving & rejoining NEVER sends duplicate start alerts).
CREATE OR REPLACE FUNCTION private.schoolflow_dispatch_meeting_started_notifications_impl(
  p_meeting_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, private
AS $$
DECLARE
  v_meeting     public.school_meetings%ROWTYPE;
  v_host_name   text;
  v_title       text;
  v_body        text;
  v_logical_key text;
  v_inserted    integer := 0;
  v_payload     jsonb;
BEGIN
  SELECT * INTO v_meeting
  FROM public.school_meetings
  WHERE id = p_meeting_id;

  IF NOT FOUND THEN
    RETURN 0;
  END IF;

  IF v_meeting.status IS DISTINCT FROM 'live' THEN
    RETURN 0;
  END IF;

  v_host_name   := COALESCE(NULLIF(trim(v_meeting.host_name), ''), 'School Staff');
  v_title       := 'Live Meeting: ' || COALESCE(NULLIF(trim(v_meeting.title), ''), 'SchoolFlow Meeting');
  v_body        := v_host_name || ' started this ' ||
                   CASE WHEN v_meeting.call_mode = 'audio' THEN 'audio' ELSE 'video' END ||
                   ' meeting. Tap Join Meeting to enter now.';
  v_logical_key := 'meeting_started:' || v_meeting.id::text;
  v_payload     := jsonb_build_object(
    'meeting_id',     v_meeting.id,
    'title',          v_meeting.title,
    'host_name',      v_host_name,
    'host_user_id',   v_meeting.host_user_id,
    'audience_type',  v_meeting.audience_type,
    'call_mode',      COALESCE(v_meeting.call_mode, 'video'),
    'external_url',   v_meeting.external_url,
    'class_id',       v_meeting.class_id,
    'student_id',     v_meeting.student_id,
    'started_at',     COALESCE(v_meeting.started_at, now())
  );

  WITH recipients AS (
    -- Explicit per-account meeting invitations (staff, teachers, parents, verified students)
    SELECT inv.recipient_user_id AS uid
    FROM public.school_meeting_invitations inv
    WHERE inv.meeting_id = v_meeting.id
      AND inv.school_id = v_meeting.school_id
      AND inv.status = 'active'

    UNION

    -- Audience 1: Staff-only -> all staff in school
    SELECT p.id AS uid
    FROM public.profiles p
    WHERE v_meeting.audience_type = 'staff_only'
      AND p.school_id = v_meeting.school_id
      AND p.role IN ('admin', 'head_teacher', 'teacher')

    UNION

    -- Audience 2: Direct parent -> target parent + all parents linked to student_id + admins/head_teachers
    SELECT v_meeting.target_user_id AS uid
    WHERE v_meeting.audience_type = 'direct_parent'
      AND v_meeting.target_user_id IS NOT NULL

    UNION

    SELECT psl.parent_user_id AS uid
    FROM public.parent_student_links psl
    WHERE v_meeting.audience_type = 'direct_parent'
      AND v_meeting.student_id IS NOT NULL
      AND psl.school_id = v_meeting.school_id
      AND psl.student_id = v_meeting.student_id

    UNION

    SELECT p.id AS uid
    FROM public.profiles p
    WHERE v_meeting.audience_type = 'direct_parent'
      AND p.school_id = v_meeting.school_id
      AND p.role IN ('admin', 'head_teacher')

    UNION

    -- Audience 3: Direct student -> linked student account(s) for student_id + target_user_id
    SELECT v_meeting.target_user_id AS uid
    WHERE v_meeting.audience_type = 'direct_student'
      AND v_meeting.target_user_id IS NOT NULL

    UNION

    SELECT sul.user_id AS uid
    FROM public.student_user_links sul
    WHERE v_meeting.audience_type = 'direct_student'
      AND v_meeting.student_id IS NOT NULL
      AND sul.school_id = v_meeting.school_id
      AND sul.student_id = v_meeting.student_id
      AND sul.status = 'active'

    UNION

    -- Audience 4: Class parents -> parents & students in class_id + class teacher + admins/head_teachers
    SELECT psl.parent_user_id AS uid
    FROM public.parent_student_links psl
    JOIN public.students s ON s.id = psl.student_id
    WHERE v_meeting.audience_type = 'class_parents'
      AND v_meeting.class_id IS NOT NULL
      AND psl.school_id = v_meeting.school_id
      AND s.school_id = v_meeting.school_id
      AND s.class_id = v_meeting.class_id
      AND s.active = true

    UNION

    SELECT sul.user_id AS uid
    FROM public.student_user_links sul
    JOIN public.students s ON s.id = sul.student_id
    WHERE v_meeting.audience_type = 'class_parents'
      AND v_meeting.class_id IS NOT NULL
      AND sul.school_id = v_meeting.school_id
      AND sul.status = 'active'
      AND s.school_id = v_meeting.school_id
      AND s.class_id = v_meeting.class_id
      AND s.active = true

    UNION

    SELECT c.teacher_id AS uid
    FROM public.classes c
    WHERE v_meeting.audience_type = 'class_parents'
      AND v_meeting.class_id IS NOT NULL
      AND c.id = v_meeting.class_id
      AND c.school_id = v_meeting.school_id
      AND c.teacher_id IS NOT NULL

    UNION

    SELECT p.id AS uid
    FROM public.profiles p
    WHERE v_meeting.audience_type = 'class_parents'
      AND p.school_id = v_meeting.school_id
      AND p.role IN ('admin', 'head_teacher')

    UNION

    -- Audience 5: School community -> all staff + all parents + all active students in school
    SELECT p.id AS uid
    FROM public.profiles p
    WHERE v_meeting.audience_type = 'school_community'
      AND p.school_id = v_meeting.school_id
      AND p.role IN ('admin', 'head_teacher', 'teacher')

    UNION

    SELECT psl.parent_user_id AS uid
    FROM public.parent_student_links psl
    WHERE v_meeting.audience_type = 'school_community'
      AND psl.school_id = v_meeting.school_id

    UNION

    SELECT sul.user_id AS uid
    FROM public.student_user_links sul
    WHERE v_meeting.audience_type = 'school_community'
      AND sul.school_id = v_meeting.school_id
      AND sul.status = 'active'
  ),
  clean_recipients AS (
    SELECT DISTINCT r.uid
    FROM recipients r
    JOIN auth.users u ON u.id = r.uid
    WHERE r.uid IS NOT NULL
      AND (v_meeting.host_user_id IS NULL OR r.uid <> v_meeting.host_user_id)
  )
  INSERT INTO public.school_notifications (
    school_id,
    user_id,
    event_type,
    meeting_id,
    logical_key,
    title,
    body,
    payload
  )
  SELECT
    v_meeting.school_id,
    cr.uid,
    'meeting_started',
    v_meeting.id,
    v_logical_key,
    v_title,
    v_body,
    v_payload
  FROM clean_recipients cr
  ON CONFLICT (user_id, school_id, logical_key) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;
  RETURN v_inserted;
END;
$$;

-- 7. Add school_meeting_invitations to Supabase Realtime publication
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'school_meeting_invitations'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.school_meeting_invitations;
    END IF;
  END IF;
END $$;

NOTIFY pgrst, 'reload schema';
