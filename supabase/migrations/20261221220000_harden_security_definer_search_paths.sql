-- Remove mutable schemas from SECURITY DEFINER function search paths.
-- All referenced objects in these functions are already schema-qualified.
BEGIN;

ALTER FUNCTION public.schoolflow_create_invite(text, text)
  SET search_path = '';

ALTER FUNCTION public.schoolflow_staff_can_access_attendance(uuid, uuid)
  SET search_path = '';

ALTER FUNCTION public.schoolflow_staff_can_access_session(uuid, uuid)
  SET search_path = '';

COMMIT;
