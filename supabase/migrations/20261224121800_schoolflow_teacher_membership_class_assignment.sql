-- Align the class teacher selector with multi-school staff memberships.
-- The UI lists teachers from active school_memberships as well as legacy profiles.
-- RLS must validate the selected teacher against that same source of truth.

CREATE OR REPLACE FUNCTION private.schoolflow_is_teacher_member(
  p_teacher_id uuid,
  p_school_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    p_teacher_id IS NOT NULL
    AND p_school_id IS NOT NULL
    AND (
      EXISTS (
        SELECT 1
        FROM public.school_memberships sm
        WHERE sm.user_id = p_teacher_id
          AND sm.school_id = p_school_id
          AND sm.status = 'active'
          AND sm.role_key = 'teacher'
      )
      OR (
        EXISTS (
          SELECT 1
          FROM public.profiles p
          WHERE p.id = p_teacher_id
            AND p.school_id = p_school_id
            AND p.role = 'teacher'
        )
        AND NOT EXISTS (
          SELECT 1
          FROM public.school_memberships sm
          WHERE sm.user_id = p_teacher_id
            AND sm.school_id = p_school_id
        )
      )
    );
$$;

REVOKE ALL ON FUNCTION private.schoolflow_is_teacher_member(uuid,uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.schoolflow_is_teacher_member(uuid,uuid) TO authenticated;

DROP POLICY IF EXISTS "Leadership inserts classes" ON public.classes;
CREATE POLICY "Leadership inserts classes"
ON public.classes
FOR INSERT
TO authenticated
WITH CHECK (
  school_id = public.schoolflow_my_school_id()
  AND public.schoolflow_my_role() = ANY (ARRAY['admin','head_teacher']::text[])
  AND (
    teacher_id IS NULL
    OR private.schoolflow_is_teacher_member(teacher_id,school_id)
  )
);

DROP POLICY IF EXISTS "Leadership updates classes" ON public.classes;
CREATE POLICY "Leadership updates classes"
ON public.classes
FOR UPDATE
TO authenticated
USING (
  school_id = public.schoolflow_my_school_id()
  AND public.schoolflow_my_role() = ANY (ARRAY['admin','head_teacher']::text[])
)
WITH CHECK (
  school_id = public.schoolflow_my_school_id()
  AND public.schoolflow_my_role() = ANY (ARRAY['admin','head_teacher']::text[])
  AND (
    teacher_id IS NULL
    OR private.schoolflow_is_teacher_member(teacher_id,school_id)
  )
);
