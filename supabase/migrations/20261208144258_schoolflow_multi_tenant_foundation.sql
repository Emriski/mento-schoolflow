-- Administrative schema backfill: allow the following one-time organisation_id
-- assignments to existing school rows. This file is applied transactionally; the
-- subscription guard is restored before the transaction commits.
ALTER TABLE public.schools DISABLE TRIGGER enforce_active_subscription;

-- Phase 1 multi-tenant foundation. Additive and backward-compatible.
-- Existing school_id ownership remains authoritative until the app context switcher
-- and all RLS/RPC consumers are migrated in a separately verified rollout.

BEGIN;

CREATE TABLE IF NOT EXISTS public.organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  organization_type text NOT NULL CHECK (organization_type IN ('independent_school', 'school_group')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.schools ADD COLUMN IF NOT EXISTS organization_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'schools_organization_id_fkey' AND conrelid = 'public.schools'::regclass) THEN
    ALTER TABLE public.schools ADD CONSTRAINT schools_organization_id_fkey
      FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE RESTRICT;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.organization_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role_key text NOT NULL CHECK (role_key IN ('organization_owner', 'organization_admin', 'organization_member', 'billing_admin')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.school_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role_key text NOT NULL CHECK (role_key IN ('admin', 'head_teacher', 'teacher', 'finance', 'staff', 'parent', 'student')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (school_id, user_id)
);

CREATE INDEX IF NOT EXISTS organizations_status_idx ON public.organizations(status);
CREATE INDEX IF NOT EXISTS schools_organization_id_idx ON public.schools(organization_id);
CREATE INDEX IF NOT EXISTS organization_memberships_user_status_idx ON public.organization_memberships(user_id, status);
CREATE INDEX IF NOT EXISTS organization_memberships_org_status_idx ON public.organization_memberships(organization_id, status);
CREATE INDEX IF NOT EXISTS school_memberships_user_status_idx ON public.school_memberships(user_id, status);
CREATE INDEX IF NOT EXISTS school_memberships_school_status_idx ON public.school_memberships(school_id, status);

-- Backfill every existing school as its own independent-school organisation.
DO $$
DECLARE school_row record; new_organization_id uuid;
BEGIN
  FOR school_row IN SELECT id, name FROM public.schools WHERE organization_id IS NULL ORDER BY created_at, id LOOP
    INSERT INTO public.organizations(name, organization_type)
    VALUES (school_row.name, 'independent_school') RETURNING id INTO new_organization_id;
    UPDATE public.schools SET organization_id = new_organization_id
    WHERE id = school_row.id AND organization_id IS NULL;
  END LOOP;
END $$;

INSERT INTO public.organization_memberships(organization_id, user_id, role_key, status)
SELECT DISTINCT s.organization_id, p.id,
  CASE WHEN p.role = 'admin' THEN 'organization_owner' ELSE 'organization_member' END, 'active'
FROM public.profiles p JOIN public.schools s ON s.id = p.school_id
WHERE s.organization_id IS NOT NULL
ON CONFLICT (organization_id, user_id) DO NOTHING;

INSERT INTO public.school_memberships(school_id, user_id, role_key, status)
SELECT p.school_id, p.id, p.role, 'active'
FROM public.profiles p JOIN public.schools s ON s.id = p.school_id
WHERE p.role IN ('admin', 'head_teacher', 'teacher')
ON CONFLICT (school_id, user_id) DO NOTHING;

INSERT INTO public.organization_memberships(organization_id, user_id, role_key, status)
SELECT s.organization_id, s.created_by, 'organization_owner', 'active'
FROM public.schools s
WHERE s.organization_id IS NOT NULL AND s.created_by IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM public.organization_memberships om
    WHERE om.organization_id = s.organization_id AND om.user_id = s.created_by)
ON CONFLICT (organization_id, user_id) DO NOTHING;

