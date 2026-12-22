-- =============================================================================
-- SchoolFlow Additive Migration: Admin-Only Official School Name Update RPC
-- Safe, incremental, idempotent, multi-tenant SECURITY DEFINER RPC.
--
-- Security & Data Integrity Guarantees:
--   1. Requires an authenticated user (auth.uid() IS NOT NULL).
--   2. Strictly restricted to authorized school administrators (role_key = 'admin'
--      or active organization owner/admin for that school's organization).
--      Teachers, head teachers, parents, and students are rejected with 42501.
--   3. Enforces active workspace scoping and active subscription access (when installed).
--   4. Validates trimmed name length between 2 and 120 characters and rejects
--      ASCII control characters.
--   5. Updates ONLY public.schools.name for the authorized p_school_id and
--      returns the persisted (id, name) row.
-- =============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.schoolflow_update_school_name(
  p_school_id uuid,
  p_name text
)
RETURNS TABLE (
  id uuid,
  name text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_clean_name text;
  v_active_school_id uuid;
  v_is_admin boolean := false;
  v_has_membership_row boolean := false;
  v_sub_allowed boolean := true;
  v_updated_id uuid;
  v_updated_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required to update school settings.'
      USING ERRCODE = '42501';
  END IF;

  IF p_school_id IS NULL THEN
    RAISE EXCEPTION 'School ID is required.'
      USING ERRCODE = '22023';
  END IF;

  IF p_name IS NULL OR p_name ~ E'[\\x00-\\x1F\\x7F]' THEN
    RAISE EXCEPTION 'School name contains invalid characters.'
      USING ERRCODE = '22023';
  END IF;

  v_clean_name := regexp_replace(btrim(p_name), E'\\s+', ' ', 'g');

  IF char_length(v_clean_name) < 2 OR char_length(v_clean_name) > 120 THEN
    RAISE EXCEPTION 'School name must be between 2 and 120 characters.'
      USING ERRCODE = '22023';
  END IF;

  -- Respect active workspace context when configured
  IF to_regprocedure('public.schoolflow_my_school_id()') IS NOT NULL THEN
    EXECUTE 'SELECT public.schoolflow_my_school_id()' INTO v_active_school_id;
    IF v_active_school_id IS NOT NULL AND v_active_school_id <> p_school_id THEN
      RAISE EXCEPTION 'Switch to this school workspace before updating its official name.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Check direct active school admin membership
  IF to_regclass('public.school_memberships') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.school_memberships sm
      WHERE sm.user_id = v_uid
        AND sm.school_id = p_school_id
        AND sm.status = 'active'
    ) INTO v_has_membership_row;

    SELECT EXISTS (
      SELECT 1
      FROM public.school_memberships sm
      WHERE sm.user_id = v_uid
        AND sm.school_id = p_school_id
        AND sm.role_key = 'admin'
        AND sm.status = 'active'
    ) INTO v_is_admin;
  END IF;

  -- Check organization owner/admin authority for the target school
  IF NOT v_is_admin
     AND to_regclass('public.organization_memberships') IS NOT NULL
     AND to_regclass('public.organizations') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.schools s
      JOIN public.organizations o ON o.id = s.organization_id
      JOIN public.organization_memberships om ON om.organization_id = o.id
      WHERE s.id = p_school_id
        AND o.status = 'active'
        AND om.user_id = v_uid
        AND om.status = 'active'
        AND om.role_key IN ('organization_owner', 'organization_admin')
    ) INTO v_is_admin;
  END IF;

  -- Legacy single-school profiles fallback ONLY when no school_memberships row exists for this user+school
  IF NOT v_is_admin AND NOT v_has_membership_row THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = v_uid
        AND p.school_id = p_school_id
        AND p.role = 'admin'
    ) INTO v_is_admin;
  END IF;

  IF NOT v_is_admin THEN
    RAISE EXCEPTION 'Only authorized school administrators can change the school''s official name.'
      USING ERRCODE = '42501';
  END IF;

  -- Enforce active subscription access if installed
  IF to_regprocedure('private.schoolflow_current_user_subscription_access_allowed(uuid)') IS NOT NULL THEN
    EXECUTE 'SELECT private.schoolflow_current_user_subscription_access_allowed($1)'
      INTO v_sub_allowed
      USING p_school_id;
    IF NOT coalesce(v_sub_allowed, false) THEN
      RAISE EXCEPTION 'Your school subscription is currently locked. Renew to update school settings.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  UPDATE public.schools AS s
  SET name = v_clean_name
  WHERE s.id = p_school_id
  RETURNING s.id, s.name
  INTO v_updated_id, v_updated_name;

  IF v_updated_id IS NULL THEN
    RAISE EXCEPTION 'School record not found.'
      USING ERRCODE = 'P0002';
  END IF;

  RETURN QUERY SELECT v_updated_id, v_updated_name;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_update_school_name(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_update_school_name(uuid, text) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
