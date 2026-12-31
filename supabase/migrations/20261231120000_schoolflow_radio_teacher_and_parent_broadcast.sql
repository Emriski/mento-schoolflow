-- SchoolFlow Radio — Teacher-Only Communication & Admin-to-Parent Broadcast
-- Strictly additive & idempotent. Staging only; apply chronologically after
-- 20261227100000_schoolflow_radio_foundation.sql,
-- 20261227100500_schoolflow_radio_voice_storage.sql, and
-- 20261231100000_schoolflow_radio_auth_and_rls_hardening.sql.
--
-- Security guarantees:
-- 1. Reuses existing SchoolFlow Radio tables without creating duplicate tables.
-- 2. Preserves all existing school isolation, staff-only rules, and security triggers
--    (including trg_radio_channel_members_guard_role_update).
-- 3. Adds teacher-only communication channel ('teachers') restricted strictly to same-school teachers.
-- 4. Adds Admin-to-Parent Broadcast channel ('parents_broadcast') where:
--    - Only same-school Administrators ('admin') can transmit.
--    - Only active same-school Parents (verified via student_guardians / school_memberships) and
--      same-school Administrators can read/listen.
--    - Parents are strictly receive-only (cannot transmit, create channels, or view staff channels/presence).
--    - Removed/deactivated parents immediately lose access.
--    - Teachers cannot access or transmit to parent broadcast channels or impersonate administrators.

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Expand radio_channels.channel_category to support 'teachers' and 'parents_broadcast'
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
          'broadcast',
          'parents_broadcast'
        )
      );
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Hardened Role & Active Parent Authorization Helpers (SECURITY DEFINER)
-- ---------------------------------------------------------------------------

