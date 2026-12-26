-- SchoolFlow Learn: Private PDF storage bucket (25 MB ceiling) and hardened upload-intent Storage RLS.
-- Object path format: {school_id}/{collection_slug}/{resource_id}/{sanitized_filename}.pdf
-- Direct Storage uploads for arbitrary paths are DENIED; only active server-issued upload intents are accepted.

begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'schoolflow-learn-files',
  'schoolflow-learn-files',
  false,
  26214400,
  array['application/pdf']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = array['application/pdf'];

create or replace function private.schoolflow_learn_path_school_id(p_object_name text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $function$
declare
  v_first text := pg_catalog.split_part(coalesce(p_object_name, ''), '/', 1);
begin
  if v_first ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return v_first::uuid;
  end if;
  return null;
end;
$function$;

revoke all on function private.schoolflow_learn_path_school_id(text) from public, anon;
grant execute on function private.schoolflow_learn_path_school_id(text) to authenticated, service_role;

-- Read access: only authenticated users who can see the matching learn_resources row under RLS
-- (which already enforces school tenant, active Learn entitlement including starts_at/expires_at,
-- role, approval status, class scope, and parent toggle).
drop policy if exists "schoolflow_learn_storage_select_authorized" on storage.objects;
create policy "schoolflow_learn_storage_select_authorized"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'schoolflow-learn-files'
    and private.schoolflow_learn_path_school_id(name) is not null
    and private.schoolflow_learn_access_allowed(private.schoolflow_learn_path_school_id(name))
    and exists (
      select 1
      from public.learn_resources r
      where r.school_id = private.schoolflow_learn_path_school_id(name)
        and r.storage_bucket = 'schoolflow-learn-files'
        and r.storage_path = storage.objects.name
    )
  );

-- Upload access: strictly requires an active, non-expired server-issued public.learn_upload_intents row
-- matching exact object path, uploader auth.uid(), school prefix, entitlement, role, and teacher class assignments.
-- Arbitrary direct Storage uploads under a school prefix are DENIED.
drop policy if exists "schoolflow_learn_storage_insert_staff" on storage.objects;
drop policy if exists "schoolflow_learn_storage_insert_authorized" on storage.objects;
create policy "schoolflow_learn_storage_insert_authorized"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'schoolflow-learn-files'
    and private.schoolflow_learn_path_school_id(name) is not null
    and private.schoolflow_learn_access_allowed(private.schoolflow_learn_path_school_id(name))
    and pg_catalog.lower(name) like '%.pdf'
    and private.schoolflow_learn_upload_intent_authorized(name)
  );

-- Delete access: only school leadership (admin, head_teacher) within their school prefix
drop policy if exists "schoolflow_learn_storage_delete_leadership" on storage.objects;
create policy "schoolflow_learn_storage_delete_leadership"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'schoolflow-learn-files'
    and private.schoolflow_learn_path_school_id(name) is not null
    and private.schoolflow_learn_access_allowed(private.schoolflow_learn_path_school_id(name))
    and private.schoolflow_has_school_role(
      private.schoolflow_learn_path_school_id(name),
      array['admin', 'head_teacher']
    )
  );

commit;

notify pgrst, 'reload schema';
