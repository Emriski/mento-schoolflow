-- Mento SchoolFlow: Report Card Publishing & Itemized Fee Breakdown Columns (Additive Migration)
-- 1. Creates public.student_report_cards for teacher/principal remarks, next-term date,
--    and explicit report card publish/release state (with strict school + parent/student RLS).
-- 2. Adds optional itemized fee_items (jsonb) and due_date (date) columns to school_fee_records
--    so Parent Financial Dashboard renders real itemized charges & deadlines without inventing data.
-- 3. Adds optional payment instruction columns on schools (bank_name, bank_account_name,
--    bank_account_number, payment_instructions) for parent payment clarity.
-- Do NOT apply directly to production until staging verification is complete.

BEGIN;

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

-- Staff in the school can insert/update report cards for their school
DROP POLICY IF EXISTS student_report_cards_staff_write ON public.student_report_cards;
CREATE POLICY student_report_cards_staff_write
  ON public.student_report_cards
  FOR ALL TO authenticated
  USING (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher', 'teacher'])
  )
  WITH CHECK (
    private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher', 'teacher'])
  );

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

-- 3. Optional additive payment instruction fields on schools (read-only for parents)
ALTER TABLE IF EXISTS public.schools
  ADD COLUMN IF NOT EXISTS bank_name text,
  ADD COLUMN IF NOT EXISTS bank_account_name text,
  ADD COLUMN IF NOT EXISTS bank_account_number text,
  ADD COLUMN IF NOT EXISTS payment_instructions text;

COMMIT;

NOTIFY pgrst, 'reload schema';
