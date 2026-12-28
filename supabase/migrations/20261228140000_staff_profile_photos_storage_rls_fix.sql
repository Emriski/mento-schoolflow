-- SchoolFlow: Staff Profile Photos Private Bucket, Table & Hardened Storage RLS Fix
-- Strictly additive, idempotent, and safe to re-run across Staging and Production.
--
-- Fixes HTTP 403 AccessDenied ("new row violates row-level security policy") on
-- storage.objects for private bucket `staff-profile-photos` (canonical path:
-- `{school_id}/{auth_uid}/{filename}`) without weakening security:
--   - Bucket remains PRIVATE (`public = false`, 2 MB limit, JPEG/PNG/WebP only)
--   - RLS remains ENABLED on both `storage.objects` and `public.staff_profile_photos`
--   - Never trusts `user_metadata` for authorization; authorizes strictly from
--     `public.school_memberships`, `public.organization_memberships`, and legacy
--     `public.profiles` / `public.schools.created_by`
--   - Supports all active staff roles (`admin`, `head_teacher`, `teacher`, `bursar`,
--     `finance`, `security`, `front_desk`, `staff`) plus organization admins
--     (`organization_owner`, `organization_admin`)
--   - Excludes `parent` and `student` accounts completely
--   - Enforces strict own-folder + school-tenant isolation across SELECT, INSERT,
--     UPDATE (required for `upsert: true`), and DELETE
--   - Preserves subscription enforcement on subscribed non-demo schools without
--     falsely blocking demo schools or unsubscribed staging workspaces
--   - Drops ONLY stale policies targeting `staff-profile-photos`; never touches
--     unrelated Storage buckets (`schoolflow-learn-files`, `schoolflow-radio-audio`, etc.)

BEGIN;

CREATE SCHEMA IF NOT EXISTS private;

-- ---------------------------------------------------------------------------
-- 1. Ensure private `staff-profile-photos` bucket exists with strict constraints
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'staff-profile-photos',
  'staff-profile-photos',
  false,
  2097152, -- 2 MB
  ARRAY['image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 2097152,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

-- ---------------------------------------------------------------------------
-- 2. Ensure `public.staff_profile_photos` table exists with tenant & timestamp columns
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_profile_photos (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  object_path text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, school_id)
);

ALTER TABLE public.staff_profile_photos
  ADD COLUMN IF NOT EXISTS school_id uuid REFERENCES public.schools(id) ON DELETE CASCADE;

ALTER TABLE public.staff_profile_photos
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.staff_profile_photos
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Drop legacy 20261222143947 CHECK constraint (`user_id/school_id/avatar`) that conflicted
-- with canonical `{school_id}/{user_id}/profile*.{jpg,png,webp}` paths, and install a
-- hardened constraint allowing canonical paths (plus legacy Staging avatar rows if present).
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.staff_profile_photos'::regclass
      AND contype = 'c'
      AND (
        pg_get_constraintdef(oid) ILIKE '%object_path%'
        OR conname IN (
          'staff_profile_photos_object_path_matches_owner',
          'staff_profile_photos_object_path_valid'
        )
      )
  LOOP
    EXECUTE format('ALTER TABLE public.staff_profile_photos DROP CONSTRAINT IF EXISTS %I', v_con.conname);
  END LOOP;
END $$;

