-- Mento SchoolFlow: SchoolFlow Notifications Centre Upgrade (Additive Migration)
-- 1. Extends public.school_notifications to support all core school event types:
--    assignment, exam_reminder, attendance, fee_reminder, announcement, message,
--    timetable_change, calendar_event, and existing meeting_started.
-- 2. Adds additive columns (category, priority, action_tab) and recipient unread indexes.
-- 3. Creates public.school_notification_preferences with strict per-user + school RLS.
-- 4. Preserves all existing notifications, RLS policies, and realtime publications.
-- Do NOT apply directly to production until staging verification is complete.

BEGIN;

CREATE SCHEMA IF NOT EXISTS private;

-- Ensure base public.school_notifications table exists if 20261226100000 has not been applied yet
CREATE TABLE IF NOT EXISTS public.school_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  recipient_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  entity_type text NOT NULL DEFAULT 'school_meeting',
  entity_id uuid NOT NULL,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 200),
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 1 AND 600),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  dismissed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_school_notifications_unique_delivery
  ON public.school_notifications (school_id, recipient_user_id, event_type, entity_id);

CREATE INDEX IF NOT EXISTS idx_school_notifications_recipient_recent
  ON public.school_notifications (recipient_user_id, school_id, created_at DESC)
  WHERE dismissed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_school_notifications_entity
  ON public.school_notifications (school_id, entity_type, entity_id);

ALTER TABLE public.school_notifications ENABLE ROW LEVEL SECURITY;

-- Ensure private.schoolflow_user_belongs_to_school exists and honors all active staff roles,
-- organization admins, linked guardians, and active linked students
CREATE OR REPLACE FUNCTION private.schoolflow_user_belongs_to_school(p_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND (
      private.schoolflow_has_school_role(
        p_school_id,
        ARRAY['admin', 'head_teacher', 'teacher', 'bursar', 'finance', 'security', 'front_desk', 'staff']
      )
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
GRANT EXECUTE ON FUNCTION private.schoolflow_user_belongs_to_school(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS school_notifications_read_own ON public.school_notifications;
CREATE POLICY school_notifications_read_own ON public.school_notifications
  FOR SELECT TO authenticated
  USING (
    recipient_user_id = (SELECT auth.uid())
    AND private.schoolflow_user_belongs_to_school(school_id)
  );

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

REVOKE ALL ON public.school_notifications FROM PUBLIC, anon;
GRANT SELECT, UPDATE ON public.school_notifications TO authenticated;
GRANT ALL ON public.school_notifications TO service_role;

-- Drop legacy/existing CHECK constraints on event_type, entity_type, and priority (idempotent on re-run)
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.school_notifications'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%event_type%'
        OR pg_get_constraintdef(oid) ILIKE '%entity_type%'
        OR pg_get_constraintdef(oid) ILIKE '%priority%'
        OR conname IN (
          'school_notifications_event_type_check',
          'school_notifications_entity_type_check',
          'school_notifications_priority_check'
        )
      )
  LOOP
    EXECUTE format('ALTER TABLE public.school_notifications DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END
$$;

ALTER TABLE public.school_notifications
  ADD COLUMN IF NOT EXISTS category text NOT NULL DEFAULT 'general',
  ADD COLUMN IF NOT EXISTS priority text NOT NULL DEFAULT 'normal',
  ADD COLUMN IF NOT EXISTS action_tab text;

ALTER TABLE public.school_notifications
  ADD CONSTRAINT school_notifications_event_type_check
    CHECK (event_type IN (
      'meeting_started',
      'meeting_invited',
      'assignment',
      'exam_reminder',
      'attendance',
      'fee_reminder',
      'announcement',
      'message',
      'timetable_change',
      'calendar_event',
      'radio_private_call',
      'radio_broadcast',
      'radio_voice_note'
    )),
  ADD CONSTRAINT school_notifications_entity_type_check
    CHECK (entity_type IN (
      'school_meeting',
      'class_homework',
      'school_calendar_event',
      'attendance_record',
      'school_fee_record',
      'school_announcement',
      'school_message',
      'class_timetable',
      'student_report_card',
      'radio_channel',
      'radio_voice_message'
    )),
  ADD CONSTRAINT school_notifications_priority_check
    CHECK (priority IN ('low', 'normal', 'high', 'urgent'));

-- Backfill category on existing meeting_started / meeting_invited rows safely
UPDATE public.school_notifications
SET category = 'meetings'
WHERE event_type IN ('meeting_started', 'meeting_invited')
  AND (category IS NULL OR category = 'general');

CREATE INDEX IF NOT EXISTS idx_school_notifications_recipient_unread
  ON public.school_notifications (school_id, recipient_user_id, is_read, created_at DESC)
  WHERE dismissed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_school_notifications_recipient_category
  ON public.school_notifications (school_id, recipient_user_id, category, created_at DESC);

-- Update immutable-field guard trigger so category/priority/action_tab remain tamper-proof on client UPDATE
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
       OR NEW.category IS DISTINCT FROM OLD.category
       OR NEW.priority IS DISTINCT FROM OLD.priority
       OR NEW.action_tab IS DISTINCT FROM OLD.action_tab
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

-- Per-user Notification Preferences table (strictly isolated by school_id + user_id)
CREATE TABLE IF NOT EXISTS public.school_notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  assignments boolean NOT NULL DEFAULT true,
  exams boolean NOT NULL DEFAULT true,
  attendance boolean NOT NULL DEFAULT true,
  fees boolean NOT NULL DEFAULT true,
  announcements boolean NOT NULL DEFAULT true,
  messages boolean NOT NULL DEFAULT true,
  timetable boolean NOT NULL DEFAULT true,
  events boolean NOT NULL DEFAULT true,
  meetings boolean NOT NULL DEFAULT true,
  in_app_alerts boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_notification_preferences_unique UNIQUE (school_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_school_notification_preferences_user
  ON public.school_notification_preferences (user_id, school_id);

CREATE OR REPLACE FUNCTION private.schoolflow_touch_notification_prefs_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_school_notification_prefs_touch ON public.school_notification_preferences;
CREATE TRIGGER trg_school_notification_prefs_touch
  BEFORE UPDATE ON public.school_notification_preferences
  FOR EACH ROW
  EXECUTE FUNCTION private.schoolflow_touch_notification_prefs_updated_at();

ALTER TABLE public.school_notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS school_notification_prefs_select_own ON public.school_notification_preferences;
CREATE POLICY school_notification_prefs_select_own
  ON public.school_notification_preferences
  FOR SELECT TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND private.schoolflow_user_belongs_to_school(school_id)
  );

DROP POLICY IF EXISTS school_notification_prefs_insert_own ON public.school_notification_preferences;
CREATE POLICY school_notification_prefs_insert_own
  ON public.school_notification_preferences
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND private.schoolflow_user_belongs_to_school(school_id)
  );

DROP POLICY IF EXISTS school_notification_prefs_update_own ON public.school_notification_preferences;
CREATE POLICY school_notification_prefs_update_own
  ON public.school_notification_preferences
  FOR UPDATE TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND private.schoolflow_user_belongs_to_school(school_id)
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND private.schoolflow_user_belongs_to_school(school_id)
  );

REVOKE ALL ON public.school_notification_preferences FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE ON public.school_notification_preferences TO authenticated;
GRANT ALL ON public.school_notification_preferences TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
