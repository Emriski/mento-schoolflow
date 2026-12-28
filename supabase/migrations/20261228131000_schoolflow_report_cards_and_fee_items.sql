-- Mento SchoolFlow: Report Card Publishing & Itemized Fee Breakdown Columns (Additive Migration)
-- 1. Creates public.student_report_cards for teacher/principal remarks, next-term date,
--    and explicit report card publish/release state (with strict school + parent/student RLS).
-- 2. Adds optional itemized fee_items (jsonb) and due_date (date) columns to school_fee_records
--    so Parent Financial Dashboard renders real itemized charges & deadlines without inventing data.
-- 3. Adds optional payment instruction columns on schools (bank_name, bank_account_name,
--    bank_account_number, payment_instructions) for parent payment clarity.
-- Do NOT apply directly to production until staging verification is complete.

BEGIN;

CREATE SCHEMA IF NOT EXISTS private;

-- 1. Term Report Cards (publishing control + remarks + metadata)
CREATE TABLE IF NOT EXISTS public.student_report_cards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  class_id uuid REFERENCES public.classes(id) ON DELETE SET NULL,
  academic_year text NOT NULL CHECK (char_length(trim(academic_year)) BETWEEN 4 AND 20),
  term text NOT NULL CHECK (char_length(trim(term)) BETWEEN 2 AND 40),
  teacher_comment text DEFAULT '' CHECK (char_length(coalesce(teacher_comment, '')) <= 500),
  principal_comment text DEFAULT '' CHECK (char_length(coalesce(principal_comment, '')) <= 500),
  conduct_rating text DEFAULT '' CHECK (char_length(coalesce(conduct_rating, '')) <= 60),
  next_term_begins date,
  is_published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  published_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT student_report_cards_unique UNIQUE (school_id, student_id, academic_year, term)
);

CREATE INDEX IF NOT EXISTS idx_student_report_cards_school_term
  ON public.student_report_cards (school_id, academic_year, term, class_id);

CREATE INDEX IF NOT EXISTS idx_student_report_cards_student
  ON public.student_report_cards (school_id, student_id, is_published);

ALTER TABLE public.student_report_cards ENABLE ROW LEVEL SECURITY;

-- Staff in the school can read all report cards for their school
DROP POLICY IF EXISTS student_report_cards_staff_read ON public.student_report_cards;
CREATE POLICY student_report_cards_staff_read
  ON public.student_report_cards
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher', 'teacher'])
  );

-- Leadership (admin / head_teacher) have full write & publish control within their school
DROP POLICY IF EXISTS student_report_cards_staff_write ON public.student_report_cards;
DROP POLICY IF EXISTS student_report_cards_leadership_write ON public.student_report_cards;
CREATE POLICY student_report_cards_leadership_write
  ON public.student_report_cards
  FOR ALL TO authenticated
  USING (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher'])
  )
  WITH CHECK (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher'])
  );

-- Teachers can insert or update ONLY draft teacher_comment / conduct_rating (cannot publish or delete)
DROP POLICY IF EXISTS student_report_cards_teacher_insert ON public.student_report_cards;
CREATE POLICY student_report_cards_teacher_insert
  ON public.student_report_cards
  FOR INSERT TO authenticated
  WITH CHECK (
    private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
    AND is_published = false
    AND published_at IS NULL
    AND published_by IS NULL
    AND coalesce(principal_comment, '') = ''
    AND next_term_begins IS NULL
  );

DROP POLICY IF EXISTS student_report_cards_teacher_update ON public.student_report_cards;
CREATE POLICY student_report_cards_teacher_update
  ON public.student_report_cards
  FOR UPDATE TO authenticated
  USING (
    private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
    AND is_published = false
  )
  WITH CHECK (
    private.schoolflow_has_school_role(school_id, ARRAY['teacher'])
    AND is_published = false
  );

