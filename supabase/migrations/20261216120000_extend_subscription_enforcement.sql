-- Extend SchoolFlow subscription lockout enforcement to all operational tables
-- added after the initial 20261208140902_enforce_subscription_access.sql migration.
-- Strictly additive & idempotent: checks for both the subscription helper functions
-- and each table's existence before attaching restrictive policies and write triggers.

DO $$
DECLARE
  v_table_name text;
  has_rls_helper boolean;
  has_trigger_helper boolean;
BEGIN
  has_rls_helper :=
    to_regprocedure('private.schoolflow_current_user_subscription_access_allowed(uuid)') IS NOT NULL;
  has_trigger_helper :=
    to_regprocedure('private.schoolflow_enforce_active_subscription()') IS NOT NULL;

  IF NOT has_rls_helper AND NOT has_trigger_helper THEN
    RAISE NOTICE 'SchoolFlow subscription helpers not installed yet; skipping extended enforcement.';
    RETURN;
  END IF;

  FOREACH v_table_name IN ARRAY ARRAY[
    'school_announcements',
    'announcement_reads',
    'school_meetings',
    'school_subjects',
    'class_subject_assignments',
    'homework_submissions',
    'class_grade_weightings',
    'school_grading_scales',
    'school_fee_discounts',
    'school_admission_number_configs',
    'school_admission_number_sequences',
    'school_admission_number_allocations',
    'school_fee_transfer_proofs',
    'class_timetables',
    'class_homework'
  ]
  LOOP
    IF to_regclass('public.' || v_table_name) IS NULL THEN
      CONTINUE;
    END IF;

    -- Confirm the table carries a school_id column before binding school-scoped rules
    IF NOT EXISTS (
      SELECT 1
      FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND c.table_name = v_table_name
        AND c.column_name = 'school_id'
    ) THEN
      CONTINUE;
    END IF;

    IF has_rls_helper THEN
      EXECUTE format(
        'DROP POLICY IF EXISTS %I ON public.%I',
        'subscription_access_' || v_table_name,
        v_table_name
      );
      EXECUTE format(
        'CREATE POLICY %I ON public.%I AS RESTRICTIVE FOR ALL TO authenticated USING (private.schoolflow_current_user_subscription_access_allowed(school_id)) WITH CHECK (private.schoolflow_current_user_subscription_access_allowed(school_id))',
        'subscription_access_' || v_table_name,
        v_table_name
      );
    END IF;

    IF has_trigger_helper THEN
      EXECUTE format(
        'DROP TRIGGER IF EXISTS enforce_active_subscription ON public.%I',
        v_table_name
      );
      EXECUTE format(
        'CREATE TRIGGER enforce_active_subscription BEFORE INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION private.schoolflow_enforce_active_subscription()',
        v_table_name
      );
    END IF;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
