-- SchoolFlow Radio — Teacher-Controlled Staff Broadcast Audiences
-- Strictly additive & idempotent. Staging only; apply chronologically after
-- 20261227100000_schoolflow_radio_foundation.sql,
-- 20261227100500_schoolflow_radio_voice_storage.sql,
-- 20261231100000_schoolflow_radio_auth_and_rls_hardening.sql, and
-- 20261231120000_schoolflow_radio_teacher_and_parent_broadcast.sql.
--
-- Security guarantees:
-- 1. Reuses existing SchoolFlow Radio tables without creating duplicate tables.
-- 2. Preserves all existing school isolation, admin-to-parent broadcasting, private 1:1,
--    colleague groups, and security triggers (including trg_radio_channel_members_guard_role_update).
-- 3. Adds three teacher-controlled, school-scoped broadcast audiences:
--    - 'all_staff'     -> channel_category 'teacher_all_staff' (recipients: admin, head_teacher, teacher)
--    - 'admins_only'   -> channel_category 'teacher_admins'    (recipients: admin, head_teacher ONLY;
--                         other teachers NEVER see, subscribe to, or play another teacher's admin-only clips)
--    - 'teachers_only' -> channel_category 'teachers'          (recipients: teacher ONLY)
-- 4. Teachers can NEVER transmit to parents/guardians, join/modify 'parents_broadcast',
--    or bypass audience restrictions via manipulated channel IDs, API calls, Realtime, or Storage.
-- 5. Does NOT grant teachers administrator permissions or school-wide emergency override privileges.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Expand radio_channels.channel_category and add broadcast_audience columns
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_con record;
BEGIN
  IF to_regclass('public.radio_channels') IS NOT NULL THEN
    FOR v_con IN
      SELECT c.conname
      FROM pg_catalog.pg_constraint c
      JOIN pg_catalog.pg_class t ON t.oid = c.conrelid
      JOIN pg_catalog.pg_namespace n ON n.oid = t.relnamespace
      WHERE n.nspname = 'public'
        AND t.relname = 'radio_channels'
        AND c.contype = 'c'
        AND pg_catalog.pg_get_constraintdef(c.oid) ILIKE '%channel_category%'
    LOOP
      EXECUTE format('ALTER TABLE public.radio_channels DROP CONSTRAINT IF EXISTS %I', v_con.conname);
    END LOOP;

    ALTER TABLE public.radio_channels
      ADD CONSTRAINT radio_channels_channel_category_check
      CHECK (
        channel_category IN (
          'private',
          'department',
          'colleague',
          'teachers',
          'teacher_all_staff',
          'teacher_admins',
          'broadcast',
          'parents_broadcast'
        )
      );
  END IF;

  IF to_regclass('public.radio_channel_locks') IS NOT NULL THEN
    ALTER TABLE public.radio_channel_locks
      ADD COLUMN IF NOT EXISTS broadcast_audience text;

    ALTER TABLE public.radio_channel_locks
      DROP CONSTRAINT IF EXISTS radio_channel_locks_broadcast_audience_check;
    ALTER TABLE public.radio_channel_locks
      ADD CONSTRAINT radio_channel_locks_broadcast_audience_check
      CHECK (
        broadcast_audience IS NULL
        OR broadcast_audience IN ('all_staff', 'admins_only', 'teachers_only')
      );
  END IF;

  IF to_regclass('public.radio_upload_intents') IS NOT NULL THEN
    ALTER TABLE public.radio_upload_intents
      ADD COLUMN IF NOT EXISTS broadcast_audience text;

    ALTER TABLE public.radio_upload_intents
      DROP CONSTRAINT IF EXISTS radio_upload_intents_broadcast_audience_check;
    ALTER TABLE public.radio_upload_intents
      ADD CONSTRAINT radio_upload_intents_broadcast_audience_check
      CHECK (
        broadcast_audience IS NULL
        OR broadcast_audience IN ('all_staff', 'admins_only', 'teachers_only')
      );
  END IF;

  IF to_regclass('public.radio_voice_messages') IS NOT NULL THEN
    ALTER TABLE public.radio_voice_messages
      ADD COLUMN IF NOT EXISTS broadcast_audience text;

    ALTER TABLE public.radio_voice_messages
      DROP CONSTRAINT IF EXISTS radio_voice_messages_broadcast_audience_check;
    ALTER TABLE public.radio_voice_messages
      ADD CONSTRAINT radio_voice_messages_broadcast_audience_check
      CHECK (
        broadcast_audience IS NULL
        OR broadcast_audience IN ('all_staff', 'admins_only', 'teachers_only')
      );
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Hardened Audience Authorization Helpers (SECURITY DEFINER, search_path='')
-- ---------------------------------------------------------------------------

-- Strictly admin, head_teacher, or teacher within a specific school (never parents, students, or non-teaching roles)
CREATE OR REPLACE FUNCTION private.schoolflow_is_radio_teacher_all_staff_recipient(
  p_school_id uuid,
  p_user_id uuid DEFAULT auth.uid()
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(private.schoolflow_radio_user_role(p_school_id, p_user_id), '')
    IN ('admin', 'head_teacher', 'teacher');
$$;

-- Canonical expected audience string for teacher-broadcast channel categories
CREATE OR REPLACE FUNCTION private.schoolflow_expected_teacher_audience(p_channel_category text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_channel_category
    WHEN 'teacher_all_staff' THEN 'all_staff'
    WHEN 'teacher_admins' THEN 'admins_only'
    WHEN 'teachers' THEN 'teachers_only'
    ELSE NULL
  END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_is_radio_teacher_all_staff_recipient(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_is_radio_teacher_all_staff_recipient(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.schoolflow_expected_teacher_audience(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_expected_teacher_audience(text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Update Channel Access, Message Read, and Transmit Authorization Helpers
-- ---------------------------------------------------------------------------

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
      AND c.is_archived = false
      AND private.schoolflow_subscription_access_allowed(c.school_id)
      AND (
        -- 1. Admin-to-Parent Broadcast channel: same-school admin OR active same-school parent ONLY
        (
          c.channel_type = 'broadcast'
          AND c.channel_category = 'parents_broadcast'
          AND (
            private.schoolflow_is_radio_admin(c.school_id, p_user_id)
            OR private.schoolflow_is_radio_parent(c.school_id, p_user_id)
          )
        )
        -- 2. Leadership School-Wide Staff Broadcast channel: same-school staff ONLY
        OR (
          c.channel_type = 'broadcast'
          AND c.channel_category <> 'parents_broadcast'
          AND private.schoolflow_is_radio_staff(c.school_id, p_user_id)
        )
        -- 3. Teacher Broadcast · Teachers Only: same-school teachers ONLY
        OR (
          c.channel_type = 'group'
          AND c.channel_category = 'teachers'
          AND private.schoolflow_is_radio_teacher(c.school_id, p_user_id)
        )
        -- 4. Teacher Broadcast · All Staff (admin, head_teacher, teacher ONLY)
        --    & Teacher Broadcast · Administrators Only (channel selectable by teachers to transmit,
        --    while message reads & realtime subscriptions strictly restrict clips to admin/head_teacher + sender)
        OR (
          c.channel_type = 'group'
          AND c.channel_category IN ('teacher_all_staff', 'teacher_admins')
          AND private.schoolflow_is_radio_teacher_all_staff_recipient(c.school_id, p_user_id)
        )
        -- 5. Private 1:1 & Department/Colleague Group channels: same-school staff members ONLY
        OR (
          c.channel_type IN ('private', 'group')
          AND c.channel_category NOT IN ('teachers', 'teacher_all_staff', 'teacher_admins', 'parents_broadcast')
          AND private.schoolflow_is_radio_staff(c.school_id, p_user_id)
          AND EXISTS (
            SELECT 1
            FROM public.radio_channel_members m
            WHERE m.channel_id = c.id
              AND m.school_id = c.school_id
              AND m.user_id = p_user_id
          )
        )
      )
  );
$$;

-- Message-level read authorization:
-- Enforces that on 'teacher_admins' (Administrators Only), ONLY same-school admin/head_teacher
-- (and the teacher who originally sent that specific message) can read, play, or download audio.
-- Other teachers can NEVER see or play another teacher's Administrators-Only broadcasts.
CREATE OR REPLACE FUNCTION private.schoolflow_can_read_radio_message(
  p_channel_id uuid,
  p_sender_user_id uuid,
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
      AND private.schoolflow_can_access_radio_channel(c.id, p_user_id)
      AND (
        c.channel_category <> 'teacher_admins'
        OR private.schoolflow_is_radio_leadership(c.school_id, p_user_id)
        OR (
          private.schoolflow_is_radio_teacher(c.school_id, p_user_id)
          AND p_sender_user_id = p_user_id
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
      AND private.schoolflow_subscription_access_allowed(c.school_id)
      AND (
        -- 1. Parents Broadcast channel: ONLY same-school Administrators ('admin') can transmit.
        (
          c.channel_type = 'broadcast'
          AND c.channel_category = 'parents_broadcast'
          AND private.schoolflow_is_radio_admin(c.school_id, p_user_id)
        )
        -- 2. Leadership School-Wide Staff Broadcast: admin / head_teacher ONLY
        OR (
          c.channel_type = 'broadcast'
          AND c.channel_category <> 'parents_broadcast'
          AND private.schoolflow_is_radio_leadership(c.school_id, p_user_id)
        )
        -- 3. Teacher Broadcast Audience channels (all_staff, admins_only, teachers_only):
        --    strictly same-school teachers ONLY (admins/head_teachers are receive-only recipients here).
        OR (
          c.channel_type = 'group'
          AND c.channel_category IN ('teachers', 'teacher_all_staff', 'teacher_admins')
          AND private.schoolflow_is_radio_teacher(c.school_id, p_user_id)
        )
        -- 4. Private 1:1 & Department/Colleague Groups: active non-listener staff members
        OR (
          c.channel_type IN ('private', 'group')
          AND c.channel_category NOT IN ('teachers', 'teacher_all_staff', 'teacher_admins', 'parents_broadcast')
          AND private.schoolflow_is_radio_staff(c.school_id, p_user_id)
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
GRANT EXECUTE ON FUNCTION private.schoolflow_can_access_radio_channel(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.schoolflow_can_read_radio_message(uuid, uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_can_read_radio_message(uuid, uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.schoolflow_can_transmit_radio_channel(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_can_transmit_radio_channel(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Provisioning RPC for Teacher Broadcast Audience Channels
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.schoolflow_radio_ensure_teacher_audience_channel(
  p_school_id uuid,
  p_audience text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_audience text := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_audience, '')));
  v_category text;
  v_slug text;
  v_name text;
  v_desc text;
  v_channel_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required.' USING ERRCODE = '42501';
  END IF;

  IF p_school_id IS NULL THEN
    RAISE EXCEPTION 'Valid school workspace required.' USING ERRCODE = '42501';
  END IF;

  IF v_audience LIKE '%parent%' OR v_audience LIKE '%guardian%' THEN
    RAISE EXCEPTION 'Teachers are not permitted to broadcast to parents or guardians.' USING ERRCODE = '42501';
  END IF;

  IF v_audience NOT IN ('all_staff', 'admins_only', 'teachers_only') THEN
    RAISE EXCEPTION 'Invalid teacher broadcast audience. Choose all_staff, admins_only, or teachers_only.' USING ERRCODE = '22023';
  END IF;

  IF NOT private.schoolflow_subscription_access_allowed(p_school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive.' USING ERRCODE = '42501';
  END IF;

  IF v_audience = 'teachers_only' THEN
    IF NOT private.schoolflow_is_radio_teacher(p_school_id, v_uid) THEN
      RAISE EXCEPTION 'Only teachers in this school can access the Teachers Only broadcast channel.' USING ERRCODE = '42501';
    END IF;
    v_category := 'teachers';
    v_slug := 'teachers-only';
    v_name := 'Teachers Channel';
    v_desc := 'Dedicated teacher-only radio channel for teachers in this school.';
  ELSIF v_audience = 'all_staff' THEN
    IF NOT private.schoolflow_is_radio_teacher_all_staff_recipient(p_school_id, v_uid) THEN
      RAISE EXCEPTION 'Only administrators, head teachers, and teachers in this school can access Teacher Broadcast (All Staff).' USING ERRCODE = '42501';
    END IF;
    v_category := 'teacher_all_staff';
    v_slug := 'teacher-audience-all-staff';
    v_name := 'Teacher Broadcast · All Staff';
    v_desc := 'Teacher broadcasts delivered to administrators, head teachers, and teachers within this school (parents excluded).';
  ELSE
    -- admins_only
    IF NOT private.schoolflow_is_radio_teacher_all_staff_recipient(p_school_id, v_uid) THEN
      RAISE EXCEPTION 'Only administrators, head teachers, and teachers in this school can access Teacher Broadcast (Administrators Only).' USING ERRCODE = '42501';
    END IF;
    v_category := 'teacher_admins';
    v_slug := 'teacher-audience-admins';
    v_name := 'Teacher Broadcast · Administrators Only';
    v_desc := 'Teacher broadcasts delivered strictly to administrators and head teachers within this school.';
  END IF;

  SELECT c.id INTO v_channel_id
  FROM public.radio_channels c
  WHERE c.school_id = p_school_id
    AND c.channel_type = 'group'
    AND c.channel_category = v_category
    AND c.slug = v_slug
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
      'group',
      v_category,
      v_name,
      v_desc,
      v_slug,
      true,
      false,
      v_uid
    )
    ON CONFLICT (school_id, slug) WHERE slug IS NOT NULL
    DO UPDATE SET updated_at = pg_catalog.now()
    RETURNING id INTO v_channel_id;
  END IF;

  INSERT INTO public.radio_channel_locks (channel_id, school_id)
  VALUES (v_channel_id, p_school_id)
  ON CONFLICT (channel_id) DO NOTHING;

  RETURN v_channel_id;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_radio_ensure_teacher_audience_channel(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_radio_ensure_teacher_audience_channel(uuid, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Update Atomic Floor-Lock Acquisition RPC with Strict Audience Binding
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.schoolflow_radio_acquire_floor(uuid, integer, boolean, text);

CREATE OR REPLACE FUNCTION public.schoolflow_radio_acquire_floor(
  p_channel_id uuid,
  p_lease_seconds integer DEFAULT 45,
  p_is_emergency boolean DEFAULT false,
  p_transport_mode text DEFAULT 'webrtc',
  p_broadcast_audience text DEFAULT NULL
)
RETURNS TABLE (
  acquired boolean,
  transmission_id uuid,
  floor_epoch bigint,
  active_speaker_user_id uuid,
  active_speaker_name text,
  active_speaker_role text,
  is_emergency boolean,
  transport_mode text,
  broadcast_audience text,
  lock_expires_at timestamptz,
  reason text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_chan record;
  v_lock record;
  v_role text;
  v_name text;
  v_now timestamptz := pg_catalog.now();
  v_lease integer := LEAST(GREATEST(COALESCE(p_lease_seconds, 45), 10), 90);
  v_mode text := CASE WHEN p_transport_mode IN ('webrtc', 'ptt_burst') THEN p_transport_mode ELSE 'webrtc' END;
  v_req_audience text := NULLIF(pg_catalog.lower(pg_catalog.btrim(COALESCE(p_broadcast_audience, ''))), '');
  v_effective_audience text := NULL;
  v_tx_id uuid;
  v_new_epoch bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required.' USING ERRCODE = '42501';
  END IF;

  IF v_req_audience IS NOT NULL AND (v_req_audience LIKE '%parent%' OR v_req_audience LIKE '%guardian%') THEN
    RAISE EXCEPTION 'Teachers are not permitted to broadcast to parents or guardians.' USING ERRCODE = '42501';
  END IF;

  SELECT c.id, c.school_id, c.channel_type, c.channel_category, c.is_archived
  INTO v_chan
  FROM public.radio_channels c
  WHERE c.id = p_channel_id;

  IF v_chan.id IS NULL OR v_chan.is_archived THEN
    RAISE EXCEPTION 'Radio channel not found.' USING ERRCODE = '42501';
  END IF;

  -- Strictly enforce transmit authorization via hardened helper
  IF NOT private.schoolflow_can_transmit_radio_channel(v_chan.id, v_uid) THEN
    IF v_chan.channel_category = 'parents_broadcast' THEN
      RAISE EXCEPTION 'Only school administrators can broadcast to parents.' USING ERRCODE = '42501';
    ELSIF v_chan.channel_category IN ('teachers', 'teacher_all_staff', 'teacher_admins') THEN
      RAISE EXCEPTION 'Only teachers in this school can transmit on this teacher broadcast channel.' USING ERRCODE = '42501';
    ELSE
      RAISE EXCEPTION 'You do not have permission to transmit on this channel.' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_role := COALESCE(private.schoolflow_radio_user_role(v_chan.school_id, v_uid), 'staff');

  -- Strict audience-to-channel binding (prevents manipulated channel IDs or audience spoofing)
  IF v_chan.channel_category = 'teacher_all_staff' THEN
    IF v_req_audience IS NULL THEN
      RAISE EXCEPTION 'Select a valid broadcast audience (all_staff) before transmitting.' USING ERRCODE = '22023';
    END IF;
    IF v_req_audience <> 'all_staff' THEN
      RAISE EXCEPTION 'Selected broadcast audience does not match this channel.' USING ERRCODE = '42501';
    END IF;
    v_effective_audience := 'all_staff';
    v_mode := 'ptt_burst';
  ELSIF v_chan.channel_category = 'teacher_admins' THEN
    IF v_req_audience IS NULL THEN
      RAISE EXCEPTION 'Select a valid broadcast audience (admins_only) before transmitting.' USING ERRCODE = '22023';
    END IF;
    IF v_req_audience <> 'admins_only' THEN
      RAISE EXCEPTION 'Selected broadcast audience does not match this channel.' USING ERRCODE = '42501';
    END IF;
    v_effective_audience := 'admins_only';
    v_mode := 'ptt_burst';
  ELSIF v_chan.channel_category = 'teachers' THEN
    IF v_req_audience IS NOT NULL AND v_req_audience <> 'teachers_only' THEN
      RAISE EXCEPTION 'Selected broadcast audience does not match the Teachers Only channel.' USING ERRCODE = '42501';
    END IF;
    v_effective_audience := 'teachers_only';
  ELSE
    IF v_req_audience IS NOT NULL THEN
      RAISE EXCEPTION 'Teacher broadcast audience parameters cannot be used on this channel.' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Extra defense-in-depth: emergency flag strictly restricted to leadership on broadcast channels
  IF p_is_emergency THEN
    IF v_chan.channel_type <> 'broadcast' THEN
      RAISE EXCEPTION 'Emergency broadcasts are only allowed on broadcast channels.' USING ERRCODE = '42501';
    END IF;
    IF v_chan.channel_category = 'parents_broadcast' AND v_role <> 'admin' THEN
      RAISE EXCEPTION 'Only school administrators can send emergency broadcasts to parents.' USING ERRCODE = '42501';
    END IF;
    IF v_chan.channel_category <> 'parents_broadcast' AND NOT private.schoolflow_is_radio_leadership(v_chan.school_id, v_uid) THEN
      RAISE EXCEPTION 'Only school leadership can send emergency broadcasts.' USING ERRCODE = '42501';
    END IF;
  END IF;

  -- Parents Broadcast always uses reliable instant PTT-burst relay
  IF v_chan.channel_category = 'parents_broadcast' THEN
    v_mode := 'ptt_burst';
  END IF;

  SELECT COALESCE(NULLIF(pg_catalog.btrim(p.full_name), ''), 'Staff Member')
  INTO v_name
  FROM public.profiles p
  WHERE p.id = v_uid
    AND p.school_id = v_chan.school_id
  LIMIT 1;
  v_name := COALESCE(v_name, 'Staff Member');

  -- Ensure lock row exists, then lock it exclusively for atomic check-and-set
  INSERT INTO public.radio_channel_locks (channel_id, school_id)
  VALUES (v_chan.id, v_chan.school_id)
  ON CONFLICT (channel_id) DO NOTHING;

  SELECT *
  INTO v_lock
  FROM public.radio_channel_locks l
  WHERE l.channel_id = v_chan.id
  FOR UPDATE;

  IF v_lock.active_speaker_user_id IS NOT NULL
     AND v_lock.lock_expires_at IS NOT NULL
     AND v_lock.lock_expires_at > v_now
     AND v_lock.active_speaker_user_id <> v_uid
     AND NOT p_is_emergency
  THEN
    RETURN QUERY SELECT
      false,
      v_lock.transmission_id,
      v_lock.floor_epoch,
      v_lock.active_speaker_user_id,
      v_lock.active_speaker_name,
      v_lock.active_speaker_role,
      v_lock.is_emergency,
      v_lock.transport_mode,
      v_lock.broadcast_audience,
      v_lock.lock_expires_at,
      'CHANNEL_BUSY'::text;
    RETURN;
  END IF;

  v_tx_id := extensions.gen_random_uuid();
  v_new_epoch := COALESCE(v_lock.floor_epoch, 0) + 1;

  UPDATE public.radio_channel_locks
  SET active_speaker_user_id = v_uid,
      active_speaker_name = v_name,
      active_speaker_role = v_role,
      transmission_id = v_tx_id,
      floor_epoch = v_new_epoch,
      is_emergency = COALESCE(p_is_emergency, false),
      transport_mode = v_mode,
      broadcast_audience = v_effective_audience,
      locked_at = v_now,
      lock_expires_at = v_now + pg_catalog.make_interval(secs => v_lease),
      updated_at = v_now
  WHERE channel_id = v_chan.id;

  INSERT INTO public.radio_transmission_audit (
    school_id, channel_id, speaker_user_id, speaker_role, transmission_id,
    transmission_type, transport_mode, started_at
  )
  VALUES (
    v_chan.school_id,
    v_chan.id,
    v_uid,
    v_role,
    v_tx_id,
    CASE
      WHEN p_is_emergency THEN 'emergency_broadcast'
      WHEN v_chan.channel_type = 'broadcast' THEN 'broadcast'
      ELSE 'live_ptt'
    END,
    v_mode,
    v_now
  );

  RETURN QUERY SELECT
    true,
    v_tx_id,
    v_new_epoch,
    v_uid,
    v_name,
    v_role,
    COALESCE(p_is_emergency, false),
    v_mode,
    v_effective_audience,
    v_now + pg_catalog.make_interval(secs => v_lease),
    'ACQUIRED'::text;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_radio_acquire_floor(uuid, integer, boolean, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_radio_acquire_floor(uuid, integer, boolean, text, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Harden RLS Policies Across Channels, Intents, Messages, Reads, Storage & Realtime
--    (Preserves trg_radio_channel_members_guard_role_update untouched!)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.radio_channels') IS NOT NULL THEN
    -- Prevent direct REST creation of teacher_all_staff, teacher_admins, or teachers system channels
    DROP POLICY IF EXISTS radio_channels_insert_authorized ON public.radio_channels;
    CREATE POLICY radio_channels_insert_authorized ON public.radio_channels
      FOR INSERT TO authenticated
      WITH CHECK (
        created_by = (SELECT auth.uid())
        AND private.schoolflow_is_radio_staff(school_id)
        AND private.schoolflow_subscription_access_allowed(school_id)
        AND (
          (
            channel_type = 'group'
            AND channel_category = 'department'
            AND emergency_override_dnd = false
            AND private.schoolflow_is_radio_leadership(school_id)
          )
          OR (
            channel_type = 'group'
            AND channel_category = 'colleague'
            AND emergency_override_dnd = false
            AND private.schoolflow_radio_user_role(school_id) IN ('admin', 'head_teacher', 'teacher')
          )
          OR (
            channel_type = 'broadcast'
            AND channel_category = 'broadcast'
            AND private.schoolflow_is_radio_leadership(school_id)
          )
          OR (
            channel_type = 'broadcast'
            AND channel_category = 'parents_broadcast'
            AND private.schoolflow_is_radio_admin(school_id)
          )
        )
      );

    -- Prevent non-admins or teachers from mutating system teacher audience or parents_broadcast channels
    DROP POLICY IF EXISTS radio_channels_update_authorized ON public.radio_channels;
    CREATE POLICY radio_channels_update_authorized ON public.radio_channels
      FOR UPDATE TO authenticated
      USING (
        private.schoolflow_subscription_access_allowed(school_id)
        AND (
          (channel_category = 'parents_broadcast' AND private.schoolflow_is_radio_admin(school_id))
          OR (
            channel_category NOT IN ('parents_broadcast', 'teachers', 'teacher_all_staff', 'teacher_admins')
            AND private.schoolflow_is_radio_staff(school_id)
            AND (
              private.schoolflow_is_radio_leadership(school_id)
              OR (created_by = (SELECT auth.uid()) AND channel_type = 'group' AND channel_category = 'colleague')
            )
          )
        )
      )
      WITH CHECK (
        private.schoolflow_subscription_access_allowed(school_id)
        AND (
          (channel_category = 'parents_broadcast' AND private.schoolflow_is_radio_admin(school_id))
          OR (
            channel_category NOT IN ('parents_broadcast', 'teachers', 'teacher_all_staff', 'teacher_admins')
            AND private.schoolflow_is_radio_staff(school_id)
            AND (
              private.schoolflow_is_radio_leadership(school_id)
              OR (created_by = (SELECT auth.uid()) AND channel_type = 'group' AND channel_category = 'colleague')
            )
          )
        )
      );
  END IF;

  -- Strictly bind upload intents to channel transmit permission AND canonical audience
  IF to_regclass('public.radio_upload_intents') IS NOT NULL THEN
    DROP POLICY IF EXISTS radio_upload_intents_own_insert ON public.radio_upload_intents;
    CREATE POLICY radio_upload_intents_own_insert ON public.radio_upload_intents
      FOR INSERT TO authenticated
      WITH CHECK (
        uploader_user_id = (SELECT auth.uid())
        AND private.schoolflow_can_transmit_radio_channel(channel_id)
        AND private.schoolflow_subscription_access_allowed(school_id)
        AND EXISTS (
          SELECT 1
          FROM public.radio_channels c
          WHERE c.id = radio_upload_intents.channel_id
            AND c.school_id = radio_upload_intents.school_id
            AND c.is_archived = false
            AND (
              (c.channel_category = 'teacher_all_staff' AND radio_upload_intents.broadcast_audience = 'all_staff')
              OR (c.channel_category = 'teacher_admins' AND radio_upload_intents.broadcast_audience = 'admins_only')
              OR (
                c.channel_category = 'teachers'
                AND (radio_upload_intents.broadcast_audience IS NULL OR radio_upload_intents.broadcast_audience = 'teachers_only')
              )
              OR (
                c.channel_category NOT IN ('teacher_all_staff', 'teacher_admins', 'teachers')
                AND radio_upload_intents.broadcast_audience IS NULL
              )
            )
        )
      );
  END IF;

  -- Strictly isolate voice message SELECT (hides other teachers' admin-only clips!) and bind INSERT audience
  IF to_regclass('public.radio_voice_messages') IS NOT NULL THEN
    DROP POLICY IF EXISTS radio_voice_messages_select_authorized ON public.radio_voice_messages;
    CREATE POLICY radio_voice_messages_select_authorized ON public.radio_voice_messages
      FOR SELECT TO authenticated
      USING (
        private.schoolflow_can_read_radio_message(channel_id, sender_user_id)
        AND expires_at > pg_catalog.now()
      );

    DROP POLICY IF EXISTS radio_voice_messages_insert_authorized ON public.radio_voice_messages;
    CREATE POLICY radio_voice_messages_insert_authorized ON public.radio_voice_messages
      FOR INSERT TO authenticated
      WITH CHECK (
        sender_user_id = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1
          FROM public.radio_channels c
          WHERE c.id = radio_voice_messages.channel_id
            AND c.school_id = radio_voice_messages.school_id
            AND c.is_archived = false
            AND (
              c.channel_category <> 'parents_broadcast'
              OR private.schoolflow_is_radio_admin(c.school_id)
            )
            AND (
              c.channel_category NOT IN ('teachers', 'teacher_all_staff', 'teacher_admins')
              OR private.schoolflow_is_radio_teacher(c.school_id)
            )
            AND (
              (c.channel_category = 'teacher_all_staff' AND radio_voice_messages.broadcast_audience = 'all_staff')
              OR (c.channel_category = 'teacher_admins' AND radio_voice_messages.broadcast_audience = 'admins_only')
              OR (
                c.channel_category = 'teachers'
                AND (radio_voice_messages.broadcast_audience IS NULL OR radio_voice_messages.broadcast_audience = 'teachers_only')
              )
              OR (
                c.channel_category NOT IN ('teacher_all_staff', 'teacher_admins', 'teachers')
                AND radio_voice_messages.broadcast_audience IS NULL
              )
            )
        )
        AND private.schoolflow_can_transmit_radio_channel(channel_id)
        AND private.schoolflow_subscription_access_allowed(school_id)
        AND (
          is_emergency = false
          OR private.schoolflow_is_radio_leadership(school_id)
        )
      );
  END IF;

  -- Restrict listened receipts strictly to messages the user is authorized to read
  IF to_regclass('public.radio_voice_message_reads') IS NOT NULL THEN
    DROP POLICY IF EXISTS radio_voice_message_reads_own ON public.radio_voice_message_reads;
    CREATE POLICY radio_voice_message_reads_own ON public.radio_voice_message_reads
      FOR ALL TO authenticated
      USING (
        user_id = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1
          FROM public.radio_voice_messages vm
          WHERE vm.id = radio_voice_message_reads.message_id
            AND vm.school_id = radio_voice_message_reads.school_id
            AND private.schoolflow_can_read_radio_message(vm.channel_id, vm.sender_user_id)
        )
      )
      WITH CHECK (
        user_id = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1
          FROM public.radio_voice_messages vm
          WHERE vm.id = radio_voice_message_reads.message_id
            AND vm.school_id = radio_voice_message_reads.school_id
            AND private.schoolflow_can_read_radio_message(vm.channel_id, vm.sender_user_id)
        )
      );
  END IF;

  -- Restrict private voice storage downloads via message-level read authorization
  -- (prevents any teacher from downloading another teacher's Administrators-Only audio clip)
  IF to_regclass('storage.objects') IS NOT NULL THEN
    DROP POLICY IF EXISTS schoolflow_radio_storage_select_authorized ON storage.objects;
    CREATE POLICY schoolflow_radio_storage_select_authorized
      ON storage.objects
      FOR SELECT
      TO authenticated
      USING (
        bucket_id = 'schoolflow-radio-audio'
        AND private.schoolflow_radio_path_school_id(name) IS NOT NULL
        AND EXISTS (
          SELECT 1
          FROM public.radio_voice_messages vm
          WHERE vm.school_id = private.schoolflow_radio_path_school_id(name)
            AND vm.storage_bucket = 'schoolflow-radio-audio'
            AND vm.storage_path = storage.objects.name
            AND vm.expires_at > pg_catalog.now()
            AND private.schoolflow_can_read_radio_message(vm.channel_id, vm.sender_user_id)
        )
      );
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Realtime Authorization Hardening for Teacher Audience Isolation
--    - 'radio-parents:<schoolId>:broadcast': admin + active parent ONLY (teachers NEVER).
--    - 'radio-channel:<schoolId>:<channelId>':
--        * SELECT: for 'teacher_admins', ONLY same-school leadership (admin/head_teacher) can
--          subscribe/listen — teachers can NEVER eavesdrop on other teachers' admin-only broadcasts!
--        * INSERT: for teacher audience channels, ONLY same-school teachers can publish;
--          for 'parents_broadcast', ONLY same-school admins can publish.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('realtime.messages') IS NOT NULL THEN
    DROP POLICY IF EXISTS schoolflow_radio_realtime_select ON realtime.messages;
    CREATE POLICY schoolflow_radio_realtime_select
      ON realtime.messages
      FOR SELECT TO authenticated
      USING (
        (
          pg_catalog.split_part(realtime.topic(), ':', 1) = 'radio-school'
          AND pg_catalog.split_part(realtime.topic(), ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND private.schoolflow_is_radio_staff((pg_catalog.split_part(realtime.topic(), ':', 2))::uuid)
          AND private.schoolflow_subscription_access_allowed((pg_catalog.split_part(realtime.topic(), ':', 2))::uuid)
        )
        OR (
          pg_catalog.split_part(realtime.topic(), ':', 1) = 'radio-parents'
          AND pg_catalog.split_part(realtime.topic(), ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND (
            private.schoolflow_is_radio_admin((pg_catalog.split_part(realtime.topic(), ':', 2))::uuid)
            OR private.schoolflow_is_radio_parent((pg_catalog.split_part(realtime.topic(), ':', 2))::uuid)
          )
          AND private.schoolflow_subscription_access_allowed((pg_catalog.split_part(realtime.topic(), ':', 2))::uuid)
        )
        OR (
          pg_catalog.split_part(realtime.topic(), ':', 1) = 'radio-channel'
          AND pg_catalog.split_part(realtime.topic(), ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND pg_catalog.split_part(realtime.topic(), ':', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND EXISTS (
            SELECT 1
            FROM public.radio_channels c
            WHERE c.id = (pg_catalog.split_part(realtime.topic(), ':', 3))::uuid
              AND c.school_id = (pg_catalog.split_part(realtime.topic(), ':', 2))::uuid
              AND c.is_archived = false
              AND private.schoolflow_can_access_radio_channel(c.id)
              AND (
                c.channel_category <> 'teacher_admins'
                OR private.schoolflow_is_radio_leadership(c.school_id)
              )
          )
        )
      );

    DROP POLICY IF EXISTS schoolflow_radio_realtime_insert ON realtime.messages;
    CREATE POLICY schoolflow_radio_realtime_insert
      ON realtime.messages
      FOR INSERT TO authenticated
      WITH CHECK (
        (
          pg_catalog.split_part(realtime.topic(), ':', 1) = 'radio-school'
          AND pg_catalog.split_part(realtime.topic(), ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND private.schoolflow_is_radio_staff((pg_catalog.split_part(realtime.topic(), ':', 2))::uuid)
          AND private.schoolflow_subscription_access_allowed((pg_catalog.split_part(realtime.topic(), ':', 2))::uuid)
        )
        OR (
          pg_catalog.split_part(realtime.topic(), ':', 1) = 'radio-parents'
          AND pg_catalog.split_part(realtime.topic(), ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND private.schoolflow_is_radio_admin((pg_catalog.split_part(realtime.topic(), ':', 2))::uuid)
          AND private.schoolflow_subscription_access_allowed((pg_catalog.split_part(realtime.topic(), ':', 2))::uuid)
        )
        OR (
          pg_catalog.split_part(realtime.topic(), ':', 1) = 'radio-channel'
          AND pg_catalog.split_part(realtime.topic(), ':', 2) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND pg_catalog.split_part(realtime.topic(), ':', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND EXISTS (
            SELECT 1
            FROM public.radio_channels c
            WHERE c.id = (pg_catalog.split_part(realtime.topic(), ':', 3))::uuid
              AND c.school_id = (pg_catalog.split_part(realtime.topic(), ':', 2))::uuid
              AND c.is_archived = false
              AND private.schoolflow_can_access_radio_channel(c.id)
              AND private.schoolflow_is_radio_staff(c.school_id)
              AND (
                c.channel_category <> 'parents_broadcast'
                OR private.schoolflow_is_radio_admin(c.school_id)
              )
              AND (
                c.channel_category NOT IN ('teachers', 'teacher_all_staff', 'teacher_admins')
                OR private.schoolflow_is_radio_teacher(c.school_id)
              )
          )
        )
      );
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
