-- Make finance permissions work with school-scoped memberships instead of requiring a legacy profile row.
BEGIN;

ALTER TABLE public.school_finance_permissions
  DROP CONSTRAINT IF EXISTS school_finance_permissions_user_id_fkey,
  DROP CONSTRAINT IF EXISTS school_finance_permissions_user_school_fk,
  DROP CONSTRAINT IF EXISTS school_finance_permissions_granted_by_fkey,
  DROP CONSTRAINT IF EXISTS school_finance_permissions_revoked_by_fkey;

ALTER TABLE public.school_finance_permissions
  ADD CONSTRAINT school_finance_permissions_user_id_fkey
    FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD CONSTRAINT school_finance_permissions_granted_by_fkey
    FOREIGN KEY (granted_by) REFERENCES auth.users(id),
  ADD CONSTRAINT school_finance_permissions_revoked_by_fkey
    FOREIGN KEY (revoked_by) REFERENCES auth.users(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION private.schoolflow_has_finance_permission(
  p_school_id uuid,
  p_permission text
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $function$
  SELECT (SELECT auth.uid()) IS NOT NULL
    AND (
      private.schoolflow_is_finance_owner(p_school_id)
      OR EXISTS (
        SELECT 1
        FROM public.school_finance_permissions fp
        WHERE fp.school_id = p_school_id
          AND fp.user_id = (SELECT auth.uid())
          AND fp.permission_key = p_permission
          AND fp.revoked_at IS NULL
          AND (
            EXISTS (
              SELECT 1
              FROM public.school_memberships sm
              WHERE sm.user_id = (SELECT auth.uid())
                AND sm.school_id = p_school_id
                AND sm.status = 'active'
                AND sm.role_key IN ('admin','head_teacher','teacher','finance','staff')
            )
            OR (
              EXISTS (
                SELECT 1
                FROM public.profiles p
                WHERE p.id = (SELECT auth.uid())
                  AND p.school_id = p_school_id
                  AND p.role IN ('admin','head_teacher','teacher')
              )
              AND NOT EXISTS (
                SELECT 1
                FROM public.school_memberships sm
                WHERE sm.user_id = (SELECT auth.uid())
                  AND sm.school_id = p_school_id
              )
            )
          )
      )
    );
$function$;

DROP POLICY IF EXISTS finance_permissions_owner_insert
  ON public.school_finance_permissions;

CREATE POLICY finance_permissions_owner_insert
ON public.school_finance_permissions
FOR INSERT
TO authenticated
WITH CHECK (
  private.schoolflow_is_finance_owner(school_id)
  AND granted_by = (SELECT auth.uid())
  AND (
    EXISTS (
      SELECT 1
      FROM public.school_memberships sm
      WHERE sm.user_id = school_finance_permissions.user_id
        AND sm.school_id = school_finance_permissions.school_id
        AND sm.status = 'active'
        AND sm.role_key IN ('admin','head_teacher','teacher','finance','staff')
    )
    OR (
      EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = school_finance_permissions.user_id
          AND p.school_id = school_finance_permissions.school_id
          AND p.role IN ('admin','head_teacher','teacher')
      )
      AND NOT EXISTS (
        SELECT 1
        FROM public.school_memberships sm
        WHERE sm.user_id = school_finance_permissions.user_id
          AND sm.school_id = school_finance_permissions.school_id
      )
    )
  )
);

COMMIT;
