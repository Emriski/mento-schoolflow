-- Keep the completeness validator behind the non-exposed private schema.
alter function public.schoolflow_validate_class_result_completeness(uuid, uuid, text, text) set schema private;
grant usage on schema private to authenticated;
grant execute on function private.schoolflow_validate_class_result_completeness(uuid, uuid, text, text) to authenticated;

create or replace function public.schoolflow_validate_class_result_completeness(
  p_school_id uuid, p_class_id uuid, p_academic_year text, p_term text
) returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.schoolflow_validate_class_result_completeness($1, $2, $3, $4);
$$;
revoke all on function public.schoolflow_validate_class_result_completeness(uuid, uuid, text, text) from public, anon;
grant execute on function public.schoolflow_validate_class_result_completeness(uuid, uuid, text, text) to authenticated;

create table if not exists public.class_result_batches (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  academic_year text not null check (length(trim(academic_year)) > 0),
  term text not null check (term in ('First Term', 'Second Term', 'Third Term')),
  status text not null default 'locked' check (status in ('locked', 'reopened')),
  version integer not null default 1 check (version > 0),
  student_count integer not null default 0 check (student_count >= 0),
  subject_count integer not null default 0 check (subject_count >= 0),
  expected_records integer not null default 0 check (expected_records >= 0),
  generated_by uuid references auth.users(id) on delete set null,
  generated_at timestamptz not null default now(),
  reopened_by uuid references auth.users(id) on delete set null,
  reopened_at timestamptz,
  reopen_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint class_result_batches_unique unique (school_id, class_id, academic_year, term)
);

create table if not exists public.class_result_batch_events (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.class_result_batches(id) on delete cascade,
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  academic_year text not null,
  term text not null,
  version integer not null,
  action text not null check (action in ('generated', 'reopened')),
  reason text,
  performed_by uuid references auth.users(id) on delete set null,
  performed_at timestamptz not null default now()
);

create index if not exists idx_class_result_batches_school_class
  on public.class_result_batches (school_id, class_id, academic_year, term);
create index if not exists idx_class_result_batch_events_batch
  on public.class_result_batch_events (batch_id, performed_at desc);

alter table public.class_result_batches enable row level security;
alter table public.class_result_batch_events enable row level security;

drop policy if exists "school staff read class result batches" on public.class_result_batches;
create policy "school staff read class result batches"
  on public.class_result_batches for select to authenticated
  using (
    school_id = public.schoolflow_my_school_id()
    and private.schoolflow_has_school_role(school_id, array['admin','head_teacher','teacher']::text[])
  );

drop policy if exists "school leadership read class result batch events" on public.class_result_batch_events;
create policy "school leadership read class result batch events"
  on public.class_result_batch_events for select to authenticated
  using (
    school_id = public.schoolflow_my_school_id()
    and private.schoolflow_has_school_role(school_id, array['admin','head_teacher']::text[])
  );

revoke all on public.class_result_batches from anon, authenticated;
revoke all on public.class_result_batch_events from anon, authenticated;
grant select on public.class_result_batches, public.class_result_batch_events to authenticated;

create or replace function private.schoolflow_prevent_result_changes_when_batch_locked()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_locked boolean := false;
begin
  if tg_op = 'DELETE' then
    select exists (
      select 1 from public.class_result_batches b
      where b.school_id = old.school_id and b.class_id = old.class_id
        and b.academic_year = old.academic_year and b.term = old.term
        and b.status = 'locked'
    ) into v_locked;
    if v_locked then
      raise exception 'Results for this class, academic year and term are locked. An administrator must formally reopen the result batch before changing marks.'
        using errcode = '55000';
    end if;
    return old;
  elsif tg_op = 'UPDATE' then
    select exists (
      select 1 from public.class_result_batches b
      where b.status = 'locked' and (
        (b.school_id = old.school_id and b.class_id = old.class_id and b.academic_year = old.academic_year and b.term = old.term)
        or
        (b.school_id = new.school_id and b.class_id = new.class_id and b.academic_year = new.academic_year and b.term = new.term)
      )
    ) into v_locked;
    if v_locked then
      raise exception 'Results for this class, academic year and term are locked. An administrator must formally reopen the result batch before changing marks.'
        using errcode = '55000';
    end if;
    return new;
  else
    select exists (
      select 1 from public.class_result_batches b
      where b.school_id = new.school_id and b.class_id = new.class_id
        and b.academic_year = new.academic_year and b.term = new.term
        and b.status = 'locked'
    ) into v_locked;
    if v_locked then
      raise exception 'Results for this class, academic year and term are locked. An administrator must formally reopen the result batch before changing marks.'
        using errcode = '55000';
    end if;
    return new;
  end if;
