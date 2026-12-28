-- SchoolFlow Daily Planner: Additive All-Day Activity Upgrade
-- Safe to run on databases that already applied 20261228100000_schoolflow_daily_planner.sql.
-- Preserves all existing rows, RLS policies, roles, and school tenant boundaries.

BEGIN;

ALTER TABLE IF EXISTS public.daily_planner_blocks
  ADD COLUMN IF NOT EXISTS is_all_day boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF to_regclass('public.daily_planner_blocks') IS NOT NULL THEN
    ALTER TABLE public.daily_planner_blocks
      DROP CONSTRAINT IF EXISTS daily_planner_blocks_block_kind_check;
    ALTER TABLE public.daily_planner_blocks
      ADD CONSTRAINT daily_planner_blocks_block_kind_check
      CHECK (block_kind IN ('custom', 'preset', 'task', 'linked_school_item', 'all_day'));

    ALTER TABLE public.daily_planner_blocks
      DROP CONSTRAINT IF EXISTS daily_planner_blocks_time_order_chk;
    ALTER TABLE public.daily_planner_blocks
      ADD CONSTRAINT daily_planner_blocks_time_order_chk CHECK (
        (is_all_day = true AND start_time IS NULL AND end_time IS NULL)
        OR (
          is_all_day = false AND (
            (start_time IS NULL AND end_time IS NULL)
            OR (start_time IS NOT NULL AND end_time IS NOT NULL AND start_time < end_time)
          )
        )
      );
  END IF;
END
$$;

COMMIT;

NOTIFY pgrst, 'reload schema';
