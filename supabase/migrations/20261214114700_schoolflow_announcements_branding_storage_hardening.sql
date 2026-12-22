BEGIN;

CREATE TABLE IF NOT EXISTS public.school_announcements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
  author_name text NOT NULL,
  title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 2 AND 120),
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 2 AND 2000),
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('urgent','warning','info')),
  audience text NOT NULL DEFAULT 'all' CHECK (audience IN ('all','staff','parents')),
  active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_school_announcements_school_active
  ON public.school_announcements (school_id, active, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_school_announcements_expiry
  ON public.school_announcements (school_id, expires_at)
  WHERE active = true;

CREATE OR REPLACE FUNCTION private.schoolflow_announcement_has_role(p_school_id uuid, p_roles text[])
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT
    EXISTS (
      SELECT 1 FROM public.school_memberships m
      WHERE m.school_id = p_school_id AND m.user_id = (SELECT auth.uid())
        AND m.status = 'active' AND m.role_key = ANY(p_roles)
    )
    OR EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.school_id = p_school_id AND p.id = (SELECT auth.uid())
        AND p.role = ANY(p_roles)
    )
    OR (
      'admin' = ANY(p_roles)
      AND EXISTS (
        SELECT 1 FROM public.schools s
        WHERE s.id = p_school_id
          AND private.schoolflow_is_organization_admin(s.organization_id)
      )
    );
$$;
REVOKE ALL ON FUNCTION private.schoolflow_announcement_has_role(uuid,text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_announcement_has_role(uuid,text[]) TO authenticated;

ALTER TABLE public.school_announcements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS school_announcements_staff_select ON public.school_announcements;
DROP POLICY IF EXISTS school_announcements_parent_select ON public.school_announcements;
DROP POLICY IF EXISTS school_announcements_admin_insert ON public.school_announcements;
DROP POLICY IF EXISTS school_announcements_admin_update ON public.school_announcements;
DROP POLICY IF EXISTS school_announcements_admin_delete ON public.school_announcements;

CREATE POLICY school_announcements_staff_select ON public.school_announcements
FOR SELECT TO authenticated
USING (
  private.schoolflow_subscription_access_allowed(school_id)
  AND (
    private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher']::text[])
    OR (
      private.schoolflow_announcement_has_role(school_id, ARRAY['teacher']::text[])
      AND active AND (expires_at IS NULL OR expires_at > now())
      AND audience IN ('all','staff')
    )
    OR (
      audience IN ('all','parents') AND active
      AND (expires_at IS NULL OR expires_at > now())
      AND EXISTS (
        SELECT 1 FROM public.student_guardians sg
        WHERE sg.school_id = school_announcements.school_id
          AND sg.guardian_user_id = (SELECT auth.uid())
      )
    )
  )
);

CREATE POLICY school_announcements_admin_insert ON public.school_announcements
FOR INSERT TO authenticated
WITH CHECK (
  created_by = (SELECT auth.uid())
  AND private.schoolflow_subscription_access_allowed(school_id)
  AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher']::text[])
);

CREATE POLICY school_announcements_admin_update ON public.school_announcements
FOR UPDATE TO authenticated
USING (
  private.schoolflow_subscription_access_allowed(school_id)
  AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher']::text[])
)
WITH CHECK (
  private.schoolflow_subscription_access_allowed(school_id)
  AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher']::text[])
);

CREATE POLICY school_announcements_admin_delete ON public.school_announcements
FOR DELETE TO authenticated
USING (
  private.schoolflow_subscription_access_allowed(school_id)
  AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher']::text[])
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_announcements TO authenticated;
REVOKE ALL ON public.school_announcements FROM anon;

CREATE TABLE IF NOT EXISTS public.announcement_reads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  announcement_id uuid NOT NULL REFERENCES public.school_announcements(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  reader_name text,
  reader_role text,
  read_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT announcement_reads_unique UNIQUE (announcement_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_announcement_reads_school_ann
  ON public.announcement_reads (school_id, announcement_id);

ALTER TABLE public.announcement_reads ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS school_members_read_announcement_reads ON public.announcement_reads;
DROP POLICY IF EXISTS school_members_insert_own_announcement_read ON public.announcement_reads;
DROP POLICY IF EXISTS announcement_reads_select ON public.announcement_reads;
DROP POLICY IF EXISTS announcement_reads_insert ON public.announcement_reads;

CREATE POLICY announcement_reads_select ON public.announcement_reads
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR (
    private.schoolflow_subscription_access_allowed(school_id)
    AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher']::text[])
  )
);

CREATE POLICY announcement_reads_insert ON public.announcement_reads
FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND EXISTS (
    SELECT 1 FROM public.school_announcements a
    WHERE a.id = announcement_reads.announcement_id
      AND a.school_id = announcement_reads.school_id
      AND a.active = true
      AND (a.expires_at IS NULL OR a.expires_at > now())
      AND private.schoolflow_subscription_access_allowed(a.school_id)
      AND (
        private.schoolflow_announcement_has_role(a.school_id, ARRAY['admin','head_teacher','teacher']::text[])
        OR EXISTS (
          SELECT 1 FROM public.student_guardians sg
          WHERE sg.school_id = a.school_id AND sg.guardian_user_id = (SELECT auth.uid())
        )
      )
  )
);
GRANT SELECT, INSERT ON public.announcement_reads TO authenticated;
REVOKE ALL ON public.announcement_reads FROM anon;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('school-logos','school-logos',true,2097152,ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = true, file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/png','image/jpeg','image/webp'];

DROP POLICY IF EXISTS school_logos_public_read ON storage.objects;
DROP POLICY IF EXISTS school_logos_leadership_insert ON storage.objects;
DROP POLICY IF EXISTS school_logos_leadership_update ON storage.objects;
DROP POLICY IF EXISTS school_logos_leadership_delete ON storage.objects;

CREATE POLICY school_logos_public_read ON storage.objects
FOR SELECT TO public USING (bucket_id = 'school-logos');

CREATE POLICY school_logos_leadership_insert ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'school-logos'
  AND (storage.foldername(name))[1] IS NOT NULL
  AND private.schoolflow_announcement_has_role(((storage.foldername(name))[1])::uuid, ARRAY['admin','head_teacher']::text[])
);

CREATE POLICY school_logos_leadership_update ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'school-logos'
  AND private.schoolflow_announcement_has_role(((storage.foldername(name))[1])::uuid, ARRAY['admin','head_teacher']::text[])
)
WITH CHECK (
  bucket_id = 'school-logos'
  AND private.schoolflow_announcement_has_role(((storage.foldername(name))[1])::uuid, ARRAY['admin','head_teacher']::text[])
);

CREATE POLICY school_logos_leadership_delete ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'school-logos'
  AND private.schoolflow_announcement_has_role(((storage.foldername(name))[1])::uuid, ARRAY['admin','head_teacher']::text[])
);

-- Fee reversal already exists as a protected private RPC plus public void wrapper.
-- Keep that existing permission and audit implementation intact; it uses finance.fees.record,
-- updates the fee ledger, and writes through the canonical finance audit helper.

COMMIT;
NOTIFY pgrst, 'reload schema';