end;
$$;

revoke all on function private.schoolflow_prevent_result_changes_when_batch_locked() from public, anon, authenticated;

drop trigger if exists trg_schoolflow_prevent_result_changes_when_batch_locked on public.student_results;
create trigger trg_schoolflow_prevent_result_changes_when_batch_locked
before insert or update or delete on public.student_results
for each row execute function private.schoolflow_prevent_result_changes_when_batch_locked();

create or replace function private.schoolflow_lock_class_result_batch_impl(
  p_school_id uuid, p_class_id uuid, p_academic_year text, p_term text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_profile_school_id uuid;
  v_check jsonb;
  v_batch public.class_result_batches%rowtype;
  v_inserted integer := 0;
begin
  select p.school_id, p.role into v_profile_school_id, v_role
  from public.profiles p where p.id = v_uid limit 1;

  if v_uid is null or v_profile_school_id is distinct from p_school_id
     or v_role not in ('admin', 'head_teacher', 'teacher') then
    return jsonb_build_object('ok', false, 'message', 'You are not authorized to generate results for this school.');
  end if;

  v_check := private.schoolflow_validate_class_result_completeness(p_school_id, p_class_id, p_academic_year, p_term);
  if coalesce((v_check->>'ok')::boolean, false) is not true then
    return v_check;
  end if;

  insert into public.class_result_batches (
    school_id, class_id, academic_year, term, status, version,
    student_count, subject_count, expected_records, generated_by, generated_at
  ) values (
    p_school_id, p_class_id, trim(p_academic_year), p_term, 'locked', 1,
    (v_check->>'student_count')::integer,
    (v_check->>'subject_count')::integer,
    (v_check->>'expected_records')::integer,
    v_uid, now()
  )
  on conflict (school_id, class_id, academic_year, term) do nothing;

  get diagnostics v_inserted = row_count;

  select * into v_batch
  from public.class_result_batches b
  where b.school_id = p_school_id and b.class_id = p_class_id
    and b.academic_year = trim(p_academic_year) and b.term = p_term
  for update;

  if v_batch.status = 'locked' and v_inserted = 0 then
    return jsonb_build_object(
      'ok', true, 'already_locked', true, 'batch_id', v_batch.id,
      'version', v_batch.version, 'student_count', v_batch.student_count,
      'subject_count', v_batch.subject_count, 'expected_records', v_batch.expected_records,
      'message', 'This class result batch is already generated and locked. You are reopening the same result version for printing.'
    );
  end if;

  if v_batch.status = 'reopened' then
    update public.class_result_batches
    set status = 'locked', version = version + 1,
        student_count = (v_check->>'student_count')::integer,
        subject_count = (v_check->>'subject_count')::integer,
        expected_records = (v_check->>'expected_records')::integer,
        generated_by = v_uid, generated_at = now(), updated_at = now()
    where id = v_batch.id
    returning * into v_batch;
  end if;

  insert into public.class_result_batch_events (
    batch_id, school_id, class_id, academic_year, term, version, action, performed_by
  ) values (
    v_batch.id, p_school_id, p_class_id, trim(p_academic_year), p_term,
    v_batch.version, 'generated', v_uid
  );

  return jsonb_build_object(
    'ok', true, 'already_locked', false, 'batch_id', v_batch.id,
    'version', v_batch.version, 'student_count', v_batch.student_count,
    'subject_count', v_batch.subject_count, 'expected_records', v_batch.expected_records,
    'message', 'All class marks are complete. This result version is now locked.'
  );
end;
$$;

create or replace function private.schoolflow_reopen_class_result_batch_impl(
  p_school_id uuid, p_class_id uuid, p_academic_year text, p_term text, p_reason text
) returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_role text;
  v_profile_school_id uuid;
  v_batch public.class_result_batches%rowtype;
  v_reason text := left(trim(coalesce(p_reason, '')), 500);
begin
  select p.school_id, p.role into v_profile_school_id, v_role
  from public.profiles p where p.id = v_uid limit 1;

  if v_uid is null or v_profile_school_id is distinct from p_school_id
     or v_role not in ('admin', 'head_teacher') then
    return jsonb_build_object('ok', false, 'message', 'Only school administrators and head teachers can reopen a result batch.');
  end if;
  if length(v_reason) < 10 then
    return jsonb_build_object('ok', false, 'message', 'Enter a reason of at least 10 characters before reopening results.');
  end if;

  select * into v_batch
  from public.class_result_batches b
  where b.school_id = p_school_id and b.class_id = p_class_id
    and b.academic_year = trim(p_academic_year) and b.term = p_term
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'message', 'No generated result batch exists for this class, year and term.');
  end if;
  if v_batch.status = 'reopened' then
    return jsonb_build_object('ok', true, 'message', 'This result batch is already reopened for correction.', 'batch_id', v_batch.id, 'version', v_batch.version);
  end if;

  update public.class_result_batches
  set status = 'reopened', reopened_by = v_uid, reopened_at = now(),
      reopen_reason = v_reason, updated_at = now()
  where id = v_batch.id;

  insert into public.class_result_batch_events (
    batch_id, school_id, class_id, academic_year, term, version, action, reason, performed_by
  ) values (
    v_batch.id, p_school_id, p_class_id, trim(p_academic_year), p_term,
    v_batch.version, 'reopened', v_reason, v_uid
  );

  return jsonb_build_object('ok', true, 'batch_id', v_batch.id, 'version', v_batch.version,
    'message', 'Result batch reopened. Marks may now be corrected; all class marks must pass validation again before a new version can be generated.');
