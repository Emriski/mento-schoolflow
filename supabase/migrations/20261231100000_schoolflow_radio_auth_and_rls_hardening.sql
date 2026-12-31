-- SchoolFlow Radio — Authorization, Group-Creation RETURNING RLS & Cross-Tenant Binding Hardening
-- Strictly additive & idempotent. Staging only; apply chronologically after 20261227100000 and 20261227100500.
-- Preserves full RLS, school-level isolation, and staff-only access (parents & students remain excluded).

BEGIN;

-- 1. Normalize role keys consistently (whitespace/hyphens -> underscores) and order memberships deterministically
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
    SELECT pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.btrim(sm.role_key)), '[\s-]+', '_', 'g')
    INTO v_role
    FROM public.school_memberships sm
    WHERE sm.school_id = p_school_id
      AND sm.user_id = p_user_id
      AND sm.status = 'active'
    ORDER BY sm.created_at ASC
    LIMIT 1;
    IF v_role IS NOT NULL AND v_role <> '' THEN
      RETURN v_role;
    END IF;
  END IF;

  SELECT pg_catalog.regexp_replace(pg_catalog.lower(pg_catalog.btrim(p.role)), '[\s-]+', '_', 'g')
  INTO v_role
  FROM public.profiles p
  WHERE p.id = p_user_id
    AND p.school_id = p_school_id
  LIMIT 1;

  RETURN NULLIF(v_role, '');
END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_radio_user_role(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_radio_user_role(uuid, uuid) TO authenticated, service_role;

-- 2. Fix radio_channels SELECT policy so INSERT ... RETURNING * succeeds for group creators
--    immediately before radio_channel_members rows are inserted, while maintaining strict school isolation.
DO $$
BEGIN
  IF to_regclass('public.radio_channels') IS NOT NULL THEN
    DROP POLICY IF EXISTS radio_channels_select_authorized ON public.radio_channels;
    CREATE POLICY radio_channels_select_authorized ON public.radio_channels
      FOR SELECT TO authenticated
      USING (
        private.schoolflow_can_access_radio_channel(id)
        OR (
          created_by = (SELECT auth.uid())
          AND private.schoolflow_is_radio_staff(school_id)
        )
      );
  END IF;
END $$;

-- 3. Prevent self-escalation of member_role via radio_channel_members_update_own while still allowing
--    members to toggle their own muted / last_read_at settings.
--    Uses SECURITY INVOKER (least privilege) so trusted SECURITY DEFINER RPCs owned by postgres/service_role
--    can perform vetted membership syncs without being blocked by direct-UPDATE caller restrictions.
CREATE OR REPLACE FUNCTION private.schoolflow_radio_guard_member_role_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  -- Allow trusted server/service_role and vetted SECURITY DEFINER RPC updates (cannot be spoofed by authenticated)
  IF pg_catalog.current_user IN ('postgres', 'supabase_admin', 'service_role') OR v_uid IS NULL THEN
    RETURN NEW;
  END IF;

  -- Block cross-school or cross-channel row tampering
  IF NEW.school_id IS DISTINCT FROM OLD.school_id
     OR NEW.channel_id IS DISTINCT FROM OLD.channel_id
     OR NEW.user_id IS DISTINCT FROM OLD.user_id
  THEN
    RAISE EXCEPTION 'Cannot reassign radio channel membership ownership.' USING ERRCODE = '42501';
  END IF;

  -- Only school leadership or channel owners/moderators may change member_role
  IF NEW.member_role IS DISTINCT FROM OLD.member_role THEN
    IF NOT (
      private.schoolflow_is_radio_leadership(OLD.school_id, v_uid)
      OR EXISTS (
        SELECT 1
        FROM public.radio_channel_members m
        WHERE m.channel_id = OLD.channel_id
          AND m.school_id = OLD.school_id
          AND m.user_id = v_uid
          AND m.member_role IN ('owner', 'moderator')
      )
    ) THEN
      RAISE EXCEPTION 'You do not have permission to change radio channel member roles.' USING ERRCODE = '42501';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_radio_guard_member_role_update() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_radio_guard_member_role_update() TO authenticated, service_role;

DO $$
BEGIN
  IF to_regclass('public.radio_channel_members') IS NOT NULL THEN
    DROP TRIGGER IF EXISTS trg_radio_channel_members_guard_role_update ON public.radio_channel_members;
    CREATE TRIGGER trg_radio_channel_members_guard_role_update
      BEFORE UPDATE ON public.radio_channel_members
      FOR EACH ROW
      EXECUTE FUNCTION private.schoolflow_radio_guard_member_role_update();
  END IF;
END $$;

-- 4. Strictly bind school_id to radio_channels.school_id on upload intents & voice messages inserts
DO $$
BEGIN
  IF to_regclass('public.radio_upload_intents') IS NOT NULL THEN
    DROP POLICY IF EXISTS radio_upload_intents_own_insert ON public.radio_upload_intents;
    CREATE POLICY radio_upload_intents_own_insert ON public.radio_upload_intents
      FOR INSERT TO authenticated
      WITH CHECK (
        uploader_user_id = (SELECT auth.uid())
        AND EXISTS (
          SELECT 1
          FROM public.radio_channels c
          WHERE c.id = radio_upload_intents.channel_id
            AND c.school_id = radio_upload_intents.school_id
            AND c.is_archived = false
        )
        AND private.schoolflow_can_transmit_radio_channel(channel_id)
        AND private.schoolflow_subscription_access_allowed(school_id)
      );
  END IF;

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
        )
        AND private.schoolflow_can_transmit_radio_channel(channel_id)
        AND private.schoolflow_subscription_access_allowed(school_id)
        AND (
          is_emergency = false
          OR private.schoolflow_is_radio_leadership(school_id)
        )
      );
  END IF;
END $$;

-- 5. Ensure private channel participants retain talk permission when re-opening a 1:1 channel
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
    SELECT COALESCE(NULLIF(pg_catalog.btrim(p.full_name), ''), 'Direct Radio') INTO v_target_name
    FROM public.profiles p
    WHERE p.id = p_target_user_id
      AND p.school_id = p_school_id
    LIMIT 1;

    INSERT INTO public.radio_channels (
      school_id, channel_type, channel_category, name, direct_pair_key, created_by
    )
    VALUES (
      p_school_id, 'private', 'private', COALESCE(v_target_name, 'Direct Radio'), v_pair_key, v_uid
    )
    ON CONFLICT (school_id, direct_pair_key) WHERE channel_type = 'private' AND direct_pair_key IS NOT NULL
    DO UPDATE SET updated_at = pg_catalog.now()
    RETURNING id INTO v_channel_id;
  END IF;

  INSERT INTO public.radio_channel_members (school_id, channel_id, user_id, member_role, added_by)
  VALUES
    (p_school_id, v_channel_id, v_uid, 'member', v_uid),
    (p_school_id, v_channel_id, p_target_user_id, 'member', v_uid)
  ON CONFLICT (channel_id, user_id) DO UPDATE
    SET member_role = CASE
      WHEN public.radio_channel_members.member_role = 'listener' THEN 'member'
      ELSE public.radio_channel_members.member_role
    END;

  INSERT INTO public.radio_channel_locks (channel_id, school_id)
  VALUES (v_channel_id, p_school_id)
  ON CONFLICT (channel_id) DO NOTHING;

  RETURN v_channel_id;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_radio_ensure_private_channel(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_radio_ensure_private_channel(uuid, uuid) TO authenticated, service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';
