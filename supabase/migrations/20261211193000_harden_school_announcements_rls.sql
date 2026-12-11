-- Harden school announcements for multi-school memberships and expiry-aware visibility.
-- Reconciles the original ticker migration without changing announcement records.

BEGIN;

CREATE TABLE IF NOT EXISTS public.school_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  author_name text NOT NULL,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 2 AND 120),
  body text NOT NULL CHECK (char_length(trim(body)) BETWEEN 2 AND 2000),
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('urgent', 'warning', 'info')),
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN ('all', 'staff', 'parents')),
  active boolean NOT NULL DEFAULT true,
  expires_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Existing installations may have created the original 400-character check.
ALTER TABLE public.school_announcements
  ALTER COLUMN severity SET DEFAULT 'info';

ALTER TABLE public.school_announcements
  DROP CONSTRAINT IF EXISTS school_announcements_body_check;
ALTER TABLE public.school_announcements
  DROP CONSTRAINT IF EXISTS school_announcements_body_length_check;

ALTER TABLE public.school_announcements
  ADD CONSTRAINT school_announcements_body_length_check
  CHECK (char_length(trim(body)) BETWEEN 2 AND 2000);

CREATE INDEX IF NOT EXISTS idx_school_announcements_school_active
  ON public.school_announcements (school_id, active, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_school_announcements_school_expiry
  ON public.school_announcements (school_id, expires_at)
  WHERE expires_at IS NOT NULL;

ALTER TABLE public.school_announcements ENABLE ROW LEVEL SECURITY;

-- Keep this helper local to announcements so we do not silently change
-- authorization behavior for unrelated SchoolFlow tables and RPCs.
CREATE OR REPLACE FUNCTION private.schoolflow_announcement_has_role(p_school_id uuid, p_roles text[])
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

REVOKE ALL ON FUNCTION private.schoolflow_announcement_has_role(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_announcement_has_role(uuid, text[]) TO authenticated;


DROP POLICY IF EXISTS school_announcements_staff_select ON public.school_announcements;
DROP POLICY IF EXISTS school_announcements_parent_select ON public.school_announcements;
DROP POLICY IF EXISTS school_announcements_admin_insert ON public.school_announcements;
DROP POLICY IF EXISTS school_announcements_admin_update ON public.school_announcements;
DROP POLICY IF EXISTS school_announcements_admin_delete ON public.school_announcements;

CREATE POLICY school_announcements_staff_select
  ON public.school_announcements
  FOR SELECT
  TO authenticated
  USING (
    private.schoolflow_subscription_access_allowed(school_id)
    AND (
      private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher']::text[])
      OR (
        active = true
        AND (expires_at IS NULL OR expires_at > now())
        AND audience IN ('all','staff')
        AND private.schoolflow_announcement_has_role(school_id, ARRAY['teacher']::text[])
      )
    )
  );

CREATE POLICY school_announcements_parent_select
  ON public.school_announcements
  FOR SELECT
  TO authenticated
  USING (
    active = true
    AND (expires_at IS NULL OR expires_at > now())
    AND audience IN ('all','parents')
    AND private.schoolflow_subscription_access_allowed(school_id)
    AND EXISTS (
      SELECT 1
      FROM public.student_guardians sg
      WHERE sg.school_id = school_announcements.school_id
        AND sg.guardian_user_id = (SELECT auth.uid())
    )
  );

CREATE POLICY school_announcements_admin_insert
  ON public.school_announcements
  FOR INSERT
  TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND private.schoolflow_subscription_access_allowed(school_id)
    AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher']::text[])
  );

CREATE POLICY school_announcements_admin_update
  ON public.school_announcements
  FOR UPDATE
  TO authenticated
  USING (
    private.schoolflow_subscription_access_allowed(school_id)
    AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher']::text[])
  )
  WITH CHECK (
    private.schoolflow_subscription_access_allowed(school_id)
    AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher']::text[])
  );

CREATE POLICY school_announcements_admin_delete
  ON public.school_announcements
  FOR DELETE
  TO authenticated
  USING (
    private.schoolflow_subscription_access_allowed(school_id)
    AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher']::text[])
  );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_announcements TO authenticated;
REVOKE ALL ON public.school_announcements FROM anon;

COMMIT;
