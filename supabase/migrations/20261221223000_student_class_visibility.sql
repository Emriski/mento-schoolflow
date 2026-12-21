BEGIN;

DROP POLICY IF EXISTS "Students read their own class" ON public.classes;
CREATE POLICY "Students read their own class"
  ON public.classes FOR SELECT TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.students st
      WHERE st.school_id = classes.school_id
        AND st.class_id = classes.id
        AND public.schoolflow_student_linked_to_student(st.id, st.school_id)
    )
  );

COMMIT;