-- Defense-in-depth trigger preventing teachers from modifying leadership-only fields via direct PostgREST calls
CREATE OR REPLACE FUNCTION private.schoolflow_guard_report_card_write()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := now();
  IF (SELECT auth.role()) = 'authenticated' THEN
    IF NOT private.schoolflow_has_school_role(NEW.school_id, ARRAY['admin', 'head_teacher']) THEN
      IF TG_OP = 'INSERT' THEN
        IF NEW.is_published = true
           OR NEW.published_at IS NOT NULL
           OR NEW.published_by IS NOT NULL
           OR coalesce(NEW.principal_comment, '') <> ''
           OR NEW.next_term_begins IS NOT NULL THEN
          RAISE EXCEPTION 'Only administrators or head teachers can publish report cards or edit principal remarks.';
        END IF;
      ELSIF TG_OP = 'UPDATE' THEN
        IF NEW.school_id IS DISTINCT FROM OLD.school_id
           OR NEW.student_id IS DISTINCT FROM OLD.student_id
           OR NEW.is_published IS DISTINCT FROM OLD.is_published
           OR NEW.published_at IS DISTINCT FROM OLD.published_at
           OR NEW.published_by IS DISTINCT FROM OLD.published_by
           OR NEW.principal_comment IS DISTINCT FROM OLD.principal_comment
           OR NEW.next_term_begins IS DISTINCT FROM OLD.next_term_begins THEN
          RAISE EXCEPTION 'Only administrators or head teachers can publish report cards or edit principal remarks.';
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_student_report_cards_guard ON public.student_report_cards;
CREATE TRIGGER trg_student_report_cards_guard
  BEFORE INSERT OR UPDATE ON public.student_report_cards
  FOR EACH ROW
  EXECUTE FUNCTION private.schoolflow_guard_report_card_write();

-- Parents can ONLY read published report cards for their verified linked children
DROP POLICY IF EXISTS student_report_cards_parent_read ON public.student_report_cards;
CREATE POLICY student_report_cards_parent_read
  ON public.student_report_cards
  FOR SELECT TO authenticated
  USING (
    is_published = true
    AND EXISTS (
      SELECT 1 FROM public.student_guardians g
      WHERE g.school_id = student_report_cards.school_id
        AND g.student_id = student_report_cards.student_id
        AND g.guardian_user_id = (SELECT auth.uid())
    )
  );

-- Students can ONLY read their own published report cards
DROP POLICY IF EXISTS student_report_cards_student_read ON public.student_report_cards;
CREATE POLICY student_report_cards_student_read
  ON public.student_report_cards
  FOR SELECT TO authenticated
  USING (
    is_published = true
    AND EXISTS (
      SELECT 1 FROM public.student_user_links l
      WHERE l.school_id = student_report_cards.school_id
        AND l.student_id = student_report_cards.student_id
        AND l.user_id = (SELECT auth.uid())
        AND l.status = 'active'
    )
  );

REVOKE ALL ON public.student_report_cards FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.student_report_cards TO authenticated;
GRANT ALL ON public.student_report_cards TO service_role;

-- 2. Optional additive columns on school_fee_records for real itemized charges & deadlines
ALTER TABLE IF EXISTS public.school_fee_records
  ADD COLUMN IF NOT EXISTS due_date date,
  ADD COLUMN IF NOT EXISTS fee_items jsonb NOT NULL DEFAULT '[]'::jsonb;

DO $$
BEGIN
  IF to_regclass('public.school_fee_records') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conrelid = 'public.school_fee_records'::regclass
         AND conname = 'school_fee_records_fee_items_array_check'
     ) THEN
    ALTER TABLE public.school_fee_records
      ADD CONSTRAINT school_fee_records_fee_items_array_check
      CHECK (jsonb_typeof(fee_items) = 'array');
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_school_fee_records_school_due_date
  ON public.school_fee_records (school_id, due_date)
  WHERE due_date IS NOT NULL;

