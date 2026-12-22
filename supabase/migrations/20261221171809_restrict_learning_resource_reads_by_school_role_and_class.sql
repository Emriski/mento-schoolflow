BEGIN;

-- 1. Class subject assignments
DROP POLICY IF EXISTS
  "school_members_read_subject_assignments"
ON public.class_subject_assignments;

CREATE POLICY "authorised_users_read_subject_assignments"
ON public.class_subject_assignments
FOR SELECT
TO authenticated
USING (
  private.schoolflow_has_school_role(
    school_id,
    ARRAY['admin', 'head_teacher']
  )
  OR (
    private.schoolflow_has_school_role(
      school_id,
      ARRAY['teacher']
    )
    AND teacher_id = (SELECT auth.uid())
  )
  OR EXISTS (
    SELECT 1
    FROM public.student_guardians sg
    JOIN public.students st
      ON st.id = sg.student_id
     AND st.school_id = sg.school_id
    WHERE sg.guardian_user_id = (SELECT auth.uid())
      AND sg.school_id = class_subject_assignments.school_id
      AND st.class_id = class_subject_assignments.class_id
      AND st.active = true
  )
);

-- 2. School subjects
DROP POLICY IF EXISTS
  "school_members_read_subjects"
ON public.school_subjects;

CREATE POLICY "authorised_users_read_school_subjects"
ON public.school_subjects
FOR SELECT
TO authenticated
USING (
  private.schoolflow_has_school_role(
    school_id,
    ARRAY['admin', 'head_teacher']
  )
  OR (
    private.schoolflow_has_school_role(
      school_id,
      ARRAY['teacher']
    )
    AND EXISTS (
      SELECT 1
      FROM public.class_subject_assignments csa
      WHERE csa.school_id = school_subjects.school_id
        AND csa.subject_id = school_subjects.id
        AND csa.teacher_id = (SELECT auth.uid())
    )
  )
  OR EXISTS (
    SELECT 1
    FROM public.class_subject_assignments csa
    JOIN public.student_guardians sg
      ON sg.school_id = csa.school_id
    JOIN public.students st
      ON st.id = sg.student_id
     AND st.school_id = sg.school_id
     AND st.class_id = csa.class_id
    WHERE csa.school_id = school_subjects.school_id
      AND csa.subject_id = school_subjects.id
      AND sg.guardian_user_id = (SELECT auth.uid())
      AND st.active = true
  )
);

-- 3. Class homework
DROP POLICY IF EXISTS
  "homework_read"
ON public.class_homework;

CREATE POLICY "authorised_users_read_class_homework"
ON public.class_homework
FOR SELECT
TO authenticated
USING (
  private.schoolflow_has_school_role(
    school_id,
    ARRAY['admin', 'head_teacher']
  )
  OR (
    private.schoolflow_has_school_role(
      school_id,
      ARRAY['teacher']
    )
    AND (
      EXISTS (
        SELECT 1
        FROM public.classes c
        WHERE c.id = class_homework.class_id
          AND c.school_id = class_homework.school_id
          AND c.teacher_id = (SELECT auth.uid())
      )
      OR EXISTS (
        SELECT 1
        FROM public.class_subject_assignments csa
        JOIN public.school_subjects ss
          ON ss.id = csa.subject_id
         AND ss.school_id = csa.school_id
        WHERE csa.school_id = class_homework.school_id
          AND csa.class_id = class_homework.class_id
          AND csa.teacher_id = (SELECT auth.uid())
          AND lower(trim(ss.name)) =
              lower(trim(class_homework.subject))
      )
    )
  )
  OR EXISTS (
    SELECT 1
    FROM public.student_guardians sg
    JOIN public.students st
      ON st.id = sg.student_id
     AND st.school_id = sg.school_id
    WHERE sg.guardian_user_id = (SELECT auth.uid())
      AND sg.school_id = class_homework.school_id
      AND st.class_id = class_homework.class_id
      AND st.active = true
  )
);

COMMIT;
