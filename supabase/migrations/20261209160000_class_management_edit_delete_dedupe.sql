-- SchoolFlow Class Management (Edit, Delete & Duplicate Cleanup)
-- 1. Ensures school admins & head teachers can insert, update, and delete classes for their school.
-- 2. Adds atomic RPC schoolflow_delete_class(p_class_id, p_reassign_class_id) that safely moves linked
--    students/records before deleting a class (or deletes cleanly when empty).
-- 3. Adds RPC schoolflow_dedupe_school_classes(p_school_id) that merges canonical duplicate classes
--    such as "JSS 1" / "JS1" / "JS 1" or "SSS 3" / "SS3" / "SS 3".

CREATE OR REPLACE FUNCTION public.schoolflow_canonical_class_key(p_name text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v text := lower(btrim(regexp_replace(coalesce(p_name, ''), '[._/]+', ' ', 'g')));
  m text[];
BEGIN
  v := regexp_replace(v, '\s+', ' ', 'g');
  IF v = '' THEN RETURN ''; END IF;

  m := regexp_match(v, '^pre[\s-]*nursery(?:\s+([a-z0-9]+))?$');
  IF m IS NOT NULL THEN
    RETURN CASE WHEN m[1] IS NOT NULL THEN 'pre-nursery ' || m[1] ELSE 'pre-nursery' END;
  END IF;

  m := regexp_match(v, '^(?:junior\s+secondary(?:\s+school)?|j\s*s\s*s|j\s*s)\s*(\d+)\s*([a-z][a-z0-9-]*)?$');
  IF m IS NOT NULL THEN
    RETURN CASE
      WHEN m[2] IS NOT NULL AND char_length(m[2]) = 1 THEN 'js ' || m[1] || m[2]
      WHEN m[2] IS NOT NULL THEN 'js ' || m[1] || ' ' || m[2]
      ELSE 'js ' || m[1]
    END;
  END IF;

  m := regexp_match(v, '^(?:senior\s+secondary(?:\s+school)?|s\s*s\s*s|s\s*s)\s*(\d+)\s*([a-z][a-z0-9-]*)?$');
  IF m IS NOT NULL THEN
    RETURN CASE
      WHEN m[2] IS NOT NULL AND char_length(m[2]) = 1 THEN 'ss ' || m[1] || m[2]
      WHEN m[2] IS NOT NULL THEN 'ss ' || m[1] || ' ' || m[2]
      ELSE 'ss ' || m[1]
    END;
  END IF;

  m := regexp_match(v, '^(?:primary|pry)\s*(\d+)\s*([a-z][a-z0-9-]*)?$');
  IF m IS NOT NULL THEN
    RETURN CASE
      WHEN m[2] IS NOT NULL AND char_length(m[2]) = 1 THEN 'primary ' || m[1] || m[2]
      WHEN m[2] IS NOT NULL THEN 'primary ' || m[1] || ' ' || m[2]
      ELSE 'primary ' || m[1]
    END;
  END IF;

  m := regexp_match(v, '^(?:nursery|nur)\s*(\d+)\s*([a-z][a-z0-9-]*)?$');
  IF m IS NOT NULL THEN
    RETURN CASE
      WHEN m[2] IS NOT NULL AND char_length(m[2]) = 1 THEN 'nursery ' || m[1] || m[2]
      WHEN m[2] IS NOT NULL THEN 'nursery ' || m[1] || ' ' || m[2]
      ELSE 'nursery ' || m[1]
    END;
  END IF;

  RETURN regexp_replace(v, '(\d)\s+([a-z])$', '\1\2');
END;
$$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'classes' AND policyname = 'classes_leadership_delete'
  ) THEN
    CREATE POLICY classes_leadership_delete
      ON public.classes
      FOR DELETE
      TO authenticated
      USING (
        EXISTS (
          SELECT 1 FROM public.profiles p
          WHERE p.id = (SELECT auth.uid())
            AND p.school_id = classes.school_id
            AND p.role IN ('admin', 'head_teacher')
        )
        OR EXISTS (
          SELECT 1 FROM public.school_memberships m
          WHERE m.user_id = (SELECT auth.uid())
            AND m.school_id = classes.school_id
            AND m.role_key IN ('admin', 'head_teacher')
            AND m.status = 'active'
        )
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.schoolflow_delete_class(
  p_class_id uuid,
  p_reassign_class_id uuid DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_school_id uuid;
  v_class_name text;
  v_allowed boolean := false;
  v_student_count integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT school_id, name INTO v_school_id, v_class_name
  FROM public.classes
  WHERE id = p_class_id;

  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'Class not found.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid AND p.school_id = v_school_id AND p.role IN ('admin', 'head_teacher')
  ) OR EXISTS (
    SELECT 1 FROM public.school_memberships m
    WHERE m.user_id = v_uid AND m.school_id = v_school_id AND m.role_key IN ('admin', 'head_teacher') AND m.status = 'active'
  )
  INTO v_allowed;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Only school admins or head teachers can delete classes.' USING ERRCODE = '42501';
  END IF;

  SELECT count(*) INTO v_student_count
  FROM public.students
  WHERE school_id = v_school_id AND class_id = p_class_id;

  IF p_reassign_class_id IS NOT NULL THEN
    IF p_reassign_class_id = p_class_id THEN
      RAISE EXCEPTION 'Choose a different destination class for student reassignment.';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM public.classes WHERE id = p_reassign_class_id AND school_id = v_school_id
    ) THEN
      RAISE EXCEPTION 'Destination class does not belong to this school.';
    END IF;

    UPDATE public.students
    SET class_id = p_reassign_class_id
    WHERE school_id = v_school_id AND class_id = p_class_id;

    UPDATE public.attendance_sessions
    SET class_id = p_reassign_class_id
    WHERE school_id = v_school_id AND class_id = p_class_id
      AND NOT EXISTS (
        SELECT 1 FROM public.attendance_sessions existing
        WHERE existing.school_id = v_school_id
          AND existing.class_id = p_reassign_class_id
          AND existing.attendance_date = attendance_sessions.attendance_date
      );

    IF to_regclass('public.school_meetings') IS NOT NULL THEN
      EXECUTE 'UPDATE public.school_meetings SET class_id = $1 WHERE school_id = $2 AND class_id = $3'
        USING p_reassign_class_id, v_school_id, p_class_id;
    END IF;
  ELSIF v_student_count > 0 THEN
    RAISE EXCEPTION 'This class still has % student(s). Reassign them to another class before deleting.', v_student_count;
  END IF;

  DELETE FROM public.attendance_sessions
  WHERE school_id = v_school_id AND class_id = p_class_id;

  DELETE FROM public.classes
  WHERE id = p_class_id AND school_id = v_school_id;

  RETURN jsonb_build_object(
    'deleted_class_id', p_class_id,
    'deleted_class_name', v_class_name,
    'reassigned_students', v_student_count,
    'reassigned_to', p_reassign_class_id
  );
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_delete_class(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_delete_class(uuid, uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_dedupe_school_classes(p_school_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_allowed boolean := false;
  v_group record;
  v_dup record;
  v_merged_count integer := 0;
  v_moved_students integer := 0;
  v_moved integer := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = v_uid AND p.school_id = p_school_id AND p.role IN ('admin', 'head_teacher')
  ) OR EXISTS (
    SELECT 1 FROM public.school_memberships m
    WHERE m.user_id = v_uid AND m.school_id = p_school_id AND m.role_key IN ('admin', 'head_teacher') AND m.status = 'active'
  )
  INTO v_allowed;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Only school admins or head teachers can clean up duplicate classes.' USING ERRCODE = '42501';
  END IF;

  FOR v_group IN
    WITH ranked AS (
      SELECT
        c.id,
        c.name,
        c.teacher_id,
        public.schoolflow_canonical_class_key(c.name) AS ckey,
        (SELECT count(*) FROM public.students s WHERE s.school_id = p_school_id AND s.class_id = c.id) AS student_cnt,
        row_number() OVER (
          PARTITION BY public.schoolflow_canonical_class_key(c.name)
          ORDER BY
            (SELECT count(*) FROM public.students s WHERE s.school_id = p_school_id AND s.class_id = c.id) DESC,
            (c.teacher_id IS NOT NULL) DESC,
            (c.name ~ '\s') DESC,
            c.id ASC
        ) AS rn
      FROM public.classes c
      WHERE c.school_id = p_school_id
    )
    SELECT ckey, max(id::text) FILTER (WHERE rn = 1)::uuid AS keep_id
    FROM ranked
    GROUP BY ckey
    HAVING count(*) > 1
  LOOP
    FOR v_dup IN
      SELECT id FROM public.classes
      WHERE school_id = p_school_id
        AND public.schoolflow_canonical_class_key(name) = v_group.ckey
        AND id <> v_group.keep_id
    LOOP
      UPDATE public.students
      SET class_id = v_group.keep_id
      WHERE school_id = p_school_id AND class_id = v_dup.id;
      GET DIAGNOSTICS v_moved = ROW_COUNT;
      v_moved_students := v_moved_students + v_moved;

      UPDATE public.attendance_sessions
      SET class_id = v_group.keep_id
      WHERE school_id = p_school_id AND class_id = v_dup.id
        AND NOT EXISTS (
          SELECT 1 FROM public.attendance_sessions existing
          WHERE existing.school_id = p_school_id
            AND existing.class_id = v_group.keep_id
            AND existing.attendance_date = attendance_sessions.attendance_date
        );

      IF to_regclass('public.school_meetings') IS NOT NULL THEN
        EXECUTE 'UPDATE public.school_meetings SET class_id = $1 WHERE school_id = $2 AND class_id = $3'
          USING v_group.keep_id, p_school_id, v_dup.id;
      END IF;

      DELETE FROM public.attendance_sessions
      WHERE school_id = p_school_id AND class_id = v_dup.id;

      DELETE FROM public.classes
      WHERE id = v_dup.id AND school_id = p_school_id;

      v_merged_count := v_merged_count + 1;
    END LOOP;
  END LOOP;

  RETURN jsonb_build_object(
    'removed_duplicates', v_merged_count,
    'moved_students', v_moved_students
  );
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_dedupe_school_classes(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_dedupe_school_classes(uuid) TO authenticated;
