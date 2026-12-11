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
