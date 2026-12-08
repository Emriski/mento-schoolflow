-- Keep the workspace-list RPC invoker-scoped and consolidate school SELECT access.
BEGIN;
DROP POLICY IF EXISTS "School members read own school" ON public.schools;
DROP POLICY IF EXISTS schools_organization_member_select ON public.schools;
DROP POLICY IF EXISTS schools_membership_scoped_select ON public.schools;
CREATE POLICY schools_membership_scoped_select ON public.schools FOR SELECT TO authenticated
USING (
  id = public.schoolflow_my_school_id()
  OR private.schoolflow_is_school_member(id)
  OR private.schoolflow_is_organization_admin(organization_id)
);

CREATE OR REPLACE FUNCTION public.schoolflow_my_school_memberships()
RETURNS TABLE (
  organization_id uuid, organization_name text, organization_type text,
  school_id uuid, school_name text, school_role text, organization_role text
)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = ''
AS $$
  SELECT o.id,o.name,o.organization_type,s.id,s.name,COALESCE(sm.role_key,'admin'),om.role_key
  FROM public.organizations o
  JOIN public.schools s ON s.organization_id=o.id
  JOIN public.organization_memberships om ON om.organization_id=o.id
    AND om.user_id=(SELECT auth.uid()) AND om.status='active'
  LEFT JOIN public.school_memberships sm ON sm.school_id=s.id
    AND sm.user_id=(SELECT auth.uid()) AND sm.status='active'
  WHERE o.status='active'
    AND (sm.id IS NOT NULL OR om.role_key IN ('organization_owner','organization_admin'))
  ORDER BY o.name,s.name;
$$;
REVOKE ALL ON FUNCTION public.schoolflow_my_school_memberships() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_my_school_memberships() TO authenticated;
COMMIT;