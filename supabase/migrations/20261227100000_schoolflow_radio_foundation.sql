-- SchoolFlow Radio — Phase 2 Foundation Schema, Atomic Floor Locking, Presence & RLS
-- Strictly additive & idempotent. Safe for Staging first; never destructive.
-- Scope: All active school staff roles (admin, head_teacher, teacher, finance, bursar, security, front_desk, staff).
-- Parents and students are explicitly excluded from all Radio tables, RPCs, and Realtime topics.

BEGIN;

-- 1. Expand school_memberships.role_key to support bursar, security, and front_desk alongside existing roles
DO $$
DECLARE
  v_conname text;
BEGIN
  IF to_regclass('public.school_memberships') IS NOT NULL THEN
    FOR v_conname IN
      SELECT c.conname
      FROM pg_constraint c
      WHERE c.conrelid = 'public.school_memberships'::regclass
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%role_key%'
    LOOP
      EXECUTE format('ALTER TABLE public.school_memberships DROP CONSTRAINT IF EXISTS %I', v_conname);
    END LOOP;

    ALTER TABLE public.school_memberships
      ADD CONSTRAINT school_memberships_role_key_check
      CHECK (
        role_key IN (
          'admin',
          'head_teacher',
          'teacher',
          'finance',
          'bursar',
          'security',
          'front_desk',
          'staff',
          'parent',
          'student'
        )
      );
  END IF;
END $$;

-- 2. Expand school_notifications.event_type to include Radio notification events
DO $$
DECLARE
  v_conname text;
BEGIN
  IF to_regclass('public.school_notifications') IS NOT NULL THEN
    FOR v_conname IN
      SELECT c.conname
      FROM pg_constraint c
      WHERE c.conrelid = 'public.school_notifications'::regclass
        AND c.contype = 'c'
        AND pg_get_constraintdef(c.oid) ILIKE '%event_type%'
    LOOP
      EXECUTE format('ALTER TABLE public.school_notifications DROP CONSTRAINT IF EXISTS %I', v_conname);
    END LOOP;

    ALTER TABLE public.school_notifications
      ADD CONSTRAINT school_notifications_event_type_check
      CHECK (
        event_type IN (
          'meeting_started',
          'meeting_invited',
          'radio_private_call',
          'radio_broadcast',
          'radio_voice_note'
        )
      );
  END IF;
END $$;

