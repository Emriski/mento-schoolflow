-- SchoolFlow Daily Planner (structured daily schedule, all-day items, goals, presets, and reflections)
-- Additive migration: preserves all existing authentication, roles, tables, and multi-tenant isolation.
-- Every planner row is strictly private to (school_id, user_id) and verified via school membership/guardian/student link.

BEGIN;

CREATE SCHEMA IF NOT EXISTS private;

CREATE OR REPLACE FUNCTION public.schoolflow_planner_user_in_school(p_school_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_has_membership_row boolean := false;
BEGIN
  IF v_uid IS NULL OR p_school_id IS NULL THEN
    RETURN false;
  END IF;

  -- Active organization-level owner/admin covering this school
  IF to_regclass('public.organization_memberships') IS NOT NULL
     AND to_regclass('public.schools') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.schools s
      JOIN public.organization_memberships om
        ON om.organization_id = s.organization_id
      WHERE s.id = p_school_id
        AND om.user_id = v_uid
        AND COALESCE(om.status, 'active') = 'active'
        AND om.role_key IN ('organization_owner', 'organization_admin')
    ) THEN
      RETURN true;
    END IF;
  END IF;

  -- Authoritative multi-school membership (checked BEFORE legacy profiles so revoked memberships cannot bypass)
  IF to_regclass('public.school_memberships') IS NOT NULL THEN
    SELECT EXISTS (
      SELECT 1
      FROM public.school_memberships m
      WHERE m.user_id = v_uid
        AND m.school_id = p_school_id
    ) INTO v_has_membership_row;

    IF v_has_membership_row THEN
      RETURN EXISTS (
        SELECT 1
        FROM public.school_memberships m
        WHERE m.user_id = v_uid
          AND m.school_id = p_school_id
          AND COALESCE(m.status, 'active') = 'active'
      );
    END IF;
  END IF;

  -- Legacy single-school staff profile fallback (only when no school_memberships row exists for this school)
  IF to_regclass('public.profiles') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.profiles p
      WHERE p.id = v_uid
        AND p.school_id = p_school_id
    ) THEN
      RETURN true;
    END IF;
  END IF;

  -- Verified parent/guardian link in this school
  IF to_regclass('public.student_guardians') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.student_guardians g
      WHERE g.guardian_user_id = v_uid
        AND g.school_id = p_school_id
    ) THEN
      RETURN true;
    END IF;
  END IF;

  -- Active student account link in this school
  IF to_regclass('public.student_user_links') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.student_user_links l
      WHERE l.user_id = v_uid
        AND l.school_id = p_school_id
        AND COALESCE(l.status, 'active') = 'active'
    ) THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_planner_user_in_school(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_planner_user_in_school(uuid) TO authenticated, service_role;

-- 1. Personal scheduled time blocks & daily checklist tasks
CREATE TABLE IF NOT EXISTS public.daily_planner_blocks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  portal_role text NOT NULL DEFAULT 'staff'
    CHECK (portal_role IN ('student', 'parent', 'staff', 'teacher', 'admin', 'head_teacher', 'finance', 'bursar', 'security', 'front_desk')),
  plan_date date NOT NULL,
  title text NOT NULL CHECK (char_length(trim(title)) BETWEEN 1 AND 160),
  notes text NOT NULL DEFAULT '' CHECK (char_length(notes) <= 1000),
  start_time text NULL CHECK (start_time IS NULL OR start_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  end_time text NULL CHECK (end_time IS NULL OR end_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  is_all_day boolean NOT NULL DEFAULT false,
  category_key text NOT NULL DEFAULT 'study' CHECK (char_length(trim(category_key)) BETWEEN 1 AND 40),
  color_hex text NOT NULL DEFAULT '#2563eb' CHECK (color_hex ~ '^#[0-9a-fA-F]{6}$'),
  block_kind text NOT NULL DEFAULT 'custom' CHECK (block_kind IN ('custom', 'preset', 'task', 'linked_school_item', 'all_day')),
  preset_key text NULL CHECK (preset_key IS NULL OR char_length(preset_key) <= 48),
  priority text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high')),
  is_completed boolean NOT NULL DEFAULT false,
  source_ref_type text NULL CHECK (source_ref_type IS NULL OR source_ref_type IN ('timetable', 'homework', 'assessment', 'announcement', 'meeting')),
  source_ref_id text NULL CHECK (source_ref_id IS NULL OR char_length(source_ref_id) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT daily_planner_blocks_time_order_chk CHECK (
    (is_all_day = true AND start_time IS NULL AND end_time IS NULL)
    OR (
      is_all_day = false AND (
        (start_time IS NULL AND end_time IS NULL)
        OR (start_time IS NOT NULL AND end_time IS NOT NULL AND start_time < end_time)
      )
    )
  )
);

CREATE INDEX IF NOT EXISTS idx_daily_planner_blocks_user_date
  ON public.daily_planner_blocks (school_id, user_id, plan_date, start_time);

-- 2. Daily focus, top goals, evening review reflection, and preset-applied flag
CREATE TABLE IF NOT EXISTS public.daily_planner_days (
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  plan_date date NOT NULL,
  daily_focus text NOT NULL DEFAULT '' CHECK (char_length(daily_focus) <= 220),
  goals jsonb NOT NULL DEFAULT '[]'::jsonb,
  reflection text NOT NULL DEFAULT '' CHECK (char_length(reflection) <= 2000),
  presets_applied boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, user_id, plan_date)
);

-- 3. Per-user, per-school custom category colors & automatic daily routine presets
CREATE TABLE IF NOT EXISTS public.daily_planner_preferences (
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  portal_role text NOT NULL DEFAULT 'staff'
    CHECK (portal_role IN ('student', 'parent', 'staff', 'teacher', 'admin', 'head_teacher', 'finance', 'bursar', 'security', 'front_desk')),
  auto_apply_presets boolean NOT NULL DEFAULT true,
  day_start_hour smallint NOT NULL DEFAULT 6 CHECK (day_start_hour BETWEEN 4 AND 9),
  day_end_hour smallint NOT NULL DEFAULT 22 CHECK (day_end_hour BETWEEN 18 AND 23),
  categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  presets jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, user_id)
);

-- Enable Row Level Security on all planner tables
ALTER TABLE public.daily_planner_blocks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_planner_days ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.daily_planner_preferences ENABLE ROW LEVEL SECURITY;

-- Strict per-user + per-school RLS policies for daily_planner_blocks
DROP POLICY IF EXISTS daily_planner_blocks_select_own ON public.daily_planner_blocks;
CREATE POLICY daily_planner_blocks_select_own
  ON public.daily_planner_blocks FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

DROP POLICY IF EXISTS daily_planner_blocks_insert_own ON public.daily_planner_blocks;
CREATE POLICY daily_planner_blocks_insert_own
  ON public.daily_planner_blocks FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

DROP POLICY IF EXISTS daily_planner_blocks_update_own ON public.daily_planner_blocks;
CREATE POLICY daily_planner_blocks_update_own
  ON public.daily_planner_blocks FOR UPDATE TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  )
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