ALTER TABLE public.staff_profile_photos
  ADD CONSTRAINT staff_profile_photos_object_path_valid
  CHECK (
    position('..' in object_path) = 0
    AND position('\' in object_path) = 0
    AND left(object_path, 1) <> '/'
    AND (
      (
        school_id IS NOT NULL
        AND lower(object_path) ~ (
          '^' || lower(school_id::text) || '/' || lower(user_id::text) || '/[a-z0-9._-]{1,120}\.(jpg|jpeg|png|webp)$'
        )
      )
      OR (
        school_id IS NOT NULL
        AND lower(object_path) = lower(user_id::text) || '/' || lower(school_id::text) || '/avatar'
      )
    )
  ) NOT VALID;

CREATE INDEX IF NOT EXISTS idx_staff_profile_photos_school_user
  ON public.staff_profile_photos (school_id, user_id);

CREATE OR REPLACE FUNCTION private.schoolflow_touch_staff_profile_photos_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_staff_profile_photos_touch ON public.staff_profile_photos;
CREATE TRIGGER trg_staff_profile_photos_touch
  BEFORE UPDATE ON public.staff_profile_photos
  FOR EACH ROW
  EXECUTE FUNCTION private.schoolflow_touch_staff_profile_photos_updated_at();

ALTER TABLE public.staff_profile_photos ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.staff_profile_photos FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_profile_photos TO authenticated;
GRANT ALL ON public.staff_profile_photos TO service_role;

-- ---------------------------------------------------------------------------
-- 3. Authoritative SECURITY DEFINER authorization helpers (never trust user_metadata)
-- ---------------------------------------------------------------------------

-- Returns true iff `p_user_id` is an active authorized staff member (or active
-- organization owner/admin) for `p_school_id`. Parents and students are excluded.
CREATE OR REPLACE FUNCTION private.schoolflow_is_active_staff_for_school(
  p_school_id uuid,
  p_user_id uuid DEFAULT (SELECT auth.uid())
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_has_membership_row boolean := false;
  v_is_active_staff_member boolean := false;
  v_staff_roles CONSTANT text[] := ARRAY[
    'admin',
    'head_teacher',
    'teacher',
    'bursar',
    'finance',
    'security',
    'front_desk',
    'staff'
  ];
BEGIN
  IF p_school_id IS NULL OR p_user_id IS NULL THEN
    RETURN false;
  END IF;

  -- Confirm target school exists
  IF NOT EXISTS (SELECT 1 FROM public.schools s WHERE s.id = p_school_id) THEN
    RETURN false;
  END IF;

  -- 1. Organization-level owners/admins have legitimate staff access across active org campuses
  IF to_regclass('public.organization_memberships') IS NOT NULL
     AND to_regclass('public.organizations') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.schools s
      JOIN public.organizations o
        ON o.id = s.organization_id
       AND o.status = 'active'
      JOIN public.organization_memberships om
        ON om.organization_id = o.id
       AND om.user_id = p_user_id
       AND om.status = 'active'
       AND lower(om.role_key) IN ('organization_owner', 'organization_admin')
      WHERE s.id = p_school_id
    ) THEN
      RETURN true;
    END IF;
  END IF;

  -- 2. Direct school membership is authoritative whenever a row exists for (school_id, user_id)
  IF to_regclass('public.school_memberships') IS NOT NULL THEN
    SELECT
      true,
      bool_or(sm.status = 'active' AND lower(sm.role_key) = ANY(v_staff_roles))
    INTO v_has_membership_row, v_is_active_staff_member
    FROM public.school_memberships sm
    WHERE sm.school_id = p_school_id
      AND sm.user_id = p_user_id;

    IF COALESCE(v_has_membership_row, false) THEN
      RETURN COALESCE(v_is_active_staff_member, false);
    END IF;
  END IF;

  -- 3. Legacy single-school fallback via public.profiles ONLY when no school_memberships row exists
  IF EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_user_id
      AND p.school_id = p_school_id
      AND lower(p.role) = ANY(v_staff_roles)
  ) THEN
    RETURN true;
  END IF;

  -- 4. Legacy school creator fallback ONLY when no school_memberships row exists and user is not parent/student
  IF EXISTS (
    SELECT 1
    FROM public.schools s
    WHERE s.id = p_school_id
      AND s.created_by = p_user_id
  ) AND NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_user_id
      AND lower(p.role) IN ('parent', 'student')
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- Returns true iff `p_user_id` holds at least one active staff or organization-admin membership.
-- Used ONLY for reading/cleaning up own legacy 2-segment `{user_id}/{filename}` paths and
-- validating UPDATE USING on single-row user_id table records during campus switches.
CREATE OR REPLACE FUNCTION private.schoolflow_has_any_active_staff_membership(
  p_user_id uuid DEFAULT (SELECT auth.uid())
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_staff_roles CONSTANT text[] := ARRAY[
    'admin',
    'head_teacher',
    'teacher',
    'bursar',
    'finance',
    'security',
    'front_desk',
    'staff'
  ];
BEGIN
  IF p_user_id IS NULL THEN
    RETURN false;
  END IF;

  IF to_regclass('public.organization_memberships') IS NOT NULL
     AND to_regclass('public.organizations') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.organization_memberships om
      JOIN public.organizations o
        ON o.id = om.organization_id
       AND o.status = 'active'
      WHERE om.user_id = p_user_id
        AND om.status = 'active'
        AND lower(om.role_key) IN ('organization_owner', 'organization_admin')
    ) THEN
      RETURN true;
    END IF;
  END IF;

  IF to_regclass('public.school_memberships') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.school_memberships sm
      WHERE sm.user_id = p_user_id
        AND sm.status = 'active'
        AND lower(sm.role_key) = ANY(v_staff_roles)
    ) THEN
      RETURN true;
    END IF;
  END IF;

  -- Legacy single-school fallback when user has a staff profile with no contradicting membership row
  IF EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = p_user_id
      AND p.school_id IS NOT NULL
      AND lower(p.role) = ANY(v_staff_roles)
      AND (
        to_regclass('public.school_memberships') IS NULL
        OR NOT EXISTS (
          SELECT 1
          FROM public.school_memberships sm
          WHERE sm.user_id = p_user_id
            AND sm.school_id = p.school_id
        )
      )
  ) THEN
    RETURN true;
  END IF;

  RETURN false;
