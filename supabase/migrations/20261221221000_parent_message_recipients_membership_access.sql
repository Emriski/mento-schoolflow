-- Preserve guardian-to-school integrity and allow parent appointment/message
-- recipient lookup to resolve staff from school memberships, even when a
-- multi-school staff account has no legacy profile row for this school.
BEGIN;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'public.student_guardians'::regclass
      AND conname = 'student_guardians_school_student_fkey'
  ) THEN
    ALTER TABLE public.student_guardians
      ADD CONSTRAINT student_guardians_school_student_fkey
      FOREIGN KEY (school_id, student_id)
      REFERENCES public.students (school_id, id)
      ON DELETE CASCADE
      NOT VALID;
  END IF;
END;
$$;

ALTER TABLE public.student_guardians
  VALIDATE CONSTRAINT student_guardians_school_student_fkey;

CREATE OR REPLACE FUNCTION private.schoolflow_parent_message_recipients_for_student(
  p_role text,
  p_student_id uuid DEFAULT NULL,
  p_school_id uuid DEFAULT NULL
)
RETURNS TABLE(id uuid, full_name text, role text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign-in required';
  END IF;

  IF p_role IS NULL OR p_role NOT IN ('teacher', 'admin') THEN
    RAISE EXCEPTION 'Invalid recipient role';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.student_guardians g
    JOIN public.students st
      ON st.id = g.student_id
     AND st.school_id = g.school_id
    WHERE g.guardian_user_id = v_uid
      AND (p_student_id IS NULL OR g.student_id = p_student_id)
      AND (p_school_id IS NULL OR g.school_id = p_school_id)
  ) THEN
    RAISE EXCEPTION 'No linked student account found for this parent account';
  END IF;

  IF p_role = 'admin' THEN
    RETURN QUERY
    WITH linked_schools AS (
      SELECT DISTINCT g.school_id
      FROM public.student_guardians g
      JOIN public.students st
        ON st.id = g.student_id
       AND st.school_id = g.school_id
      WHERE g.guardian_user_id = v_uid
        AND (p_student_id IS NULL OR g.student_id = p_student_id)
        AND (p_school_id IS NULL OR g.school_id = p_school_id)
        AND private.schoolflow_subscription_access_allowed(g.school_id)
    ),
    recipients AS (
      -- Current school memberships are authoritative and do not require a
      -- legacy profiles row for this school.
      SELECT
        sm.user_id AS id,
        COALESCE(
          NULLIF(btrim(p.full_name), ''),
          NULLIF(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
          'School Admin'
        )::text AS full_name,
        sm.role_key::text AS role
      FROM linked_schools ls
      JOIN public.school_memberships sm
        ON sm.school_id = ls.school_id
       AND sm.status = 'active'
       AND sm.role_key IN ('admin', 'head_teacher')
      LEFT JOIN public.profiles p ON p.id = sm.user_id
      LEFT JOIN auth.users u ON u.id = sm.user_id

      UNION

      -- Retain legacy profile-only administrators only when the school has
      -- never had a membership row for that account.
      SELECT
        p.id,
        COALESCE(
          NULLIF(btrim(p.full_name), ''),
          NULLIF(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
          'School Admin'
        )::text,
        p.role::text
      FROM linked_schools ls
      JOIN public.profiles p
        ON p.school_id = ls.school_id
       AND p.role IN ('admin', 'head_teacher')
      LEFT JOIN auth.users u ON u.id = p.id
      WHERE NOT EXISTS (
        SELECT 1
        FROM public.school_memberships sm_any
        WHERE sm_any.school_id = ls.school_id
          AND sm_any.user_id = p.id
      )

      UNION

      -- Organisation owners/admins also act as administrators for their
      -- organisation's schools, including schools without a direct membership.
      SELECT
        om.user_id,
        COALESCE(
          NULLIF(btrim(p.full_name), ''),
          NULLIF(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
          'School Admin'
        )::text,
        'admin'::text
      FROM linked_schools ls
      JOIN public.schools s ON s.id = ls.school_id
      JOIN public.organizations o
        ON o.id = s.organization_id
       AND o.status = 'active'
      JOIN public.organization_memberships om
        ON om.organization_id = o.id
       AND om.status = 'active'
       AND om.role_key IN ('organization_owner', 'organization_admin')
      LEFT JOIN public.profiles p ON p.id = om.user_id
      LEFT JOIN auth.users u ON u.id = om.user_id
    )
    SELECT DISTINCT r.id, r.full_name, r.role
    FROM recipients r
    ORDER BY r.full_name;
    RETURN;
  END IF;

  RETURN QUERY
  WITH linked_students AS (
    SELECT DISTINCT g.school_id, g.student_id
    FROM public.student_guardians g
    JOIN public.students st
      ON st.id = g.student_id
     AND st.school_id = g.school_id
    WHERE g.guardian_user_id = v_uid
      AND (p_student_id IS NULL OR g.student_id = p_student_id)
      AND (p_school_id IS NULL OR g.school_id = p_school_id)
      AND private.schoolflow_subscription_access_allowed(g.school_id)
  )
  SELECT DISTINCT
    p.id,
    COALESCE(
      NULLIF(btrim(p.full_name), ''),
      NULLIF(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
      'Class Teacher'
    )::text AS full_name,
    COALESCE(sm.role_key, p.role)::text AS role
  FROM linked_students ls
  JOIN public.students st
    ON st.id = ls.student_id
   AND st.school_id = ls.school_id
   AND st.active = true
  JOIN public.classes c
    ON c.id = st.class_id
   AND c.school_id = ls.school_id
   AND c.teacher_id IS NOT NULL
  JOIN public.profiles p ON p.id = c.teacher_id
  LEFT JOIN public.school_memberships sm
    ON sm.school_id = ls.school_id
   AND sm.user_id = p.id
   AND sm.status = 'active'
  LEFT JOIN auth.users u ON u.id = p.id
  WHERE (
    sm.role_key IN ('admin', 'head_teacher', 'teacher')
    OR (
      sm.id IS NULL
      AND p.school_id = ls.school_id
      AND p.role IN ('admin', 'head_teacher', 'teacher')
      AND NOT EXISTS (
        SELECT 1
        FROM public.school_memberships sm_any
        WHERE sm_any.school_id = ls.school_id
          AND sm_any.user_id = p.id
      )
    )
  )
  ORDER BY 2;
END;
$function$;

COMMIT;