-- Strictly Administrator role ('admin') within a specific school
CREATE OR REPLACE FUNCTION private.schoolflow_is_radio_admin(p_school_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(private.schoolflow_radio_user_role(p_school_id, p_user_id), '') = 'admin';
$$;

-- Strictly Teacher role ('teacher') within a specific school
CREATE OR REPLACE FUNCTION private.schoolflow_is_radio_teacher(p_school_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT COALESCE(private.schoolflow_radio_user_role(p_school_id, p_user_id), '') = 'teacher';
$$;

-- Strictly active Parent/Guardian within a specific school.
-- Immediately revokes access if a parent membership is deactivated/removed OR all guardian links are removed.
CREATE OR REPLACE FUNCTION private.schoolflow_is_radio_parent(p_school_id uuid, p_user_id uuid DEFAULT auth.uid())
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_has_parent_membership boolean := false;
  v_has_active_parent_membership boolean := false;
  v_has_active_guardian_link boolean := false;
BEGIN
  IF p_school_id IS NULL OR p_user_id IS NULL THEN
    RETURN false;
  END IF;

  -- Staff accounts must never be treated as parent listeners via parent-only checks
  IF private.schoolflow_is_radio_staff(p_school_id, p_user_id) THEN
    RETURN false;
  END IF;

  -- If school_memberships tracks this parent in this school, an inactive/removed status IMMEDIATELY revokes access
  IF to_regclass('public.school_memberships') IS NOT NULL THEN
    SELECT
      EXISTS (
        SELECT 1
        FROM public.school_memberships m
        WHERE m.school_id = p_school_id
          AND m.user_id = p_user_id
          AND pg_catalog.lower(pg_catalog.btrim(COALESCE(m.role_key, ''))) = 'parent'
      ),
      EXISTS (
        SELECT 1
        FROM public.school_memberships m
        WHERE m.school_id = p_school_id
          AND m.user_id = p_user_id
          AND pg_catalog.lower(pg_catalog.btrim(COALESCE(m.role_key, ''))) = 'parent'
          AND COALESCE(m.status, 'active') = 'active'
      )
    INTO v_has_parent_membership, v_has_active_parent_membership;

    IF v_has_parent_membership AND NOT v_has_active_parent_membership THEN
      RETURN false;
    END IF;
  END IF;

  -- Verify an active guardian link to an active student in this exact school
  IF to_regclass('public.student_guardians') IS NOT NULL THEN
    IF to_regclass('public.students') IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1
        FROM public.student_guardians g
        JOIN public.students s
          ON s.id = g.student_id
         AND s.school_id = g.school_id
        WHERE g.school_id = p_school_id
          AND g.guardian_user_id = p_user_id
          AND COALESCE(s.active, true) = true
      ) INTO v_has_active_guardian_link;
    ELSE
      SELECT EXISTS (
        SELECT 1
        FROM public.student_guardians g
        WHERE g.school_id = p_school_id
          AND g.guardian_user_id = p_user_id
      ) INTO v_has_active_guardian_link;
    END IF;
  END IF;

  -- Require an active guardian link to an active student in p_school_id (and no inactive parent membership)
  RETURN v_has_active_guardian_link;
END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_is_radio_admin(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_is_radio_admin(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.schoolflow_is_radio_teacher(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_is_radio_teacher(uuid, uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION private.schoolflow_is_radio_parent(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_is_radio_parent(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Update Channel Access & Transmit Authorization Helpers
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
        -- 2. School-wide Staff Broadcast channel: same-school staff ONLY (never parents or students)
        OR (
          c.channel_type = 'broadcast'
          AND c.channel_category <> 'parents_broadcast'
          AND private.schoolflow_is_radio_staff(c.school_id, p_user_id)
        )
        -- 3. Dedicated Teacher-Only channel: same-school teachers ONLY
        OR (
          c.channel_type = 'group'
          AND c.channel_category = 'teachers'
          AND private.schoolflow_is_radio_teacher(c.school_id, p_user_id)
        )
        -- 4. Private 1:1 & Department/Colleague Group channels: same-school staff members ONLY
        OR (
          c.channel_type IN ('private', 'group')
          AND c.channel_category NOT IN ('teachers', 'parents_broadcast')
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
        --    Parents are receive-only; teachers and other staff cannot transmit to parents.
        (
          c.channel_type = 'broadcast'
          AND c.channel_category = 'parents_broadcast'
          AND private.schoolflow_is_radio_admin(c.school_id, p_user_id)
        )
        -- 2. School-wide Staff Broadcast channel: leadership (admin / head_teacher) only
        OR (
          c.channel_type = 'broadcast'
          AND c.channel_category <> 'parents_broadcast'
          AND private.schoolflow_is_radio_leadership(c.school_id, p_user_id)
        )
        -- 3. Dedicated Teacher-Only channel: same-school teachers ONLY
        OR (
          c.channel_type = 'group'
          AND c.channel_category = 'teachers'
          AND private.schoolflow_is_radio_teacher(c.school_id, p_user_id)
        )
        -- 4. Private 1:1 & Department/Colleague Groups: active non-listener staff members
        OR (
          c.channel_type IN ('private', 'group')
          AND c.channel_category NOT IN ('teachers', 'parents_broadcast')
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

REVOKE ALL ON FUNCTION private.schoolflow_can_transmit_radio_channel(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_can_transmit_radio_channel(uuid, uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. Dedicated Channel Provisioning RPCs (Teacher-Only & Parents Broadcast)
-- ---------------------------------------------------------------------------

-- Ensure the school's Teacher-Only communication channel exists (strictly teachers only)
CREATE OR REPLACE FUNCTION public.schoolflow_radio_ensure_teachers_channel(p_school_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_channel_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required.' USING ERRCODE = '42501';
  END IF;
  IF p_school_id IS NULL OR NOT private.schoolflow_is_radio_teacher(p_school_id, v_uid) THEN
    RAISE EXCEPTION 'Only teachers in this school can access the Teachers Channel.' USING ERRCODE = '42501';
  END IF;
  IF NOT private.schoolflow_subscription_access_allowed(p_school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive.' USING ERRCODE = '42501';
  END IF;

  SELECT c.id INTO v_channel_id
  FROM public.radio_channels c
  WHERE c.school_id = p_school_id
    AND c.channel_type = 'group'
    AND c.channel_category = 'teachers'
    AND c.slug = 'teachers-only'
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
      'teachers',
      'Teachers Channel',
      'Dedicated teacher-only radio channel for teachers in this school.',
      'teachers-only',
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

-- Ensure the school's Admin-to-Parent Broadcast channel exists (admin or active parent only)
CREATE OR REPLACE FUNCTION public.schoolflow_radio_ensure_parents_broadcast_channel(p_school_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_channel_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required.' USING ERRCODE = '42501';
  END IF;
  IF p_school_id IS NULL OR NOT (
    private.schoolflow_is_radio_admin(p_school_id, v_uid)
    OR private.schoolflow_is_radio_parent(p_school_id, v_uid)
  ) THEN
    RAISE EXCEPTION 'Only school administrators and active parents in this school can access Parents Broadcast.' USING ERRCODE = '42501';
  END IF;
  IF NOT private.schoolflow_subscription_access_allowed(p_school_id) THEN
    RAISE EXCEPTION 'School subscription is inactive.' USING ERRCODE = '42501';
  END IF;

  SELECT c.id INTO v_channel_id
  FROM public.radio_channels c
  WHERE c.school_id = p_school_id
    AND c.channel_type = 'broadcast'
    AND c.channel_category = 'parents_broadcast'
    AND c.slug = 'parents-broadcast'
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
      'parents_broadcast',
      'Parents Broadcast',
      'Official live voice announcements from school administrators to all parents in this school (receive-only for parents).',
      'parents-broadcast',
      false,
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

REVOKE ALL ON FUNCTION public.schoolflow_radio_ensure_teachers_channel(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_radio_ensure_teachers_channel(uuid) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.schoolflow_radio_ensure_parents_broadcast_channel(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_radio_ensure_parents_broadcast_channel(uuid) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Update Atomic Floor-Lock Acquisition RPC for Strict Role Separation
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.schoolflow_radio_acquire_floor(
  p_channel_id uuid,
  p_lease_seconds integer DEFAULT 45,
  p_is_emergency boolean DEFAULT false,
  p_transport_mode text DEFAULT 'webrtc'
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
  v_tx_id uuid;
  v_new_epoch bigint;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required.' USING ERRCODE = '42501';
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
    ELSIF v_chan.channel_category = 'teachers' THEN
      RAISE EXCEPTION 'Only teachers in this school can transmit on the Teachers Channel.' USING ERRCODE = '42501';
    ELSE
      RAISE EXCEPTION 'You do not have permission to transmit on this channel.' USING ERRCODE = '42501';
    END IF;
  END IF;

  v_role := COALESCE(private.schoolflow_radio_user_role(v_chan.school_id, v_uid), 'staff');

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

  -- Parents Broadcast always uses reliable instant PTT-burst relay for school-wide parent delivery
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
    v_now + pg_catalog.make_interval(secs => v_lease),
    'ACQUIRED'::text;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_radio_acquire_floor(uuid, integer, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_radio_acquire_floor(uuid, integer, boolean, text) TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 6. Harden RLS Policies Across Channels, Voice Messages, Reads & Realtime
--    (Preserves trg_radio_channel_members_guard_role_update untouched!)
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('public.radio_channels') IS NOT NULL THEN
    -- Prevent non-admins from directly creating parents_broadcast or teachers system channels via REST
    DROP POLICY IF EXISTS radio_channels_insert_authorized ON public.radio_channels;
    CREATE POLICY radio_channels_insert_authorized ON public.radio_channels
      FOR INSERT TO authenticated
      WITH CHECK (
        created_by = (SELECT auth.uid())
        AND private.schoolflow_is_radio_staff(school_id)
        AND private.schoolflow_subscription_access_allowed(school_id)
        AND (
          -- Official department groups & school broadcast: leadership only
          (
            channel_type = 'group'
            AND channel_category = 'department'
            AND emergency_override_dnd = false
            AND private.schoolflow_is_radio_leadership(school_id)
          )
          -- Colleague / Teacher groups: leadership or teachers (never emergency/broadcast)
          OR (
            channel_type = 'group'
            AND channel_category = 'colleague'
            AND emergency_override_dnd = false
            AND private.schoolflow_radio_user_role(school_id) IN ('admin', 'head_teacher', 'teacher')
          )
          -- School-wide broadcast: leadership only
          OR (
            channel_type = 'broadcast'
            AND channel_category = 'broadcast'
            AND private.schoolflow_is_radio_leadership(school_id)
          )
          -- Parents Broadcast: admin only
          OR (
            channel_type = 'broadcast'
            AND channel_category = 'parents_broadcast'
            AND private.schoolflow_is_radio_admin(school_id)
          )
        )
      );

    -- Prevent non-admins from mutating parents_broadcast or teachers channels
    DROP POLICY IF EXISTS radio_channels_update_authorized ON public.radio_channels;
    CREATE POLICY radio_channels_update_authorized ON public.radio_channels
      FOR UPDATE TO authenticated
      USING (
        private.schoolflow_subscription_access_allowed(school_id)
        AND (
          (channel_category = 'parents_broadcast' AND private.schoolflow_is_radio_admin(school_id))
          OR (
            channel_category NOT IN ('parents_broadcast', 'teachers')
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
            channel_category NOT IN ('parents_broadcast', 'teachers')
            AND private.schoolflow_is_radio_staff(school_id)
            AND (
              private.schoolflow_is_radio_leadership(school_id)
              OR (created_by = (SELECT auth.uid()) AND channel_type = 'group' AND channel_category = 'colleague')
            )
          )
        )
      );
  END IF;

  -- Strictly bind voice message inserts so non-admins cannot spoof emergency or parents_broadcast
  IF to_regclass('public.radio_voice_messages') IS NOT NULL THEN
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
              c.channel_category <> 'teachers'
              OR private.schoolflow_is_radio_teacher(c.school_id)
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

  -- Allow active parents to mark listened ONLY on messages in channels they can access (parents_broadcast)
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
            AND private.schoolflow_can_access_radio_channel(vm.channel_id)
        )
      )
      WITH CHECK (
        user_id = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1
          FROM public.radio_voice_messages vm
          WHERE vm.id = radio_voice_message_reads.message_id
            AND vm.school_id = radio_voice_message_reads.school_id
            AND private.schoolflow_can_access_radio_channel(vm.channel_id)
        )
      );
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 7. Realtime Channel Authorization (Parent Receive-Only Broadcast Topic)
--    - Staff presence topic 'radio-school:<schoolId>:presence' remains STAFF-ONLY.
--    - Dedicated parent broadcast topic 'radio-parents:<schoolId>:broadcast':
--        * SELECT: same-school admin OR active same-school parent ONLY.
--        * INSERT: same-school admin ONLY (parents are strictly receive-only).
--    - Channel topic 'radio-channel:<schoolId>:<channelId>':
--        * SELECT: anyone authorized by private.schoolflow_can_access_radio_channel.
--        * INSERT: staff on staff channels, or admin ONLY on parents_broadcast (never parents).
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
          AND pg_catalog.split_part(realtime.topic(), ':', 3) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
          AND private.schoolflow_can_access_radio_channel((pg_catalog.split_part(realtime.topic(), ':', 3))::uuid)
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
          AND private.schoolflow_can_access_radio_channel((pg_catalog.split_part(realtime.topic(), ':', 3))::uuid)
          AND private.schoolflow_is_radio_staff((pg_catalog.split_part(realtime.topic(), ':', 2))::uuid)
        )
      );
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
