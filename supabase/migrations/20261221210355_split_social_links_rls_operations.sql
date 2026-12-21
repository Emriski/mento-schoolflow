-- Split social link leadership permissions by operation.
-- This keeps SELECT, INSERT and UPDATE authorization independently auditable.
BEGIN;

DROP POLICY IF EXISTS school_social_links_manage_leadership ON public.school_social_links;
DROP POLICY IF EXISTS school_social_links_manage_insert ON public.school_social_links;
DROP POLICY IF EXISTS school_social_links_manage_update ON public.school_social_links;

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

COMMIT;