-- 3. Private RBAC helpers for SchoolFlow Radio (strictly staff-only, tenant-isolated)
CREATE OR REPLACE FUNCTION private.schoolflow_radio_user_role(p_school_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS text
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_role text;
BEGIN
  IF p_school_id IS NULL OR p_user_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF to_regclass('public.school_memberships') IS NOT NULL THEN
    SELECT lower(sm.role_key) INTO v_role
    FROM public.school_memberships sm
    WHERE sm.school_id = p_school_id
      AND sm.user_id = p_user_id
      AND sm.status = 'active'
    LIMIT 1;
    IF v_role IS NOT NULL THEN
      RETURN v_role;
    END IF;
  END IF;

  SELECT lower(p.role) INTO v_role
  FROM public.profiles p
  WHERE p.id = p_user_id
    AND p.school_id = p_school_id
  LIMIT 1;

  RETURN v_role;
END;
$$;

CREATE OR REPLACE FUNCTION private.schoolflow_is_radio_staff(p_school_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    private.schoolflow_radio_user_role(p_school_id, p_user_id) IN (
      'admin',
      'head_teacher',
      'teacher',
      'finance',
      'bursar',
      'security',
      'front_desk',
      'staff'
    ),
    false
  );
$$;

CREATE OR REPLACE FUNCTION private.schoolflow_is_radio_leadership(p_school_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(
    private.schoolflow_radio_user_role(p_school_id, p_user_id) IN ('admin', 'head_teacher'),
    false
  );
$$;

REVOKE ALL ON FUNCTION private.schoolflow_radio_user_role(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.schoolflow_is_radio_staff(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.schoolflow_is_radio_leadership(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_radio_user_role(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.schoolflow_is_radio_staff(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.schoolflow_is_radio_leadership(uuid, uuid) TO authenticated, service_role;

-- 4. Per-school Radio settings (admin-configurable voice-message retention, default 30 days)
CREATE TABLE IF NOT EXISTS public.school_radio_settings (
  school_id uuid PRIMARY KEY REFERENCES public.schools(id) ON DELETE CASCADE,
  voice_retention_days integer NOT NULL DEFAULT 30 CHECK (voice_retention_days BETWEEN 1 AND 365),
  allow_teacher_groups boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Radio channels (private 1:1, group department/colleague, and school-wide broadcast)
CREATE TABLE IF NOT EXISTS public.radio_channels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  channel_type text NOT NULL CHECK (channel_type IN ('private', 'group', 'broadcast')),
  channel_category text NOT NULL DEFAULT 'colleague' CHECK (channel_category IN ('private', 'department', 'colleague', 'broadcast')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  description text CHECK (description IS NULL OR length(description) <= 240),
  slug text,
  direct_pair_key text,
  allow_teachers_talk boolean NOT NULL DEFAULT true,
  emergency_override_dnd boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT radio_channels_broadcast_emergency_check CHECK (
    emergency_override_dnd = false OR channel_type = 'broadcast'
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_radio_channels_school_slug
  ON public.radio_channels (school_id, slug)
  WHERE slug IS NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_radio_channels_direct_pair
  ON public.radio_channels (school_id, direct_pair_key)
  WHERE channel_type = 'private' AND direct_pair_key IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_radio_channels_school_type
  ON public.radio_channels (school_id, channel_type, is_archived, updated_at DESC);

-- 6. Radio channel memberships (private & group participants)
CREATE TABLE IF NOT EXISTS public.radio_channel_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES public.radio_channels(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  member_role text NOT NULL DEFAULT 'member' CHECK (member_role IN ('owner', 'moderator', 'speaker', 'listener', 'member')),
  muted boolean NOT NULL DEFAULT false,
  last_read_at timestamptz,
  added_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (channel_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_radio_channel_members_user_school
  ON public.radio_channel_members (user_id, school_id, channel_id);

CREATE INDEX IF NOT EXISTS idx_radio_channel_members_channel
  ON public.radio_channel_members (channel_id, school_id);

-- 7. Server-authoritative atomic channel floor-control locks (1 row per channel)
CREATE TABLE IF NOT EXISTS public.radio_channel_locks (
  channel_id uuid PRIMARY KEY REFERENCES public.radio_channels(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  active_speaker_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  active_speaker_name text,
  active_speaker_role text,
  transmission_id uuid,
  floor_epoch bigint NOT NULL DEFAULT 0,
  is_emergency boolean NOT NULL DEFAULT false,
  transport_mode text NOT NULL DEFAULT 'webrtc' CHECK (transport_mode IN ('webrtc', 'ptt_burst')),
  locked_at timestamptz,
  lock_expires_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_radio_channel_locks_school
  ON public.radio_channel_locks (school_id, lock_expires_at DESC);

-- 8. Persistent staff radio presence / availability (available | busy | unavailable)
CREATE TABLE IF NOT EXISTS public.staff_radio_presence (
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  availability text NOT NULL DEFAULT 'available' CHECK (availability IN ('available', 'busy', 'unavailable')),
  status_note text CHECK (status_note IS NULL OR length(status_note) <= 80),
  active_channel_id uuid REFERENCES public.radio_channels(id) ON DELETE SET NULL,
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_staff_radio_presence_school
  ON public.staff_radio_presence (school_id, updated_at DESC);

-- 9. Lightweight transmission governance audit (metadata only; live audio is NEVER recorded by default)
CREATE TABLE IF NOT EXISTS public.radio_transmission_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES public.radio_channels(id) ON DELETE CASCADE,
  speaker_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  transmission_id uuid,
  transmission_type text NOT NULL CHECK (transmission_type IN ('live_ptt', 'broadcast', 'emergency_broadcast', 'voice_note')),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  duration_ms integer CHECK (duration_ms IS NULL OR duration_ms >= 0)
);

CREATE INDEX IF NOT EXISTS idx_radio_transmission_audit_school
  ON public.radio_transmission_audit (school_id, started_at DESC);

-- 10. Channel access helper (broadcast readable by all active same-school staff; private/group by membership only)
CREATE OR REPLACE FUNCTION private.schoolflow_can_access_radio_channel(
  p_channel_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.radio_channels c
    WHERE c.id = p_channel_id
      AND private.schoolflow_is_radio_staff(c.school_id, p_user_id)
      AND (
        c.channel_type = 'broadcast'
        OR EXISTS (
          SELECT 1
          FROM public.radio_channel_members m
          WHERE m.channel_id = c.id
            AND m.school_id = c.school_id
            AND m.user_id = p_user_id
        )
      )
  );
$$;

CREATE OR REPLACE FUNCTION private.schoolflow_can_transmit_radio_channel(
  p_channel_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.radio_channels c
    WHERE c.id = p_channel_id
      AND c.is_archived = false
      AND private.schoolflow_is_radio_staff(c.school_id, p_user_id)
      AND (
        (
          c.channel_type = 'broadcast'
          AND private.schoolflow_is_radio_leadership(c.school_id, p_user_id)
        )
        OR (
          c.channel_type IN ('private', 'group')
          AND EXISTS (
            SELECT 1
            FROM public.radio_channel_members m
            WHERE m.channel_id = c.id
              AND m.school_id = c.school_id
              AND m.user_id = p_user_id
              AND m.member_role <> 'listener'
          )
        )
      )
  );
$$;

REVOKE ALL ON FUNCTION private.schoolflow_can_access_radio_channel(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.schoolflow_can_transmit_radio_channel(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_can_access_radio_channel(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.schoolflow_can_transmit_radio_channel(uuid, uuid) TO authenticated, service_role;

-- 11. Enable RLS on all Radio tables
ALTER TABLE public.school_radio_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radio_channels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radio_channel_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radio_channel_locks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_radio_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radio_transmission_audit ENABLE ROW LEVEL SECURITY;

-- school_radio_settings policies
DROP POLICY IF EXISTS school_radio_settings_select_staff ON public.school_radio_settings;
CREATE POLICY school_radio_settings_select_staff ON public.school_radio_settings
  FOR SELECT TO authenticated
  USING (private.schoolflow_is_radio_staff(school_id));

DROP POLICY IF EXISTS school_radio_settings_manage_leadership ON public.school_radio_settings;
CREATE POLICY school_radio_settings_manage_leadership ON public.school_radio_settings
  FOR ALL TO authenticated
  USING (
    private.schoolflow_is_radio_leadership(school_id)
    AND private.schoolflow_subscription_access_allowed(school_id)
  )
  WITH CHECK (
    private.schoolflow_is_radio_leadership(school_id)
    AND private.schoolflow_subscription_access_allowed(school_id)
  );

-- radio_channels policies
DROP POLICY IF EXISTS radio_channels_select_authorized ON public.radio_channels;
CREATE POLICY radio_channels_select_authorized ON public.radio_channels
  FOR SELECT TO authenticated
  USING (private.schoolflow_can_access_radio_channel(id));

DROP POLICY IF EXISTS radio_channels_insert_authorized ON public.radio_channels;
CREATE POLICY radio_channels_insert_authorized ON public.radio_channels
  FOR INSERT TO authenticated
  WITH CHECK (
    created_by = (SELECT auth.uid())
    AND private.schoolflow_is_radio_staff(school_id)
    AND private.schoolflow_subscription_access_allowed(school_id)
    AND (
      (channel_type = 'broadcast' AND private.schoolflow_is_radio_leadership(school_id))
      OR (channel_type = 'group' AND channel_category = 'department' AND private.schoolflow_is_radio_leadership(school_id))
      OR (channel_type = 'group' AND channel_category = 'colleague' AND private.schoolflow_radio_user_role(school_id) IN ('admin', 'head_teacher', 'teacher'))
      OR (channel_type = 'private' AND channel_category = 'private')
    )
  );

DROP POLICY IF EXISTS radio_channels_update_authorized ON public.radio_channels;
CREATE POLICY radio_channels_update_authorized ON public.radio_channels
  FOR UPDATE TO authenticated
  USING (
    private.schoolflow_is_radio_staff(school_id)
    AND private.schoolflow_subscription_access_allowed(school_id)
    AND (
      private.schoolflow_is_radio_leadership(school_id)
      OR (channel_type = 'group' AND created_by = (SELECT auth.uid()))
    )
  )
  WITH CHECK (
    private.schoolflow_is_radio_staff(school_id)
    AND (
      private.schoolflow_is_radio_leadership(school_id)
      OR (channel_type = 'group' AND channel_category = 'colleague' AND emergency_override_dnd = false)
    )
  );

-- radio_channel_members policies
DROP POLICY IF EXISTS radio_channel_members_select_authorized ON public.radio_channel_members;
CREATE POLICY radio_channel_members_select_authorized ON public.radio_channel_members
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_is_radio_staff(school_id)
    AND private.schoolflow_can_access_radio_channel(channel_id)
  );

DROP POLICY IF EXISTS radio_channel_members_insert_authorized ON public.radio_channel_members;
CREATE POLICY radio_channel_members_insert_authorized ON public.radio_channel_members
  FOR INSERT TO authenticated
  WITH CHECK (
    private.schoolflow_is_radio_staff(school_id)
    AND private.schoolflow_is_radio_staff(school_id, user_id)
    AND private.schoolflow_subscription_access_allowed(school_id)
    AND (
      private.schoolflow_is_radio_leadership(school_id)
      OR EXISTS (
        SELECT 1
        FROM public.radio_channels c
        WHERE c.id = radio_channel_members.channel_id
          AND c.school_id = radio_channel_members.school_id
          AND c.created_by = (SELECT auth.uid())
          AND c.channel_type IN ('private', 'group')
      )
      OR EXISTS (
        SELECT 1
        FROM public.radio_channel_members existing_m
        WHERE existing_m.channel_id = radio_channel_members.channel_id
          AND existing_m.school_id = radio_channel_members.school_id
          AND existing_m.user_id = (SELECT auth.uid())
          AND existing_m.member_role IN ('owner', 'moderator')
      )
    )
  );

DROP POLICY IF EXISTS radio_channel_members_update_own ON public.radio_channel_members;
CREATE POLICY radio_channel_members_update_own ON public.radio_channel_members
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND private.schoolflow_is_radio_staff(school_id))
  WITH CHECK (user_id = (SELECT auth.uid()) AND private.schoolflow_is_radio_staff(school_id));

DROP POLICY IF EXISTS radio_channel_members_delete_authorized ON public.radio_channel_members;
CREATE POLICY radio_channel_members_delete_authorized ON public.radio_channel_members
  FOR DELETE TO authenticated
  USING (
    private.schoolflow_is_radio_staff(school_id)
    AND (
      user_id = (SELECT auth.uid())
      OR private.schoolflow_is_radio_leadership(school_id)
      OR EXISTS (
        SELECT 1
        FROM public.radio_channel_members existing_m
        WHERE existing_m.channel_id = radio_channel_members.channel_id
          AND existing_m.school_id = radio_channel_members.school_id
          AND existing_m.user_id = (SELECT auth.uid())
          AND existing_m.member_role IN ('owner', 'moderator')
      )
    )
  );

-- radio_channel_locks policies (READ-ONLY for authenticated clients; ALL mutations go through atomic SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS radio_channel_locks_select_authorized ON public.radio_channel_locks;
CREATE POLICY radio_channel_locks_select_authorized ON public.radio_channel_locks
  FOR SELECT TO authenticated
  USING (private.schoolflow_can_access_radio_channel(channel_id));

-- staff_radio_presence policies
DROP POLICY IF EXISTS staff_radio_presence_select_school_staff ON public.staff_radio_presence;
CREATE POLICY staff_radio_presence_select_school_staff ON public.staff_radio_presence
  FOR SELECT TO authenticated
  USING (private.schoolflow_is_radio_staff(school_id));

DROP POLICY IF EXISTS staff_radio_presence_upsert_own ON public.staff_radio_presence;
CREATE POLICY staff_radio_presence_upsert_own ON public.staff_radio_presence
  FOR INSERT TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND private.schoolflow_is_radio_staff(school_id)
  );

DROP POLICY IF EXISTS staff_radio_presence_update_own ON public.staff_radio_presence;
CREATE POLICY staff_radio_presence_update_own ON public.staff_radio_presence
  FOR UPDATE TO authenticated
  USING (user_id = (SELECT auth.uid()) AND private.schoolflow_is_radio_staff(school_id))
  WITH CHECK (user_id = (SELECT auth.uid()) AND private.schoolflow_is_radio_staff(school_id));

-- radio_transmission_audit policies (leadership read, RPC write)
DROP POLICY IF EXISTS radio_transmission_audit_select_leadership ON public.radio_transmission_audit;
CREATE POLICY radio_transmission_audit_select_leadership ON public.radio_transmission_audit
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_is_radio_leadership(school_id)
    OR speaker_user_id = (SELECT auth.uid())
  );

-- Grants (strictly revoke anon; keep locks & audit mutation-locked to RPC/service_role)
REVOKE ALL ON public.school_radio_settings FROM PUBLIC, anon;
REVOKE ALL ON public.radio_channels FROM PUBLIC, anon;
REVOKE ALL ON public.radio_channel_members FROM PUBLIC, anon;
REVOKE ALL ON public.radio_channel_locks FROM PUBLIC, anon;
REVOKE ALL ON public.staff_radio_presence FROM PUBLIC, anon;
REVOKE ALL ON public.radio_transmission_audit FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE ON public.school_radio_settings TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.radio_channels TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.radio_channel_members TO authenticated;
GRANT SELECT ON public.radio_channel_locks TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.staff_radio_presence TO authenticated;
GRANT SELECT ON public.radio_transmission_audit TO authenticated;

GRANT ALL ON public.school_radio_settings, public.radio_channels, public.radio_channel_members, public.radio_channel_locks, public.staff_radio_presence, public.radio_transmission_audit TO service_role;

-- 12. Staff directory RPC covering ALL authorized active staff roles in the active school
CREATE OR REPLACE FUNCTION public.schoolflow_radio_staff_directory(p_school_id uuid DEFAULT NULL)
RETURNS TABLE (
  user_id uuid,
  full_name text,
  role_key text,
  availability text,
  status_note text,
  last_seen_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_school_id uuid := COALESCE(p_school_id, public.schoolflow_my_school_id());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required.' USING ERRCODE = '42501';
  END IF;
  IF v_school_id IS NULL OR NOT private.schoolflow_is_radio_staff(v_school_id, v_uid) THEN
    RAISE EXCEPTION 'Only authorized school staff can access SchoolFlow Radio.' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH school_staff AS (
    SELECT
      sm.user_id AS uid,
      lower(sm.role_key) AS rkey
    FROM public.school_memberships sm
    WHERE sm.school_id = v_school_id
      AND sm.status = 'active'
      AND lower(sm.role_key) IN ('admin', 'head_teacher', 'teacher', 'finance', 'bursar', 'security', 'front_desk', 'staff')
    UNION
    SELECT
      p.id AS uid,
      lower(p.role) AS rkey
    FROM public.profiles p
    WHERE p.school_id = v_school_id
      AND lower(p.role) IN ('admin', 'head_teacher', 'teacher', 'finance', 'bursar', 'security', 'front_desk', 'staff')
      AND NOT EXISTS (
        SELECT 1 FROM public.school_memberships sm2
        WHERE sm2.school_id = v_school_id AND sm2.user_id = p.id
      )
  )
  SELECT DISTINCT ON (ss.uid)
    ss.uid AS user_id,
    COALESCE(NULLIF(btrim(p.full_name), ''), 'Staff Member') AS full_name,
    ss.rkey AS role_key,
    COALESCE(rp.availability, 'available') AS availability,
    rp.status_note,
    rp.last_seen_at
  FROM school_staff ss
  LEFT JOIN public.profiles p ON p.id = ss.uid
  LEFT JOIN public.staff_radio_presence rp ON rp.school_id = v_school_id AND rp.user_id = ss.uid
  ORDER BY ss.uid, full_name;
END;
$$;

-- 13. Ensure deterministic 1:1 Private Radio channel between two verified same-school staff members
CREATE OR REPLACE FUNCTION public.schoolflow_radio_ensure_private_channel(
  p_school_id uuid,
  p_target_user_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_pair_key text;
  v_channel_id uuid;
  v_target_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required.' USING ERRCODE = '42501';
  END IF;
  IF p_school_id IS NULL OR NOT private.schoolflow_is_radio_staff(p_school_id, v_uid) THEN
    RAISE EXCEPTION 'Only authorized school staff can use SchoolFlow Radio.' USING ERRCODE = '42501';
  END IF;
  IF NOT private.schoolflow_subscription_access_allowed(p_school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive.' USING ERRCODE = '42501';
  END IF;
  IF p_target_user_id IS NULL OR p_target_user_id = v_uid THEN
    RAISE EXCEPTION 'Choose another staff colleague to open Private Radio.' USING ERRCODE = '22023';
  END IF;
  IF NOT private.schoolflow_is_radio_staff(p_school_id, p_target_user_id) THEN
    RAISE EXCEPTION 'Selected colleague was not found in your school.' USING ERRCODE = '42501';
  END IF;

  v_pair_key := CASE
    WHEN v_uid::text < p_target_user_id::text THEN v_uid::text || ':' || p_target_user_id::text
    ELSE p_target_user_id::text || ':' || v_uid::text
  END;

  SELECT c.id INTO v_channel_id
  FROM public.radio_channels c
  WHERE c.school_id = p_school_id
    AND c.channel_type = 'private'
    AND c.direct_pair_key = v_pair_key
  LIMIT 1;

  IF v_channel_id IS NULL THEN
    SELECT COALESCE(NULLIF(btrim(p.full_name), ''), 'Direct Radio') INTO v_target_name
    FROM public.profiles p WHERE p.id = p_target_user_id LIMIT 1;

    INSERT INTO public.radio_channels (
      school_id, channel_type, channel_category, name, direct_pair_key, created_by
    )
    VALUES (
      p_school_id, 'private', 'private', COALESCE(v_target_name, 'Direct Radio'), v_pair_key, v_uid
    )
    ON CONFLICT (school_id, direct_pair_key) WHERE channel_type = 'private' AND direct_pair_key IS NOT NULL
    DO UPDATE SET updated_at = now()
    RETURNING id INTO v_channel_id;
  END IF;

  INSERT INTO public.radio_channel_members (school_id, channel_id, user_id, member_role, added_by)
  VALUES
    (p_school_id, v_channel_id, v_uid, 'member', v_uid),
    (p_school_id, v_channel_id, p_target_user_id, 'member', v_uid)
  ON CONFLICT (channel_id, user_id) DO NOTHING;

  INSERT INTO public.radio_channel_locks (channel_id, school_id)
  VALUES (v_channel_id, p_school_id)
  ON CONFLICT (channel_id) DO NOTHING;

  RETURN v_channel_id;
END;
$$;

-- 14. Ensure school-wide Broadcast channel exists for a school
CREATE OR REPLACE FUNCTION public.schoolflow_radio_ensure_broadcast_channel(p_school_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_channel_id uuid;
BEGIN
  IF v_uid IS NULL OR p_school_id IS NULL OR NOT private.schoolflow_is_radio_staff(p_school_id, v_uid) THEN
    RAISE EXCEPTION 'Only authorized school staff can access School-Wide Broadcast.' USING ERRCODE = '42501';
  END IF;

  SELECT c.id INTO v_channel_id
  FROM public.radio_channels c
  WHERE c.school_id = p_school_id
    AND c.channel_type = 'broadcast'
    AND c.slug = 'school-broadcast'
  LIMIT 1;

  IF v_channel_id IS NULL THEN
    INSERT INTO public.radio_channels (
      school_id,
      channel_type,
      channel_category,
      name,
      description,
      slug,
      allow_teachers_talk,
      emergency_override_dnd,
      created_by
    )
    VALUES (
      p_school_id,
      'broadcast',
      'broadcast',
      'School-Wide Broadcast',
      'Official all-staff announcements and emergency intercom from school leadership.',
      'school-broadcast',
      false,
      true,
      v_uid
    )
    ON CONFLICT (school_id, slug) WHERE slug IS NOT NULL
    DO UPDATE SET updated_at = now()
    RETURNING id INTO v_channel_id;
  END IF;

  INSERT INTO public.radio_channel_locks (channel_id, school_id)
  VALUES (v_channel_id, p_school_id)
  ON CONFLICT (channel_id) DO NOTHING;

  RETURN v_channel_id;
END;
$$;

-- 15. Atomic server-authoritative Push-to-Talk floor acquisition (SELECT ... FOR UPDATE)
CREATE OR REPLACE FUNCTION public.schoolflow_radio_acquire_floor(
  p_channel_id uuid,
  p_lease_seconds integer DEFAULT 45,
  p_is_emergency boolean DEFAULT false,
  p_transport_mode text DEFAULT 'webrtc'
)
RETURNS TABLE (
  acquired boolean,
  channel_id uuid,
  transmission_id uuid,
  floor_epoch bigint,
  active_speaker_user_id uuid,
  active_speaker_name text,
  active_speaker_role text,
  is_emergency boolean,
  lock_expires_at timestamptz,
  reason text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_channel record;
  v_lock record;
  v_role text;
  v_name text;
  v_lease integer := GREATEST(10, LEAST(COALESCE(p_lease_seconds, 45), 60));
  v_transport text := CASE WHEN p_transport_mode = 'ptt_burst' THEN 'ptt_burst' ELSE 'webrtc' END;
  v_emergency boolean := false;
  v_tx_id uuid := gen_random_uuid();
  v_now timestamptz := now();
  v_expires timestamptz := v_now + make_interval(secs => v_lease);
  v_new_epoch bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required.' USING ERRCODE = '42501';
  END IF;

  SELECT c.* INTO v_channel
  FROM public.radio_channels c
  WHERE c.id = p_channel_id
  LIMIT 1;

  IF v_channel.id IS NULL THEN
    RAISE EXCEPTION 'Radio channel not found.' USING ERRCODE = 'P0002';
  END IF;

  IF NOT private.schoolflow_is_radio_staff(v_channel.school_id, v_uid) THEN
    RAISE EXCEPTION 'Only authorized school staff can transmit on SchoolFlow Radio.' USING ERRCODE = '42501';
  END IF;

  IF NOT private.schoolflow_subscription_access_allowed(v_channel.school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive.' USING ERRCODE = '42501';
  END IF;

  v_role := private.schoolflow_radio_user_role(v_channel.school_id, v_uid);

  IF NOT private.schoolflow_can_transmit_radio_channel(v_channel.id, v_uid) THEN
    RAISE EXCEPTION 'You do not have permission to transmit on this channel.' USING ERRCODE = '42501';
  END IF;

  -- Strictly block non-leadership from granting themselves emergency override
  IF COALESCE(p_is_emergency, false) THEN
    IF v_channel.channel_type <> 'broadcast' OR v_role NOT IN ('admin', 'head_teacher') THEN
      RAISE EXCEPTION 'Only school administrators and head teachers can send emergency broadcasts.' USING ERRCODE = '42501';
    END IF;
    v_emergency := true;
  END IF;

  SELECT COALESCE(NULLIF(btrim(p.full_name), ''), 'Staff Member') INTO v_name
  FROM public.profiles p WHERE p.id = v_uid LIMIT 1;
  v_name := COALESCE(v_name, 'Staff Member');

  INSERT INTO public.radio_channel_locks (channel_id, school_id)
  VALUES (v_channel.id, v_channel.school_id)
  ON CONFLICT (channel_id) DO NOTHING;

  SELECT l.* INTO v_lock
  FROM public.radio_channel_locks l
  WHERE l.channel_id = v_channel.id
  FOR UPDATE;

  -- Reject if another speaker currently holds an unexpired lock (unless leadership emergency preempts)
  IF v_lock.active_speaker_user_id IS NOT NULL
     AND v_lock.active_speaker_user_id <> v_uid
     AND v_lock.lock_expires_at IS NOT NULL
     AND v_lock.lock_expires_at > v_now
     AND NOT v_emergency
  THEN
    RETURN QUERY SELECT
      false,
      v_channel.id,
      v_lock.transmission_id,
      v_lock.floor_epoch,
      v_lock.active_speaker_user_id,
      v_lock.active_speaker_name,
      v_lock.active_speaker_role,
      v_lock.is_emergency,
      v_lock.lock_expires_at,
      'Channel is currently busy with another speaker.';
    RETURN;
  END IF;

  v_new_epoch := COALESCE(v_lock.floor_epoch, 0) + 1;

  UPDATE public.radio_channel_locks
  SET
    active_speaker_user_id = v_uid,
    active_speaker_name = v_name,
    active_speaker_role = v_role,
    transmission_id = v_tx_id,
    floor_epoch = v_new_epoch,
    is_emergency = v_emergency,
    transport_mode = v_transport,
    locked_at = v_now,
    lock_expires_at = v_expires,
    updated_at = v_now
  WHERE public.radio_channel_locks.channel_id = v_channel.id;

  INSERT INTO public.radio_transmission_audit (
    school_id, channel_id, speaker_user_id, transmission_id, transmission_type, started_at
  )
  VALUES (
    v_channel.school_id,
    v_channel.id,
    v_uid,
    v_tx_id,
    CASE
      WHEN v_emergency THEN 'emergency_broadcast'
      WHEN v_channel.channel_type = 'broadcast' THEN 'broadcast'
      ELSE 'live_ptt'
    END,
    v_now
  );

  RETURN QUERY SELECT
    true,
    v_channel.id,
    v_tx_id,
    v_new_epoch,
    v_uid,
    v_name,
    v_role,
    v_emergency,
    v_expires,
    'Floor acquired.';
END;
$$;

CREATE OR REPLACE FUNCTION public.schoolflow_radio_renew_floor(
  p_channel_id uuid,
  p_transmission_id uuid,
  p_lease_seconds integer DEFAULT 45
)
RETURNS timestamptz
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_lease integer := GREATEST(10, LEAST(COALESCE(p_lease_seconds, 45), 60));
  v_expires timestamptz := now() + make_interval(secs => v_lease);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required.' USING ERRCODE = '42501';
  END IF;

  UPDATE public.radio_channel_locks l
  SET
    lock_expires_at = v_expires,
    updated_at = now()
  WHERE l.channel_id = p_channel_id
    AND l.active_speaker_user_id = v_uid
    AND l.transmission_id = p_transmission_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Floor lock is no longer active.' USING ERRCODE = '42501';
  END IF;

  RETURN v_expires;
END;
$$;

CREATE OR REPLACE FUNCTION public.schoolflow_radio_release_floor(
  p_channel_id uuid,
  p_transmission_id uuid DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_lock record;
  v_now timestamptz := now();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required.' USING ERRCODE = '42501';
  END IF;

  SELECT l.* INTO v_lock
  FROM public.radio_channel_locks l
  WHERE l.channel_id = p_channel_id
  FOR UPDATE;

  IF v_lock.channel_id IS NULL THEN
    RETURN false;
  END IF;

  IF v_lock.active_speaker_user_id <> v_uid
     AND NOT private.schoolflow_is_radio_leadership(v_lock.school_id, v_uid)
  THEN
    RAISE EXCEPTION 'Only the active speaker or school leadership can release this channel.' USING ERRCODE = '42501';
  END IF;

  IF p_transmission_id IS NOT NULL AND v_lock.transmission_id IS NOT NULL AND v_lock.transmission_id <> p_transmission_id THEN
    RETURN false;
  END IF;

  UPDATE public.radio_transmission_audit
  SET
    ended_at = v_now,
    duration_ms = GREATEST(0, (EXTRACT(EPOCH FROM (v_now - started_at)) * 1000)::integer)
  WHERE transmission_id = v_lock.transmission_id
    AND ended_at IS NULL;

  UPDATE public.radio_channel_locks
  SET
    active_speaker_user_id = NULL,
    active_speaker_name = NULL,
    active_speaker_role = NULL,
    transmission_id = NULL,
    is_emergency = false,
    locked_at = NULL,
    lock_expires_at = NULL,
    updated_at = v_now
  WHERE channel_id = p_channel_id;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_radio_staff_directory(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.schoolflow_radio_ensure_private_channel(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.schoolflow_radio_ensure_broadcast_channel(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.schoolflow_radio_acquire_floor(uuid, integer, boolean, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.schoolflow_radio_renew_floor(uuid, uuid, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.schoolflow_radio_release_floor(uuid, uuid) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.schoolflow_radio_staff_directory(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.schoolflow_radio_ensure_private_channel(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.schoolflow_radio_ensure_broadcast_channel(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.schoolflow_radio_acquire_floor(uuid, integer, boolean, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.schoolflow_radio_renew_floor(uuid, uuid, integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.schoolflow_radio_release_floor(uuid, uuid) TO authenticated, service_role;

-- 16. Register Radio tables in supabase_realtime publication safely
DO $$
DECLARE
  v_tbl text;
BEGIN
  FOREACH v_tbl IN ARRAY ARRAY[
    'radio_channels',
    'radio_channel_members',
    'radio_channel_locks',
    'staff_radio_presence'
  ]
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_tbl);
    END IF;
  END LOOP;
END $$;

-- 17. Enforce private Realtime channel authorization on realtime.messages when available
DO $$
BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    DROP POLICY IF EXISTS schoolflow_radio_realtime_select ON realtime.messages;
    CREATE POLICY schoolflow_radio_realtime_select ON realtime.messages
      FOR SELECT TO authenticated
      USING (
        (
          split_part(realtime.topic(), ':', 1) = 'radio-school'
          AND split_part(realtime.topic(), ':', 2) ~ '^[0-9a-fA-F-]{36}$'
          AND private.schoolflow_is_radio_staff(split_part(realtime.topic(), ':', 2)::uuid)
        )
        OR (
          split_part(realtime.topic(), ':', 1) = 'radio-channel'
          AND split_part(realtime.topic(), ':', 3) ~ '^[0-9a-fA-F-]{36}$'
          AND private.schoolflow_can_access_radio_channel(split_part(realtime.topic(), ':', 3)::uuid)
        )
      );

    DROP POLICY IF EXISTS schoolflow_radio_realtime_insert ON realtime.messages;
    CREATE POLICY schoolflow_radio_realtime_insert ON realtime.messages
      FOR INSERT TO authenticated
      WITH CHECK (
        (
          split_part(realtime.topic(), ':', 1) = 'radio-school'
          AND split_part(realtime.topic(), ':', 2) ~ '^[0-9a-fA-F-]{36}$'
          AND private.schoolflow_is_radio_staff(split_part(realtime.topic(), ':', 2)::uuid)
        )
        OR (
          split_part(realtime.topic(), ':', 1) = 'radio-channel'
          AND split_part(realtime.topic(), ':', 3) ~ '^[0-9a-fA-F-]{36}$'
          AND private.schoolflow_can_access_radio_channel(split_part(realtime.topic(), ':', 3)::uuid)
        )
      );
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
