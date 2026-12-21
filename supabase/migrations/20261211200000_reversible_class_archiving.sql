-- Reversible class archive workflow. No class or student rows are deleted or reassigned.
alter table public.classes
  add column if not exists archived_at timestamptz,
  add column if not exists archived_by uuid references auth.users(id) on delete set null;

create index if not exists idx_classes_school_active_name
  on public.classes (school_id, name)
  where archived_at is null;

create or replace function public.schoolflow_set_class_archived(
  p_class_id uuid,
  p_archived boolean
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_school_id uuid;
  v_archived_at timestamptz;
begin
  if (select auth.uid()) is null then
    raise exception 'Authentication required';
  end if;

  select c.school_id
    into v_school_id
  from public.classes c
  where c.id = p_class_id
  for update;

  if v_school_id is null then
    raise exception 'Class not found';
  end if;

  if not private.schoolflow_has_school_role(v_school_id, array['admin','head_teacher']::text[]) then
    raise exception 'Only school leadership can archive or restore classes';
  end if;

  if not private.schoolflow_subscription_access_allowed(v_school_id) then
    raise exception 'School subscription access is required to manage classes';
  end if;

  if p_archived then
    update public.classes
       set archived_at = coalesce(archived_at, now()),
           archived_by = (select auth.uid())
     where id = p_class_id and school_id = v_school_id
     returning archived_at into v_archived_at;
  else
    update public.classes
       set archived_at = null,
           archived_by = null
     where id = p_class_id and school_id = v_school_id
     returning archived_at into v_archived_at;
  end if;

  return jsonb_build_object(
    'class_id', p_class_id,
    'school_id', v_school_id,
    'archived', p_archived,
    'archived_at', v_archived_at
  );
end;
$function$;

revoke all on function public.schoolflow_set_class_archived(uuid, boolean) from public, anon;
grant execute on function public.schoolflow_set_class_archived(uuid, boolean) to authenticated;

-- Remove direct hard-delete access from authenticated clients.
drop policy if exists "Leadership deletes classes" on public.classes;
revoke delete on table public.classes from anon, authenticated;

-- Disable the historical hard-delete and dedupe RPCs for authenticated clients.
do $block$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('schoolflow_delete_class','schoolflow_dedupe_school_classes')
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.signature);
  end loop;
end;
$block$;
