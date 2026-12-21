-- Staff users who are also verified guardians must retain access to
-- their own children's fee and result records. Remove legacy profile exclusions.
BEGIN;

DROP POLICY IF EXISTS "Parents read fees for linked students" ON public.school_fee_records;
CREATE POLICY "Parents read fees for linked students"
  ON public.school_fee_records
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.student_guardians g
      WHERE g.student_id = school_fee_records.student_id
        AND g.school_id = school_fee_records.school_id
        AND g.guardian_user_id = (SELECT auth.uid())
    )
  );

DROP POLICY IF EXISTS "Parents read results for linked students" ON public.student_results;
CREATE POLICY "Parents read results for linked students"
  ON public.student_results
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.student_guardians g
      WHERE g.student_id = student_results.student_id
        AND g.school_id = student_results.school_id
        AND g.guardian_user_id = (SELECT auth.uid())
    )
  );

COMMIT;