END;
$$;

-- Preserves subscription access enforcement on subscribed non-demo schools while allowing
-- demo schools and unsubscribed staging/sandbox tenants to operate cleanly.
CREATE OR REPLACE FUNCTION private.schoolflow_staff_photo_subscription_ok(p_school_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF p_school_id IS NULL OR (SELECT auth.uid()) IS NULL THEN
    RETURN false;
  END IF;

  -- Demo schools remain operational
  IF EXISTS (
    SELECT 1
    FROM public.schools s
    WHERE s.id = p_school_id
      AND COALESCE(s.is_demo, false) = true
  ) THEN
    RETURN true;
  END IF;

  -- If billing table is not present or school has no subscription row, allow active staff
  IF to_regclass('public.school_subscriptions') IS NULL THEN
    RETURN true;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.school_subscriptions sub
    WHERE sub.school_id = p_school_id
  ) THEN
    RETURN true;
  END IF;

  -- Delegate to existing authoritative subscription access helper when installed
  IF to_regprocedure('private.schoolflow_subscription_access_allowed(uuid)') IS NOT NULL THEN
    RETURN private.schoolflow_subscription_access_allowed(p_school_id);
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.school_subscriptions s
    WHERE s.school_id = p_school_id
      AND (
        (s.plan_code = 'trial' AND s.trial_ends_at > now())
        OR (
          s.plan_code IN ('monthly', 'annual')
          AND s.current_period_end IS NOT NULL
          AND s.current_period_end + make_interval(days => COALESCE(s.grace_days, 0)) >= now()
        )
      )
  );
END;
$$;