-- 3. Reusable itemized fee structures for authorized administrators & bursars
CREATE TABLE IF NOT EXISTS public.school_fee_structures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) BETWEEN 2 AND 120),
  academic_year text NOT NULL CHECK (char_length(trim(academic_year)) BETWEEN 4 AND 20),
  term text NOT NULL CHECK (term IN ('First Term', 'Second Term', 'Third Term')),
  class_id uuid REFERENCES public.classes(id) ON DELETE SET NULL,
  due_date date,
  fee_items jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(fee_items) = 'array'),
  total_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
  note text DEFAULT '' CHECK (char_length(coalesce(note, '')) <= 240),
  notes text DEFAULT '' CHECK (char_length(coalesce(notes, '')) <= 400),
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.school_fee_structures
  ADD COLUMN IF NOT EXISTS notes text DEFAULT '',
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF to_regclass('public.school_fee_structures') IS NOT NULL
     AND NOT EXISTS (
       SELECT 1 FROM pg_constraint
       WHERE conrelid = 'public.school_fee_structures'::regclass
         AND conname = 'school_fee_structures_notes_len_check'
     ) THEN
    ALTER TABLE public.school_fee_structures
      ADD CONSTRAINT school_fee_structures_notes_len_check
      CHECK (char_length(coalesce(notes, '')) <= 400);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS idx_school_fee_structures_school_term
  ON public.school_fee_structures (school_id, is_active, academic_year, term, class_id);

CREATE OR REPLACE FUNCTION private.schoolflow_touch_fee_structures_updated_at()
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

DROP TRIGGER IF EXISTS trg_school_fee_structures_touch ON public.school_fee_structures;
CREATE TRIGGER trg_school_fee_structures_touch
  BEFORE UPDATE ON public.school_fee_structures
  FOR EACH ROW
  EXECUTE FUNCTION private.schoolflow_touch_fee_structures_updated_at();

CREATE OR REPLACE FUNCTION private.schoolflow_can_manage_school_finance(p_school_id uuid)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL OR p_school_id IS NULL THEN
    RETURN false;
  END IF;

  IF private.schoolflow_has_school_role(p_school_id, ARRAY['admin', 'bursar', 'finance']) THEN
    RETURN true;
  END IF;

  IF to_regclass('public.school_ownership_history') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.school_ownership_history o
      WHERE o.school_id = p_school_id
        AND o.owner_user_id = v_uid
        AND COALESCE(o.status, 'active') = 'active'
    ) THEN
      RETURN true;
    END IF;
  END IF;

  IF to_regclass('public.school_finance_permissions') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1
      FROM public.school_finance_permissions fp
      WHERE fp.school_id = p_school_id
        AND fp.user_id = v_uid
        AND COALESCE(fp.status, 'active') = 'active'
        AND fp.permission_key IN ('finance.fees.manage', 'finance.manage')
    ) THEN
      RETURN true;
    END IF;
  END IF;

  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION private.schoolflow_can_manage_school_finance(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_can_manage_school_finance(uuid) TO authenticated, service_role;

ALTER TABLE public.school_fee_structures ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS school_fee_structures_finance_all ON public.school_fee_structures;
CREATE POLICY school_fee_structures_finance_all
  ON public.school_fee_structures
  FOR ALL TO authenticated
  USING (
    private.schoolflow_can_manage_school_finance(school_id)
  )
  WITH CHECK (
    private.schoolflow_can_manage_school_finance(school_id)
  );

REVOKE ALL ON public.school_fee_structures FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.school_fee_structures TO authenticated;
GRANT ALL ON public.school_fee_structures TO service_role;

-- 4. Optional additive payment instruction fields on schools (read-only for parents)
ALTER TABLE IF EXISTS public.schools
  ADD COLUMN IF NOT EXISTS bank_name text,
  ADD COLUMN IF NOT EXISTS bank_account_name text,
  ADD COLUMN IF NOT EXISTS bank_account_number text,
  ADD COLUMN IF NOT EXISTS payment_instructions text;

COMMIT;

NOTIFY pgrst, 'reload schema';
