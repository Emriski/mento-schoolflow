-- Mento SchoolFlow: Shared School Calendar and Events (Additive Migration)
-- Creates public.school_calendar_events shared across Staff, Parent, Student portals
-- and integrated into the Daily Planner overlays.
-- Enforces strict school tenant isolation and role-based audience filtering via RLS:
--   - Staff (admin, head_teacher, teacher) manage events in their school.
--   - Parents and students can only view events in their school whose audience allows them
--     (never staff_only or staff_meeting events).
-- Do NOT apply directly to production until staging verification is complete.

BEGIN;

CREATE SCHEMA IF NOT EXISTS private;

CREATE TABLE IF NOT EXISTS public.school_calendar_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 160),
  description text DEFAULT '' CHECK (char_length(coalesce(description, '')) <= 1000),
  event_type text NOT NULL DEFAULT 'academic' CHECK (event_type IN (
    'academic',
    'examination',
    'holiday',
    'pta_meeting',
    'staff_meeting',
    'excursion',
    'sports',
    'special_programme',
    'resumption',
    'closing'
  )),
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN (
    'all',
    'staff',
    'teachers',
    'parents',
    'students',
    'class'
  )),
  class_id uuid REFERENCES public.classes(id) ON DELETE SET NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  start_time text CHECK (start_time IS NULL OR start_time ~ '^\d{2}:\d{2}$'),
  end_time text CHECK (end_time IS NULL OR end_time ~ '^\d{2}:\d{2}$'),
  is_all_day boolean NOT NULL DEFAULT true,
  location text DEFAULT '' CHECK (char_length(coalesce(location, '')) <= 160),
  color_hex text DEFAULT '#2563eb' CHECK (color_hex ~ '^#[0-9a-fA-F]{6}$'),
  term text DEFAULT '' CHECK (char_length(coalesce(term, '')) <= 40),
  academic_year text DEFAULT '' CHECK (char_length(coalesce(academic_year, '')) <= 20),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_by_name text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT school_calendar_events_date_range CHECK (end_date >= start_date),
  CONSTRAINT school_calendar_events_time_range CHECK (
    is_all_day = true
    OR (start_time IS NOT NULL AND end_time IS NOT NULL AND end_time > start_time)
  ),
  CONSTRAINT school_calendar_events_staff_meeting_audience CHECK (
    event_type <> 'staff_meeting' OR audience IN ('staff', 'teachers')
  )
);

CREATE INDEX IF NOT EXISTS idx_school_calendar_events_school_dates
  ON public.school_calendar_events (school_id, start_date, end_date);

CREATE INDEX IF NOT EXISTS idx_school_calendar_events_school_type
  ON public.school_calendar_events (school_id, event_type, start_date);

CREATE INDEX IF NOT EXISTS idx_school_calendar_events_class
  ON public.school_calendar_events (school_id, class_id)
  WHERE class_id IS NOT NULL;

CREATE OR REPLACE FUNCTION private.schoolflow_touch_calendar_updated_at()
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

DROP TRIGGER IF EXISTS trg_school_calendar_events_touch ON public.school_calendar_events;
CREATE TRIGGER trg_school_calendar_events_touch
  BEFORE UPDATE ON public.school_calendar_events
  FOR EACH ROW
  EXECUTE FUNCTION private.schoolflow_touch_calendar_updated_at();

ALTER TABLE public.school_calendar_events ENABLE ROW LEVEL SECURITY;

-- 1. All active staff members in the school can read all school calendar events for their school
DROP POLICY IF EXISTS school_calendar_events_staff_read ON public.school_calendar_events;
CREATE POLICY school_calendar_events_staff_read
  ON public.school_calendar_events
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_has_school_role(
      school_id,
      ARRAY['admin', 'head_teacher', 'teacher', 'finance', 'bursar', 'security', 'front_desk', 'staff']
    )
  );

-- 2. Linked parents can read non-staff events for their school (and class events for their linked children)
DROP POLICY IF EXISTS school_calendar_events_parent_read ON public.school_calendar_events;
CREATE POLICY school_calendar_events_parent_read
  ON public.school_calendar_events
  FOR SELECT TO authenticated
  USING (
    event_type <> 'staff_meeting'
    AND audience IN ('all', 'parents', 'students', 'class')
    AND EXISTS (
      SELECT 1
      FROM public.student_guardians g
      JOIN public.students st ON st.id = g.student_id AND st.school_id = g.school_id
      WHERE g.school_id = school_calendar_events.school_id
        AND g.guardian_user_id = (SELECT auth.uid())
        AND st.active = true
        AND (
          school_calendar_events.audience <> 'class'
          OR school_calendar_events.class_id IS NULL
          OR st.class_id = school_calendar_events.class_id
        )
    )
  );

-- 3. Active linked students can read student-relevant events (never staff_only, teachers, parents-only, or staff_meeting)
DROP POLICY IF EXISTS school_calendar_events_student_read ON public.school_calendar_events;
CREATE POLICY school_calendar_events_student_read
  ON public.school_calendar_events
  FOR SELECT TO authenticated
  USING (
    event_type <> 'staff_meeting'
    AND audience IN ('all', 'students', 'class')
    AND EXISTS (
      SELECT 1
      FROM public.student_user_links l
      JOIN public.students st ON st.id = l.student_id AND st.school_id = l.school_id
      WHERE l.school_id = school_calendar_events.school_id
        AND l.user_id = (SELECT auth.uid())
        AND l.status = 'active'
        AND st.active = true
        AND (
          school_calendar_events.audience <> 'class'
          OR school_calendar_events.class_id IS NULL
          OR st.class_id = school_calendar_events.class_id
        )
    )
  );

-- 4. Admins & Head Teachers can insert/update/delete any event in their school;
--    Teachers can insert/update/delete class-scoped events strictly for their assigned classes
DROP POLICY IF EXISTS school_calendar_events_staff_insert ON public.school_calendar_events;
CREATE POLICY school_calendar_events_staff_insert
  ON public.school_calendar_events
  FOR INSERT TO authenticated
  WITH CHECK (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher'])
    OR (
      private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
      AND audience = 'class'
      AND class_id IS NOT NULL
      AND created_by = (SELECT auth.uid())
      AND EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.id = school_calendar_events.class_id
          AND c.school_id = school_calendar_events.school_id
          AND c.teacher_id = (SELECT auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS school_calendar_events_staff_update ON public.school_calendar_events;
CREATE POLICY school_calendar_events_staff_update
  ON public.school_calendar_events
  FOR UPDATE TO authenticated
  USING (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher'])
    OR (
      private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
      AND created_by = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher'])
    OR (
      private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
      AND audience = 'class'
      AND class_id IS NOT NULL
      AND created_by = (SELECT auth.uid())
      AND EXISTS (
        SELECT 1 FROM public.classes c
        WHERE c.id = school_calendar_events.class_id
          AND c.school_id = school_calendar_events.school_id
          AND c.teacher_id = (SELECT auth.uid())
      )
    )
  );

DROP POLICY IF EXISTS school_calendar_events_staff_delete ON public.school_calendar_events;
CREATE POLICY school_calendar_events_staff_delete
  ON public.school_calendar_events
  FOR DELETE TO authenticated
  USING (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher'])
    OR (
      private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
      AND created_by = (SELECT auth.uid())
    )
  );

REVOKE ALL ON public.school_calendar_events FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_calendar_events TO authenticated;
GRANT ALL ON public.school_calendar_events TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
