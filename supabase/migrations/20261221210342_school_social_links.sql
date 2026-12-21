-- School-managed social media and website links, visible to authenticated
-- members and verified guardians of that school only.
BEGIN;

CREATE TABLE IF NOT EXISTS public.school_social_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  platform text NOT NULL
    CHECK (platform IN ('facebook','instagram','youtube','tiktok','x','linkedin','whatsapp','website','custom')),
  url text NOT NULL
    CHECK (
      char_length(trim(url)) BETWEEN 8 AND 2048
      AND trim(url) ~* '^https://[a-z0-9][a-z0-9.-]*(:[0-9]{1,5})?([/?#][^[:space:]]*)?$'
    ),
  display_name text NULL
    CHECK (display_name IS NULL OR char_length(trim(display_name)) <= 80),
  is_active boolean NOT NULL DEFAULT true,
  display_order integer NOT NULL DEFAULT 0 CHECK (display_order >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS school_social_links_school_url_unique
  ON public.school_social_links (school_id, lower(trim(url)));

CREATE INDEX IF NOT EXISTS school_social_links_active_order_idx
  ON public.school_social_links (school_id, display_order, created_at)
  WHERE is_active = true;

ALTER TABLE public.school_social_links ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS school_social_links_read_members ON public.school_social_links;
DROP POLICY IF EXISTS school_social_links_manage_leadership ON public.school_social_links;
DROP POLICY IF EXISTS school_social_links_manage_insert ON public.school_social_links;
DROP POLICY IF EXISTS school_social_links_manage_update ON public.school_social_links;

CREATE POLICY school_social_links_read_members
  ON public.school_social_links
  FOR SELECT
  TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND (
      private.schoolflow_has_school_role(
        school_id,
        ARRAY['admin','head_teacher','teacher','finance','staff','student','parent']::text[]
      )
      OR EXISTS (
        SELECT 1
        FROM public.student_guardians sg
        WHERE sg.school_id = school_social_links.school_id
          AND sg.guardian_user_id = (SELECT auth.uid())
      )
    )
    AND (
      is_active = true
      OR private.schoolflow_has_school_role(
        school_id,
        ARRAY['admin','head_teacher']::text[]
      )
    )
  );

CREATE POLICY school_social_links_manage_insert
  ON public.school_social_links
  FOR INSERT
  TO authenticated
  WITH CHECK (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(
      school_id,
      ARRAY['admin','head_teacher']::text[]
    )
  );

CREATE POLICY school_social_links_manage_update
  ON public.school_social_links
  FOR UPDATE
  TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(
      school_id,
      ARRAY['admin','head_teacher']::text[]
    )
  )
  WITH CHECK (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(
      school_id,
      ARRAY['admin','head_teacher']::text[]
    )
  );

REVOKE ALL ON TABLE public.school_social_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.school_social_links TO authenticated;

COMMIT;
