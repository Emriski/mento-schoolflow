-- A teacher status-only update should not prevent an ungraded student from adding or revising the written answer.
-- A score or teacher note is the actual grading lock.
BEGIN;

DROP POLICY IF EXISTS students_update_own_unmarked_homework
  ON public.homework_submissions;

CREATE POLICY students_update_own_unmarked_homework
ON public.homework_submissions
FOR UPDATE
TO authenticated
USING (
  schoolflow_student_linked_to_student(student_id, school_id)
  AND score IS NULL
  AND teacher_note IS NULL
  AND EXISTS (
    SELECT 1
    FROM public.students s
    JOIN public.class_homework h
      ON h.school_id = s.school_id
     AND h.class_id = s.class_id
    WHERE s.id = homework_submissions.student_id
      AND h.id = homework_submissions.homework_id
      AND h.school_id = homework_submissions.school_id
      AND s.active IS TRUE
      AND s.admission_status = 'admitted'
  )
)
WITH CHECK (
  status = 'submitted'
  AND score IS NULL
  AND teacher_note IS NULL
  AND submission_text IS NOT NULL
  AND char_length(btrim(submission_text)) BETWEEN 1 AND 20000
  AND schoolflow_student_linked_to_student(student_id, school_id)
  AND EXISTS (
    SELECT 1
    FROM public.students s
    JOIN public.class_homework h
      ON h.school_id = s.school_id
     AND h.class_id = s.class_id
    WHERE s.id = homework_submissions.student_id
      AND h.id = homework_submissions.homework_id
      AND h.school_id = homework_submissions.school_id
      AND s.active IS TRUE
      AND s.admission_status = 'admitted'
  )
);

COMMIT;