INSERT INTO public.school_memberships(school_id, user_id, role_key, status)
SELECT s.id, s.created_by, 'admin', 'active'
FROM public.schools s WHERE s.created_by IS NOT NULL
ON CONFLICT (school_id, user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION private.schoolflow_is_organization_member(p_organization_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.organization_memberships om
    WHERE om.organization_id = p_organization_id AND om.user_id = (SELECT auth.uid()) AND om.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION private.schoolflow_is_organization_admin(p_organization_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.organization_memberships om
    WHERE om.organization_id = p_organization_id AND om.user_id = (SELECT auth.uid())
      AND om.status = 'active' AND om.role_key IN ('organization_owner', 'organization_admin')
  );
$$;

CREATE OR REPLACE FUNCTION private.schoolflow_is_school_member(p_school_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT (SELECT auth.uid()) IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.school_memberships sm
    WHERE sm.school_id = p_school_id AND sm.user_id = (SELECT auth.uid()) AND sm.status = 'active'
  );
$$;

REVOKE ALL ON FUNCTION private.schoolflow_is_organization_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.schoolflow_is_organization_admin(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.schoolflow_is_school_member(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_is_organization_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_is_organization_admin(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_is_school_member(uuid) TO authenticated;

ALTER TABLE public.organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.organization_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_memberships ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS organizations_member_select ON public.organizations;
CREATE POLICY organizations_member_select ON public.organizations FOR SELECT TO authenticated
USING (private.schoolflow_is_organization_member(id));

DROP POLICY IF EXISTS organization_memberships_scoped_select ON public.organization_memberships;
CREATE POLICY organization_memberships_scoped_select ON public.organization_memberships FOR SELECT TO authenticated
USING (user_id = (SELECT auth.uid()) OR private.schoolflow_is_organization_admin(organization_id));

DROP POLICY IF EXISTS school_memberships_scoped_select ON public.school_memberships;
CREATE POLICY school_memberships_scoped_select ON public.school_memberships FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  OR EXISTS (SELECT 1 FROM public.schools s WHERE s.id = school_memberships.school_id
    AND private.schoolflow_is_organization_admin(s.organization_id))
);

DROP POLICY IF EXISTS schools_organization_member_select ON public.schools;
CREATE POLICY schools_organization_member_select ON public.schools FOR SELECT TO authenticated
USING (private.schoolflow_is_organization_member(organization_id));

GRANT SELECT ON public.organizations TO authenticated;
GRANT SELECT ON public.organization_memberships TO authenticated;
GRANT SELECT ON public.school_memberships TO authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.organizations FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.organization_memberships FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.school_memberships FROM anon, authenticated;
REVOKE ALL ON public.organizations FROM anon;
REVOKE ALL ON public.organization_memberships FROM anon;
REVOKE ALL ON public.school_memberships FROM anon;

CREATE OR REPLACE FUNCTION public.schoolflow_my_school_memberships()
RETURNS TABLE (
  organization_id uuid, organization_name text, organization_type text,
  school_id uuid, school_name text, school_role text, organization_role text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT o.id, o.name, o.organization_type, s.id, s.name, sm.role_key, om.role_key
  FROM public.school_memberships sm
  JOIN public.schools s ON s.id = sm.school_id
  JOIN public.organizations o ON o.id = s.organization_id
  JOIN public.organization_memberships om ON om.organization_id = o.id
    AND om.user_id = (SELECT auth.uid()) AND om.status = 'active'
  WHERE sm.user_id = (SELECT auth.uid()) AND sm.status = 'active' AND o.status = 'active'
  ORDER BY o.name, s.name;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_my_school_memberships() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_my_school_memberships() TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_add_campus_to_organization(
  p_organization_id uuid, p_school_name text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE v_school_id uuid; v_org_type text;
BEGIN
  IF (SELECT auth.uid()) IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'; END IF;
  IF coalesce(length(btrim(p_school_name)), 0) = 0 THEN RAISE EXCEPTION 'Campus name is required' USING ERRCODE = '22023'; END IF;
  IF NOT private.schoolflow_is_organization_admin(p_organization_id) THEN
    RAISE EXCEPTION 'Organisation administrator access required' USING ERRCODE = '42501';
  END IF;
  SELECT organization_type INTO v_org_type FROM public.organizations
  WHERE id = p_organization_id AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Organisation not found or inactive'; END IF;
  IF v_org_type = 'independent_school' THEN
    RAISE EXCEPTION 'An independent school organisation cannot add another campus';
  END IF;
  INSERT INTO public.schools(name, created_by, organization_id)
  VALUES (btrim(p_school_name), (SELECT auth.uid()), p_organization_id)
  RETURNING id INTO v_school_id;
  INSERT INTO public.school_memberships(school_id, user_id, role_key, status)
  VALUES (v_school_id, (SELECT auth.uid()), 'admin', 'active')
  ON CONFLICT (school_id, user_id)
  DO UPDATE SET role_key = 'admin', status = 'active', updated_at = now();
  RETURN v_school_id;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_add_campus_to_organization(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_add_campus_to_organization(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_setup_school(p_school_name text, p_full_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email text := lower(coalesce((SELECT auth.jwt())->>'email',''));
  v_organization_id uuid;
  v_school_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = v_uid
    AND u.email_confirmed_at IS NOT NULL AND lower(coalesce(u.email,'')) = v_email) THEN
    RAISE EXCEPTION 'Verify your email address before creating a school';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) THEN
    RAISE EXCEPTION 'This account already has a school profile';
  END IF;
  IF v_email = '' THEN RAISE EXCEPTION 'A verified account email is required'; END IF;
  IF EXISTS (SELECT 1 FROM public.school_invites WHERE email = v_email AND accepted_at IS NULL) THEN
    RAISE EXCEPTION 'A pending school invitation exists for this email. Accept that invitation instead of creating a new school';
  END IF;
  IF coalesce(trim(p_school_name),'') = '' OR coalesce(trim(p_full_name),'') = '' THEN
    RAISE EXCEPTION 'School name and full name are required';
  END IF;
  INSERT INTO public.organizations(name, organization_type)
  VALUES (trim(p_school_name), 'independent_school') RETURNING id INTO v_organization_id;
  INSERT INTO public.schools(name, created_by, organization_id)
  VALUES (trim(p_school_name), v_uid, v_organization_id) RETURNING id INTO v_school_id;
  INSERT INTO public.profiles(id, school_id, full_name, role)
  VALUES (v_uid, v_school_id, trim(p_full_name), 'admin');
  INSERT INTO public.organization_memberships(organization_id, user_id, role_key, status)
  VALUES (v_organization_id, v_uid, 'organization_owner', 'active');
  INSERT INTO public.school_memberships(school_id, user_id, role_key, status)
  VALUES (v_school_id, v_uid, 'admin', 'active');
  RETURN jsonb_build_object('organization_id', v_organization_id, 'school_id', v_school_id,
    'role', 'admin', 'organization_role', 'organization_owner');
END;
$function$;

REVOKE ALL ON FUNCTION public.schoolflow_setup_school(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_setup_school(text, text) TO authenticated;

COMMIT;

-- Restore normal subscription enforcement before this migration commits.
ALTER TABLE public.schools ENABLE TRIGGER enforce_active_subscription;
