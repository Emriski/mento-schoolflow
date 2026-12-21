-- Enable students to submit written answers to class homework.
-- Students may create or revise only their own unmarked submission.
BEGIN;

ALTER TABLE public.homework_submissions
  ADD COLUMN IF NOT EXISTS submission_text text,
  ADD COLUMN IF NOT EXISTS submitted_at timestamptz;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.homework_submissions'::regclass
      AND conname = 'homework_submissions_submission_text_length_check'
  ) THEN
    ALTER TABLE public.homework_submissions
      ADD CONSTRAINT homework_submissions_submission_text_length_check
      CHECK (submission_text IS NULL OR char_length(submission_text) <= 20000);
  END IF;
END;
$migration$;

CREATE OR REPLACE FUNCTION private.schoolflow_stamp_homework_submission()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $function$
BEGIN
  NEW.updated_at := now();
  IF NEW.status = 'submitted' AND NEW.submitted_at IS NULL THEN
    NEW.submitted_at := now();
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS schoolflow_stamp_homework_submission
  ON public.homework_submissions;

CREATE TRIGGER schoolflow_stamp_homework_submission
BEFORE INSERT OR UPDATE ON public.homework_submissions
FOR EACH ROW
EXECUTE FUNCTION private.schoolflow_stamp_homework_submission();

DROP POLICY IF EXISTS students_submit_own_homework
  ON public.homework_submissions;

CREATE POLICY students_submit_own_homework
ON public.homework_submissions
FOR INSERT
TO authenticated
WITH CHECK (
  status = 'submitted'
  AND score IS NULL
  AND teacher_note IS NULL
  AND marked_by IS NULL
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
  AND marked_by IS NULL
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
  AND marked_by IS NULL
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

-- The student portal needs read + constrained submission privileges only.
-- Staff updates continue through the server-side service-role academics API.
REVOKE ALL ON TABLE public.homework_submissions FROM anon;
REVOKE ALL ON TABLE public.homework_submissions FROM authenticated;
GRANT SELECT ON TABLE public.homework_submissions TO authenticated;
GRANT INSERT (school_id, homework_id, student_id, status, submission_text)
  ON TABLE public.homework_submissions TO authenticated;
GRANT UPDATE (status, submission_text)
  ON TABLE public.homework_submissions TO authenticated;

COMMIT;