end;
$$;

revoke all on function private.schoolflow_lock_class_result_batch_impl(uuid, uuid, text, text) from public, anon;
revoke all on function private.schoolflow_reopen_class_result_batch_impl(uuid, uuid, text, text, text) from public, anon;
grant execute on function private.schoolflow_lock_class_result_batch_impl(uuid, uuid, text, text) to authenticated;
grant execute on function private.schoolflow_reopen_class_result_batch_impl(uuid, uuid, text, text, text) to authenticated;

create or replace function public.schoolflow_lock_class_result_batch(
  p_school_id uuid, p_class_id uuid, p_academic_year text, p_term text
) returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.schoolflow_lock_class_result_batch_impl($1, $2, $3, $4);
$$;

create or replace function public.schoolflow_reopen_class_result_batch(
  p_school_id uuid, p_class_id uuid, p_academic_year text, p_term text, p_reason text
) returns jsonb
language sql
security invoker
set search_path = ''
as $$
  select private.schoolflow_reopen_class_result_batch_impl($1, $2, $3, $4, $5);
$$;

revoke all on function public.schoolflow_lock_class_result_batch(uuid, uuid, text, text) from public, anon;
revoke all on function public.schoolflow_reopen_class_result_batch(uuid, uuid, text, text, text) from public, anon;
grant execute on function public.schoolflow_lock_class_result_batch(uuid, uuid, text, text) to authenticated;
grant execute on function public.schoolflow_reopen_class_result_batch(uuid, uuid, text, text, text) to authenticated;
