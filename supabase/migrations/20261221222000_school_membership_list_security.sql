BEGIN;

CREATE OR REPLACE FUNCTION public.schoolflow_my_school_memberships()
RETURNS TABLE(
  organization_id uuid,
  organization_name text,
  organization_type text,
  school_id uuid,
  school_name text,
  school_role text,
  organization_role text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  WITH direct_school_memberships AS (
    SELECT
      o.id AS organization_id,
      o.name AS organization_name,
      o.organization_type,
      s.id AS school_id,
      s.name AS school_name,
      sm.role_key::text AS school_role,
      om.role_key::text AS organization_role
    FROM public.school_memberships sm
    JOIN public.schools s ON s.id = sm.school_id
    JOIN public.organizations o ON o.id = s.organization_id
    LEFT JOIN public.organization_memberships om
      ON om.organization_id = o.id
     AND om.user_id = (SELECT auth.uid())
     AND om.status = 'active'
    WHERE sm.user_id = (SELECT auth.uid())
      AND sm.status = 'active'
      AND o.status = 'active'
  ),
  organization_admin_schools AS (
    SELECT
      o.id AS organization_id,
      o.name AS organization_name,
      o.organization_type,
      s.id AS school_id,
      s.name AS school_name,
      'admin'::text AS school_role,
      om.role_key::text AS organization_role
    FROM public.organization_memberships om
    JOIN public.organizations o ON o.id = om.organization_id
    JOIN public.schools s ON s.organization_id = o.id
    LEFT JOIN public.school_memberships sm
      ON sm.school_id = s.id
     AND sm.user_id = om.user_id
     AND sm.status = 'active'
    WHERE om.user_id = (SELECT auth.uid())
      AND om.status = 'active'
      AND om.role_key IN ('organization_owner','organization_admin')
      AND sm.id IS NULL
      AND o.status = 'active'
  )
  SELECT * FROM direct_school_memberships
  UNION ALL
  SELECT * FROM organization_admin_schools
  ORDER BY organization_name, school_name;
$function$;

REVOKE ALL ON FUNCTION public.schoolflow_my_school_memberships() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_my_school_memberships() TO authenticated, service_role;

COMMIT;
