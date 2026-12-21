BEGIN;

CREATE OR REPLACE FUNCTION public.schoolflow_can_manage_student_activation(p_school_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND private.schoolflow_current_user_subscription_access_allowed(p_school_id)
    AND (
      private.schoolflow_has_school_role(
        p_school_id, ARRAY['admin','head_teacher']::text[]
      )
      OR EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND p.school_id = p_school_id
          AND p.role IN ('admin','head_teacher')
      )
    );
$function$;

DROP POLICY IF EXISTS "School leadership read student account links" ON public.student_user_links;
CREATE POLICY "School leadership read student account links"
  ON public.student_user_links
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND (
      private.schoolflow_has_school_role(school_id, ARRAY['admin','head_teacher']::text[])
      OR EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = (SELECT auth.uid())
          AND p.school_id = student_user_links.school_id
          AND p.role IN ('admin','head_teacher')
      )
    )
  );

COMMIT;
