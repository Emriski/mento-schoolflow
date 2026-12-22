-- Keep policy-only SECURITY DEFINER helpers out of the exposed public RPC schema.
-- RLS policies call the private helpers directly; authenticated users no longer get
-- standalone RPC access to boolean probes for attendance or student membership.

CREATE OR REPLACE FUNCTION private.schoolflow_staff_can_access_attendance(
  p_session_id uuid,
  p_student_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT EXISTS (
    SELECT 1
    FROM public.attendance_sessions s
    JOIN public.classes c ON c.id = s.class_id
    JOIN public.students st ON st.id = p_student_id
    WHERE s.id = p_session_id
      AND s.school_id = public.schoolflow_my_school_id()
      AND private.schoolflow_subscription_access_allowed(s.school_id)
      AND st.school_id = s.school_id
      AND st.class_id = c.id
      AND (
        public.schoolflow_my_role() = ANY (ARRAY['admin','head_teacher'])
        OR c.teacher_id = (SELECT auth.uid())
      )
  );
$function$;

CREATE OR REPLACE FUNCTION private.schoolflow_staff_can_access_session(
  p_class_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT private.schoolflow_subscription_access_allowed(p_school_id)
    AND EXISTS (
      SELECT 1
      FROM public.classes c
      WHERE c.id = p_class_id
        AND c.school_id = p_school_id
        AND (
          public.schoolflow_my_role() = ANY (ARRAY['admin','head_teacher'])
          OR c.teacher_id = (SELECT auth.uid())
        )
    );
$function$;

CREATE OR REPLACE FUNCTION private.schoolflow_student_in_school(
  p_student_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
  SELECT
    (SELECT auth.uid()) IS NOT NULL
    AND private.schoolflow_current_user_subscription_access_allowed(p_school_id)
    AND (
      private.schoolflow_has_school_role(p_school_id, ARRAY['admin']::text[])
      OR EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND p.school_id = p_school_id
          AND p.role = 'admin'
      )
    )
    AND EXISTS (
      SELECT 1
      FROM public.students s
      WHERE s.id = p_student_id
        AND s.school_id = p_school_id
    );
$function$;

GRANT USAGE ON SCHEMA private TO authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_staff_can_access_attendance(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_staff_can_access_session(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_student_in_school(uuid, uuid) TO authenticated;

ALTER POLICY "Assigned teacher inserts attendance records"
  ON public.attendance_records
  WITH CHECK (
    marked_by = (SELECT auth.uid())
    AND private.schoolflow_staff_can_access_attendance(session_id, student_id)
  );

ALTER POLICY "Assigned teacher or leadership updates attendance records"
  ON public.attendance_records
  USING (
    private.schoolflow_staff_can_access_attendance(session_id, student_id)
    AND (
      public.schoolflow_my_role() = ANY (ARRAY['admin'::text, 'head_teacher'::text])
      OR marked_by = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    marked_by = (SELECT auth.uid())
    AND private.schoolflow_staff_can_access_attendance(session_id, student_id)
  );

ALTER POLICY "Attendance records read permitted"
  ON public.attendance_records
  USING (private.schoolflow_staff_can_access_attendance(session_id, student_id));

ALTER POLICY "Assigned teacher inserts attendance session"
  ON public.attendance_sessions
  WITH CHECK (
    school_id = public.schoolflow_my_school_id()
    AND marked_by = (SELECT auth.uid())
    AND private.schoolflow_staff_can_access_session(class_id, school_id)
  );

ALTER POLICY "Assigned teacher or leadership updates attendance session"
  ON public.attendance_sessions
  USING (
    school_id = public.schoolflow_my_school_id()
    AND (
      public.schoolflow_my_role() = ANY (ARRAY['admin'::text, 'head_teacher'::text])
      OR (
        marked_by = (SELECT auth.uid())
        AND private.schoolflow_staff_can_access_session(class_id, school_id)
      )
    )
  )
  WITH CHECK (
    school_id = public.schoolflow_my_school_id()
    AND private.schoolflow_staff_can_access_session(class_id, school_id)
    AND (
      public.schoolflow_my_role() = ANY (ARRAY['admin'::text, 'head_teacher'::text])
      OR marked_by = (SELECT auth.uid())
    )
  );

ALTER POLICY "Admins insert student guardian details"
  ON public.student_guardians
  WITH CHECK (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(school_id, ARRAY['admin'::text])
    AND private.schoolflow_student_in_school(student_id, school_id)
  );

ALTER POLICY "Admins update student guardian details"
  ON public.student_guardians
  USING (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(school_id, ARRAY['admin'::text])
  )
  WITH CHECK (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND private.schoolflow_has_school_role(school_id, ARRAY['admin'::text])
    AND private.schoolflow_student_in_school(student_id, school_id)
  );

REVOKE EXECUTE ON FUNCTION public.schoolflow_staff_can_access_attendance(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.schoolflow_staff_can_access_session(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.schoolflow_student_in_school(uuid, uuid)
  FROM PUBLIC, anon, authenticated;
