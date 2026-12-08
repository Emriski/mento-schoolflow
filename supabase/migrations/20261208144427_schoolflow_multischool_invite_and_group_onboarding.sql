-- Extend the multi-tenant foundation to school-group creation and multi-school invites.
BEGIN;

CREATE OR REPLACE FUNCTION public.schoolflow_create_school_group(
  p_organization_name text,
  p_initial_school_name text,
  p_full_name text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email text := lower(coalesce((SELECT auth.jwt())->>'email',''));
  v_organization_id uuid;
  v_school_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id = v_uid AND u.email_confirmed_at IS NOT NULL
      AND lower(coalesce(u.email,'')) = v_email
  ) THEN RAISE EXCEPTION 'Verify your email address before creating a school group'; END IF;
  IF coalesce(trim(p_organization_name),'') = ''
     OR coalesce(trim(p_initial_school_name),'') = ''
     OR coalesce(trim(p_full_name),'') = '' THEN
    RAISE EXCEPTION 'Organisation name, initial school name and full name are required';
  END IF;

  INSERT INTO public.organizations(name, organization_type)
  VALUES (trim(p_organization_name), 'school_group') RETURNING id INTO v_organization_id;
  INSERT INTO public.schools(name, created_by, organization_id)
  VALUES (trim(p_initial_school_name), v_uid, v_organization_id) RETURNING id INTO v_school_id;

  -- Keep one legacy profile for the current portal; further schools use memberships.
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) THEN
    INSERT INTO public.profiles(id, school_id, full_name, role)
    VALUES (v_uid, v_school_id, trim(p_full_name), 'admin');
  END IF;

  INSERT INTO public.organization_memberships(organization_id, user_id, role_key, status)
  VALUES (v_organization_id, v_uid, 'organization_owner', 'active');
  INSERT INTO public.school_memberships(school_id, user_id, role_key, status)
  VALUES (v_school_id, v_uid, 'admin', 'active');

  RETURN jsonb_build_object('organization_id', v_organization_id, 'school_id', v_school_id,
    'organization_role', 'organization_owner', 'school_role', 'admin');
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_create_school_group(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_create_school_group(text, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_accept_invite(p_full_name text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_email text := lower(coalesce((SELECT auth.jwt())->>'email',''));
  v_inv public.school_invites%rowtype;
  v_organization_id uuid;
  v_existing_profile boolean;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Sign in first' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM auth.users u WHERE u.id = v_uid AND u.email_confirmed_at IS NOT NULL
      AND lower(coalesce(u.email,'')) = v_email
  ) THEN RAISE EXCEPTION 'Verify your email address before accepting a school invitation'; END IF;
  IF coalesce(trim(p_full_name),'') = '' THEN RAISE EXCEPTION 'Full name is required'; END IF;

  SELECT * INTO v_inv FROM public.school_invites
  WHERE lower(email) = v_email AND accepted_at IS NULL
  ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'No pending school invitation matches this signed-in email'; END IF;

  SELECT s.organization_id INTO v_organization_id
  FROM public.schools s WHERE s.id = v_inv.school_id AND s.organization_id IS NOT NULL;
  IF v_organization_id IS NULL THEN RAISE EXCEPTION 'The invited school is not linked to an organisation'; END IF;

  SELECT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) INTO v_existing_profile;
  IF NOT v_existing_profile THEN
    INSERT INTO public.profiles(id, school_id, full_name, role)
    VALUES (v_uid, v_inv.school_id, trim(p_full_name), v_inv.role);
  END IF;

  INSERT INTO public.organization_memberships(organization_id, user_id, role_key, status)
  VALUES (v_organization_id, v_uid, 'organization_member', 'active')
  ON CONFLICT (organization_id, user_id)
  DO UPDATE SET status = 'active', updated_at = now();

  INSERT INTO public.school_memberships(school_id, user_id, role_key, status)
  VALUES (v_inv.school_id, v_uid, v_inv.role, 'active')
  ON CONFLICT (school_id, user_id)
  DO UPDATE SET role_key = EXCLUDED.role_key, status = 'active', updated_at = now();

  UPDATE public.school_invites SET accepted_by = v_uid, accepted_at = now() WHERE id = v_inv.id;
  RETURN jsonb_build_object('school_id', v_inv.school_id, 'organization_id', v_organization_id,
    'role', v_inv.role, 'profile_created', NOT v_existing_profile);
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_accept_invite(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_accept_invite(text) TO authenticated;

COMMIT;
