-- Add secure active-school context so existing school-scoped RLS can support
-- one authenticated user working across multiple school organisations/campuses.
BEGIN;

CREATE TABLE IF NOT EXISTS public.user_active_school_contexts (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.user_active_school_contexts ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS user_active_school_contexts_read_self ON public.user_active_school_contexts;
CREATE POLICY user_active_school_contexts_read_self ON public.user_active_school_contexts
  FOR SELECT TO authenticated USING (user_id = (SELECT auth.uid()));
GRANT SELECT ON public.user_active_school_contexts TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.user_active_school_contexts FROM anon, authenticated;
REVOKE ALL ON public.user_active_school_contexts FROM anon;

CREATE OR REPLACE FUNCTION public.schoolflow_my_school_memberships()
RETURNS TABLE (
  organization_id uuid, organization_name text, organization_type text,
  school_id uuid, school_name text, school_role text, organization_role text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT o.id, o.name, o.organization_type, s.id, s.name,
    COALESCE(sm.role_key, 'admin'), om.role_key
  FROM public.organizations o
  JOIN public.schools s ON s.organization_id = o.id
  JOIN public.organization_memberships om ON om.organization_id = o.id
    AND om.user_id = (SELECT auth.uid()) AND om.status = 'active'
  LEFT JOIN public.school_memberships sm ON sm.school_id = s.id
    AND sm.user_id = (SELECT auth.uid()) AND sm.status = 'active'
  WHERE o.status = 'active'
    AND (sm.id IS NOT NULL OR om.role_key IN ('organization_owner', 'organization_admin'))
  ORDER BY o.name, s.name;
$$;
REVOKE ALL ON FUNCTION public.schoolflow_my_school_memberships() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_my_school_memberships() TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_set_active_school(p_school_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_organization_id uuid; v_school_name text; v_organization_name text; v_role text;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  SELECT s.organization_id, s.name, o.name INTO v_organization_id, v_school_name, v_organization_name
  FROM public.schools s JOIN public.organizations o ON o.id = s.organization_id
  WHERE s.id = p_school_id AND o.status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'School workspace not found or inactive'; END IF;
  IF NOT private.schoolflow_is_school_member(p_school_id)
     AND NOT private.schoolflow_is_organization_admin(v_organization_id) THEN
    RAISE EXCEPTION 'You do not have access to this school workspace' USING ERRCODE = '42501';
  END IF;
  SELECT sm.role_key INTO v_role FROM public.school_memberships sm
  WHERE sm.school_id = p_school_id AND sm.user_id = (SELECT auth.uid()) AND sm.status = 'active';
  IF v_role IS NULL THEN v_role := 'admin'; END IF;
  INSERT INTO public.user_active_school_contexts(user_id, school_id, updated_at)
  VALUES ((SELECT auth.uid()), p_school_id, now())
  ON CONFLICT (user_id) DO UPDATE SET school_id = EXCLUDED.school_id, updated_at = now();
  RETURN jsonb_build_object('organization_id', v_organization_id,
    'organization_name', v_organization_name, 'school_id', p_school_id,
    'school_name', v_school_name, 'role', v_role);
END;
$$;
REVOKE ALL ON FUNCTION public.schoolflow_set_active_school(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_set_active_school(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_my_school_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE(
    (SELECT c.school_id FROM public.user_active_school_contexts c
      JOIN public.schools s ON s.id = c.school_id
      WHERE c.user_id = (SELECT auth.uid())
        AND (private.schoolflow_is_school_member(c.school_id)
          OR private.schoolflow_is_organization_admin(s.organization_id))
      LIMIT 1),
    (SELECT p.school_id FROM public.profiles p
      WHERE p.id = (SELECT auth.uid())
        AND private.schoolflow_is_school_member(p.school_id)
      LIMIT 1)
  );
$$;

CREATE OR REPLACE FUNCTION public.schoolflow_my_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT CASE
    WHEN v.school_id IS NULL THEN NULL
    WHEN private.schoolflow_is_organization_admin(s.organization_id) THEN 'admin'
    ELSE COALESCE(sm.role_key, p.role)
  END
  FROM (SELECT public.schoolflow_my_school_id() AS school_id) v
  LEFT JOIN public.schools s ON s.id = v.school_id
  LEFT JOIN public.school_memberships sm ON sm.school_id = v.school_id
    AND sm.user_id = (SELECT auth.uid()) AND sm.status = 'active'
  LEFT JOIN public.profiles p ON p.id = (SELECT auth.uid()) AND p.school_id = v.school_id;
$$;
REVOKE ALL ON FUNCTION public.schoolflow_my_school_id() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.schoolflow_my_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_my_school_id() TO authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_my_role() TO authenticated;

CREATE OR REPLACE FUNCTION private.schoolflow_current_user_subscription_access_allowed(p_school_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $fn$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND private.schoolflow_subscription_access_allowed(p_school_id)
    AND (
      EXISTS (SELECT 1 FROM public.profiles p
        WHERE p.id = (SELECT auth.uid()) AND p.school_id = p_school_id)
      OR EXISTS (SELECT 1 FROM public.student_guardians g
        WHERE g.guardian_user_id = (SELECT auth.uid()) AND g.school_id = p_school_id)
      OR EXISTS (SELECT 1 FROM public.school_memberships sm
        WHERE sm.user_id = (SELECT auth.uid()) AND sm.school_id = p_school_id AND sm.status = 'active')
      OR EXISTS (SELECT 1 FROM public.schools s
        JOIN public.organization_memberships om ON om.organization_id = s.organization_id
        WHERE s.id = p_school_id AND om.user_id = (SELECT auth.uid())
          AND om.status = 'active' AND om.role_key IN ('organization_owner', 'organization_admin'))
      OR (NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()))
        AND EXISTS (SELECT 1 FROM public.schools sc
          WHERE sc.id = p_school_id AND sc.created_by = (SELECT auth.uid())))
    );
$fn$;
REVOKE ALL ON FUNCTION private.schoolflow_current_user_subscription_access_allowed(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_current_user_subscription_access_allowed(uuid) TO authenticated;

DROP POLICY IF EXISTS schools_organization_member_select ON public.schools;
CREATE POLICY schools_organization_member_select ON public.schools FOR SELECT TO authenticated
  USING (private.schoolflow_is_organization_admin(organization_id));

COMMIT;