-- Validates whether the authenticated caller may access or write `p_object_name`
-- inside private bucket `staff-profile-photos`.
-- Canonical path (required for all INSERT/UPDATE): `{school_id}/{auth_uid}/{filename}`
-- Legacy path (allowed ONLY for SELECT/DELETE cleanup): `{auth_uid}/{filename}`
CREATE OR REPLACE FUNCTION private.schoolflow_staff_photo_object_allowed(
  p_object_name text,
  p_allow_legacy_user_prefix boolean DEFAULT false,
  p_enforce_subscription boolean DEFAULT false
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_parts text[];
  v_school_id uuid;
  v_folder_uid uuid;
  v_filename text;
  v_uuid_re CONSTANT text := '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';
  v_file_re CONSTANT text := '^[A-Za-z0-9._-]{1,120}\.(jpg|jpeg|png|webp)$';
BEGIN
  IF v_uid IS NULL OR p_object_name IS NULL OR length(trim(p_object_name)) = 0 THEN
    RETURN false;
  END IF;

  -- Reject leading/trailing slashes, traversal sequences, or Windows separators
  IF left(p_object_name, 1) = '/'
     OR right(p_object_name, 1) = '/'
     OR position('..' in p_object_name) > 0
     OR position('\' in p_object_name) > 0 THEN
    RETURN false;
  END IF;

  v_parts := string_to_array(p_object_name, '/');

  -- Canonical 3-segment multi-tenant path: {school_id}/{user_id}/{filename}
  -- (Plus legacy 20261222143947 Staging path `{user_id}/{school_id}/avatar` for SELECT/DELETE cleanup ONLY)
  IF array_length(v_parts, 1) = 3 THEN
    IF v_parts[1] !~ v_uuid_re OR v_parts[2] !~ v_uuid_re THEN
      RETURN false;
    END IF;
    v_filename := v_parts[3];

    -- Legacy 20261222143947 path: {auth_uid}/{school_id}/avatar (or image filename) — READ/DELETE ONLY
    IF p_allow_legacy_user_prefix
       AND v_parts[1]::uuid = v_uid
       AND (lower(v_filename) = 'avatar' OR v_filename ~* v_file_re) THEN
      v_school_id := v_parts[2]::uuid;
      RETURN private.schoolflow_is_active_staff_for_school(v_school_id, v_uid);
    END IF;

    IF v_filename !~* v_file_re THEN
      RETURN false;
    END IF;

    v_school_id := v_parts[1]::uuid;
    v_folder_uid := v_parts[2]::uuid;

    -- Strict own-folder enforcement: staff can ONLY touch their own auth.uid() folder
    IF v_folder_uid <> v_uid THEN
      RETURN false;
    END IF;

    -- Strict active staff + tenant isolation enforcement
    IF NOT private.schoolflow_is_active_staff_for_school(v_school_id, v_uid) THEN
      RETURN false;
    END IF;

    IF p_enforce_subscription AND NOT private.schoolflow_staff_photo_subscription_ok(v_school_id) THEN
      RETURN false;
    END IF;

    RETURN true;
  END IF;

  -- Legacy 2-segment path: {user_id}/{filename} (read/delete cleanup ONLY; never INSERT/UPDATE)
  IF p_allow_legacy_user_prefix AND array_length(v_parts, 1) = 2 THEN
    IF v_parts[1] !~ v_uuid_re THEN
      RETURN false;
    END IF;
    v_filename := v_parts[2];
    IF v_filename !~* v_file_re THEN
      RETURN false;
    END IF;

    v_folder_uid := v_parts[1]::uuid;
    IF v_folder_uid <> v_uid THEN
      RETURN false;
    END IF;

    RETURN private.schoolflow_has_any_active_staff_membership(v_uid);
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_is_active_staff_for_school(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_is_active_staff_for_school(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.schoolflow_has_any_active_staff_membership(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_has_any_active_staff_membership(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.schoolflow_staff_photo_subscription_ok(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_staff_photo_subscription_ok(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.schoolflow_staff_photo_object_allowed(text, boolean, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_staff_photo_object_allowed(text, boolean, boolean) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Surgically remove ONLY stale `staff-profile-photos` policies on storage.objects
--    (leaves all unrelated bucket policies completely untouched)
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_pol record;
BEGIN
  FOR v_pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND (
        COALESCE(qual, '') ILIKE '%staff-profile-photos%'
        OR COALESCE(with_check, '') ILIKE '%staff-profile-photos%'
        OR policyname ILIKE 'staff_profile_photos_%'
      )
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON storage.objects', v_pol.policyname);
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Create all four consistent Storage RLS policies on `storage.objects`
--    Supports initial upload (`INSERT`), photo replacement (`upsert: true` ->
--    `SELECT` + `INSERT` + `UPDATE`), signed URL reads (`SELECT`), and cleanup (`DELETE`).
-- ---------------------------------------------------------------------------
CREATE POLICY "staff_profile_photos_storage_select"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'staff-profile-photos'
    AND private.schoolflow_staff_photo_object_allowed(name, true, false)
  );

CREATE POLICY "staff_profile_photos_storage_insert"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'staff-profile-photos'
    AND private.schoolflow_staff_photo_object_allowed(name, false, true)
  );

CREATE POLICY "staff_profile_photos_storage_update"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'staff-profile-photos'
    AND private.schoolflow_staff_photo_object_allowed(name, false, true)
  )
  WITH CHECK (
    bucket_id = 'staff-profile-photos'
    AND private.schoolflow_staff_photo_object_allowed(name, false, true)
  );

CREATE POLICY "staff_profile_photos_storage_delete"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'staff-profile-photos'
    AND private.schoolflow_staff_photo_object_allowed(name, true, false)
  );

-- ---------------------------------------------------------------------------
-- 6. Hardened RLS policies on `public.staff_profile_photos`
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_pol record;
BEGIN
  FOR v_pol IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'staff_profile_photos'
  LOOP
    EXECUTE format('DROP POLICY IF EXISTS %I ON public.staff_profile_photos', v_pol.policyname);
  END LOOP;
END $$;

CREATE POLICY "staff_profile_photos_table_select"
  ON public.staff_profile_photos
  FOR SELECT
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND (
      (school_id IS NOT NULL AND private.schoolflow_is_active_staff_for_school(school_id, (SELECT auth.uid())))
      OR (school_id IS NULL AND private.schoolflow_has_any_active_staff_membership((SELECT auth.uid())))
    )
  );

CREATE POLICY "staff_profile_photos_table_insert"
  ON public.staff_profile_photos
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND school_id IS NOT NULL
    AND private.schoolflow_is_active_staff_for_school(school_id, (SELECT auth.uid()))
    AND private.schoolflow_staff_photo_subscription_ok(school_id)
    AND private.schoolflow_staff_photo_object_allowed(object_path, false, true)
    AND lower(split_part(object_path, '/', 1)) = lower(school_id::text)
  );

CREATE POLICY "staff_profile_photos_table_update"
  ON public.staff_profile_photos
  FOR UPDATE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND (
      (school_id IS NOT NULL AND private.schoolflow_is_active_staff_for_school(school_id, (SELECT auth.uid())))
      OR (school_id IS NULL AND private.schoolflow_has_any_active_staff_membership((SELECT auth.uid())))
    )
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND school_id IS NOT NULL
    AND private.schoolflow_is_active_staff_for_school(school_id, (SELECT auth.uid()))
    AND private.schoolflow_staff_photo_subscription_ok(school_id)
    AND private.schoolflow_staff_photo_object_allowed(object_path, false, true)
    AND lower(split_part(object_path, '/', 1)) = lower(school_id::text)
  );

CREATE POLICY "staff_profile_photos_table_delete"
  ON public.staff_profile_photos
  FOR DELETE
  TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND (
      (school_id IS NOT NULL AND private.schoolflow_is_active_staff_for_school(school_id, (SELECT auth.uid())))
      OR (school_id IS NULL AND private.schoolflow_has_any_active_staff_membership((SELECT auth.uid())))
    )
  );

COMMIT;

NOTIFY pgrst, 'reload schema';
