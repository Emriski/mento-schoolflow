-- Additive migration: ensure private.schoolflow_has_school_role also honors
-- legacy active public.profiles rows so school admins, head teachers, and teachers
-- without backfilled school_memberships rows can create/start/manage live meetings
-- and announcements without hitting RLS 42501 rejections.

BEGIN;

CREATE OR REPLACE FUNCTION private.schoolflow_has_school_role(p_school_id uuid, p_roles text[])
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

REVOKE ALL ON FUNCTION private.schoolflow_has_school_role(uuid, text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_has_school_role(uuid, text[]) TO authenticated;

COMMIT;