DROP POLICY IF EXISTS daily_planner_blocks_delete_own ON public.daily_planner_blocks;
CREATE POLICY daily_planner_blocks_delete_own
  ON public.daily_planner_blocks FOR DELETE TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

-- Strict per-user + per-school RLS policies for daily_planner_days
DROP POLICY IF EXISTS daily_planner_days_select_own ON public.daily_planner_days;
CREATE POLICY daily_planner_days_select_own
  ON public.daily_planner_days FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

DROP POLICY IF EXISTS daily_planner_days_insert_own ON public.daily_planner_days;
CREATE POLICY daily_planner_days_insert_own
  ON public.daily_planner_days FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

DROP POLICY IF EXISTS daily_planner_days_update_own ON public.daily_planner_days;
CREATE POLICY daily_planner_days_update_own
  ON public.daily_planner_days FOR UPDATE TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  )
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

DROP POLICY IF EXISTS daily_planner_days_delete_own ON public.daily_planner_days;
CREATE POLICY daily_planner_days_delete_own
  ON public.daily_planner_days FOR DELETE TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

-- Strict per-user + per-school RLS policies for daily_planner_preferences
DROP POLICY IF EXISTS daily_planner_preferences_select_own ON public.daily_planner_preferences;
CREATE POLICY daily_planner_preferences_select_own
  ON public.daily_planner_preferences FOR SELECT TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

DROP POLICY IF EXISTS daily_planner_preferences_insert_own ON public.daily_planner_preferences;
CREATE POLICY daily_planner_preferences_insert_own
  ON public.daily_planner_preferences FOR INSERT TO authenticated
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

DROP POLICY IF EXISTS daily_planner_preferences_update_own ON public.daily_planner_preferences;
CREATE POLICY daily_planner_preferences_update_own
  ON public.daily_planner_preferences FOR UPDATE TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  )
  WITH CHECK (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

DROP POLICY IF EXISTS daily_planner_preferences_delete_own ON public.daily_planner_preferences;
CREATE POLICY daily_planner_preferences_delete_own
  ON public.daily_planner_preferences FOR DELETE TO authenticated
  USING (
    (SELECT auth.uid()) = user_id
    AND public.schoolflow_planner_user_in_school(school_id)
  );

-- Keep updated_at current on every update
CREATE OR REPLACE FUNCTION private.schoolflow_touch_daily_planner_updated_at()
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

DROP TRIGGER IF EXISTS trg_daily_planner_blocks_touch ON public.daily_planner_blocks;
CREATE TRIGGER trg_daily_planner_blocks_touch
  BEFORE UPDATE ON public.daily_planner_blocks
  FOR EACH ROW
  EXECUTE FUNCTION private.schoolflow_touch_daily_planner_updated_at();

DROP TRIGGER IF EXISTS trg_daily_planner_days_touch ON public.daily_planner_days;
CREATE TRIGGER trg_daily_planner_days_touch
  BEFORE UPDATE ON public.daily_planner_days
  FOR EACH ROW
  EXECUTE FUNCTION private.schoolflow_touch_daily_planner_updated_at();

DROP TRIGGER IF EXISTS trg_daily_planner_preferences_touch ON public.daily_planner_preferences;
CREATE TRIGGER trg_daily_planner_preferences_touch
  BEFORE UPDATE ON public.daily_planner_preferences
  FOR EACH ROW
  EXECUTE FUNCTION private.schoolflow_touch_daily_planner_updated_at();

-- Explicit least-privilege table grants
REVOKE ALL ON public.daily_planner_blocks FROM PUBLIC, anon;
REVOKE ALL ON public.daily_planner_days FROM PUBLIC, anon;
REVOKE ALL ON public.daily_planner_preferences FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_planner_blocks TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_planner_days TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_planner_preferences TO authenticated;

GRANT ALL ON public.daily_planner_blocks TO service_role;
GRANT ALL ON public.daily_planner_days TO service_role;
GRANT ALL ON public.daily_planner_preferences TO service_role;

COMMIT;

NOTIFY pgrst, 'reload schema';

