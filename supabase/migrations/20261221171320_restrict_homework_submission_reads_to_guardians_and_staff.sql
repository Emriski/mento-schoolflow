BEGIN;

DROP POLICY IF EXISTS
  "school_members_read_homework_submissions"
ON public.homework_submissions;

CREATE POLICY "guardians_read_linked_homework_submissions"
ON public.homework_submissions
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.student_guardians sg
    WHERE sg.guardian_user_id = (SELECT auth.uid())
      AND sg.school_id = homework_submissions.school_id
      AND sg.student_id = homework_submissions.student_id
  )
);

COMMIT;
