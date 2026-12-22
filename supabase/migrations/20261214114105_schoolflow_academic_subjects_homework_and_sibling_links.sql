-- SchoolFlow third-code: safe Staging-compatible implementation.
-- Deliberately excludes announcement_reads until school_announcements is installed,
-- and excludes the replacement fee-reversal function because Staging already has
-- a permission-aware reversal workflow.

begin;

-- 1. Per-class grade weightings
create table if not exists public.class_grade_weightings (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  tests_pct integer not null default 20 check (tests_pct between 0 and 100),
  homework_pct integer not null default 20 check (homework_pct between 0 and 100),
  exams_pct integer not null default 60 check (exams_pct between 0 and 100),
  updated_by uuid references auth.users(id) on delete set null,
  updated_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint class_grade_weightings_total_100
    check (tests_pct + homework_pct + exams_pct = 100),
  constraint class_grade_weightings_school_class_unique unique (school_id, class_id)
);
create index if not exists idx_class_grade_weightings_school_class
  on public.class_grade_weightings (school_id, class_id);
alter table public.class_grade_weightings enable row level security;

drop policy if exists school_staff_select_grade_weightings on public.class_grade_weightings;
create policy school_staff_select_grade_weightings
on public.class_grade_weightings for select to authenticated
using (
  private.schoolflow_is_school_member(school_id)
  or exists (
    select 1 from public.student_guardians sg
    join public.students st on st.id = sg.student_id
    where sg.guardian_user_id = (select auth.uid())
      and sg.school_id = class_grade_weightings.school_id
      and st.class_id = class_grade_weightings.class_id
  )
);

drop policy if exists school_staff_manage_grade_weightings on public.class_grade_weightings;
create policy school_staff_manage_grade_weightings
on public.class_grade_weightings for all to authenticated
using (
  private.schoolflow_has_school_role(school_id, array['admin','head_teacher']::text[])
  or (
    private.schoolflow_has_school_role(school_id, array['teacher']::text[])
    and exists (
      select 1 from public.classes c
      where c.id = class_grade_weightings.class_id
        and c.school_id = class_grade_weightings.school_id
        and c.teacher_id = (select auth.uid())
    )
  )
)
with check (
  private.schoolflow_has_school_role(school_id, array['admin','head_teacher']::text[])
  or (
    private.schoolflow_has_school_role(school_id, array['teacher']::text[])
    and exists (
      select 1 from public.classes c
      where c.id = class_grade_weightings.class_id
        and c.school_id = class_grade_weightings.school_id
        and c.teacher_id = (select auth.uid())
    )
  )
);
grant select, insert, update, delete on public.class_grade_weightings to authenticated;

-- 2. Canonical school subject catalogue
create table if not exists public.school_subjects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name text not null check (length(trim(name)) between 2 and 100),
  code text check (code is null or length(trim(code)) <= 20),
  category text not null default 'Core'
    check (category in ('Core','Science','Arts','Commercial','Vocational','Languages','Other')),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create unique index if not exists idx_school_subjects_unique_name
  on public.school_subjects (school_id, lower(trim(name)));
create index if not exists idx_school_subjects_school
  on public.school_subjects (school_id, active);
alter table public.school_subjects enable row level security;

drop policy if exists school_members_read_subjects on public.school_subjects;
create policy school_members_read_subjects
on public.school_subjects for select to authenticated
using (
  private.schoolflow_is_school_member(school_id)
  or exists (
    select 1 from public.student_guardians sg
    where sg.guardian_user_id = (select auth.uid())
      and sg.school_id = school_subjects.school_id
  )
);

drop policy if exists school_admins_manage_subjects on public.school_subjects;
create policy school_admins_manage_subjects
on public.school_subjects for all to authenticated
using (private.schoolflow_has_school_role(school_id, array['admin','head_teacher']::text[]))
with check (private.schoolflow_has_school_role(school_id, array['admin','head_teacher']::text[]));
grant select, insert, update, delete on public.school_subjects to authenticated;

-- 3. Class-to-subject teacher assignments
create table if not exists public.class_subject_assignments (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  subject_id uuid not null references public.school_subjects(id) on delete cascade,
  teacher_id uuid references auth.users(id) on delete set null,
  teacher_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint class_subject_assignments_unique unique (school_id, class_id, subject_id)
);
create index if not exists idx_class_subject_assignments_school_class
  on public.class_subject_assignments (school_id, class_id);
create index if not exists idx_class_subject_assignments_teacher
  on public.class_subject_assignments (school_id, teacher_id);
alter table public.class_subject_assignments enable row level security;

drop policy if exists school_members_read_subject_assignments on public.class_subject_assignments;
create policy school_members_read_subject_assignments
on public.class_subject_assignments for select to authenticated
using (
  private.schoolflow_is_school_member(school_id)
  or exists (
    select 1 from public.student_guardians sg
    join public.students st on st.id = sg.student_id
    where sg.guardian_user_id = (select auth.uid())
      and sg.school_id = class_subject_assignments.school_id
      and st.class_id = class_subject_assignments.class_id
  )
);

drop policy if exists school_admins_manage_subject_assignments on public.class_subject_assignments;
create policy school_admins_manage_subject_assignments
on public.class_subject_assignments for all to authenticated
using (private.schoolflow_has_school_role(school_id, array['admin','head_teacher']::text[]))
with check (private.schoolflow_has_school_role(school_id, array['admin','head_teacher']::text[]));
grant select, insert, update, delete on public.class_subject_assignments to authenticated;

-- 4. Timetable room and teacher assignment fields
alter table public.class_timetables
  add column if not exists room text,
  add column if not exists teacher_id uuid references auth.users(id) on delete set null;

-- 5. Homework student submission tracking
create table if not exists public.homework_submissions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  homework_id uuid not null references public.class_homework(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending','submitted','missing','excused')),
  score numeric(6,2) check (score is null or score >= 0),
  teacher_note text check (teacher_note is null or length(teacher_note) <= 300),
  marked_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint homework_submissions_unique unique (homework_id, student_id)
);
create index if not exists idx_homework_submissions_school_hw
  on public.homework_submissions (school_id, homework_id);
create index if not exists idx_homework_submissions_student
  on public.homework_submissions (school_id, student_id);
alter table public.homework_submissions enable row level security;

drop policy if exists school_members_read_homework_submissions on public.homework_submissions;
create policy school_members_read_homework_submissions
on public.homework_submissions for select to authenticated
using (
  private.schoolflow_is_school_member(school_id)
  or exists (
    select 1 from public.student_guardians sg
    where sg.guardian_user_id = (select auth.uid())
      and sg.school_id = homework_submissions.school_id
      and sg.student_id = homework_submissions.student_id
  )
);

drop policy if exists school_staff_manage_homework_submissions on public.homework_submissions;
create policy school_staff_manage_homework_submissions
on public.homework_submissions for all to authenticated
using (
  private.schoolflow_has_school_role(school_id, array['admin','head_teacher']::text[])
  or (
    private.schoolflow_has_school_role(school_id, array['teacher']::text[])
    and exists (
      select 1
      from public.class_homework h
      join public.classes c on c.id = h.class_id and c.school_id = h.school_id
      where h.id = homework_submissions.homework_id
        and h.school_id = homework_submissions.school_id
        and c.teacher_id = (select auth.uid())
    )
  )
)
with check (
  private.schoolflow_has_school_role(school_id, array['admin','head_teacher']::text[])
  or (
    private.schoolflow_has_school_role(school_id, array['teacher']::text[])
    and exists (
      select 1
      from public.class_homework h
      join public.classes c on c.id = h.class_id and c.school_id = h.school_id
      where h.id = homework_submissions.homework_id
        and h.school_id = homework_submissions.school_id
        and c.teacher_id = (select auth.uid())
    )
  )
);
grant select, insert, update, delete on public.homework_submissions to authenticated;

-- 7. School-configurable grading scales
create table if not exists public.school_grading_scales (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  scale_name text not null default 'Nigerian Standard (A-F)',
  bands_json jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  constraint school_grading_scales_school_unique unique (school_id)
);
alter table public.school_grading_scales enable row level security;

drop policy if exists school_members_read_grading_scales on public.school_grading_scales;
create policy school_members_read_grading_scales
on public.school_grading_scales for select to authenticated
using (
  private.schoolflow_is_school_member(school_id)
  or exists (
    select 1 from public.student_guardians sg
    where sg.guardian_user_id = (select auth.uid())
      and sg.school_id = school_grading_scales.school_id
  )
);

drop policy if exists school_admins_manage_grading_scales on public.school_grading_scales;
create policy school_admins_manage_grading_scales
on public.school_grading_scales for all to authenticated
using (private.schoolflow_has_school_role(school_id, array['admin','head_teacher']::text[]))
with check (private.schoolflow_has_school_role(school_id, array['admin','head_teacher']::text[]));
grant select, insert, update, delete on public.school_grading_scales to authenticated;

-- 9. Student photo and guardian sibling-link helper
alter table public.students add column if not exists photo_url text;

create index if not exists idx_student_guardians_user_school_student
  on public.student_guardians (guardian_user_id, school_id, student_id)
  where guardian_user_id is not null;
create index if not exists idx_student_guardians_school_email
  on public.student_guardians (school_id, lower(guardian_email))
  where guardian_email is not null;

create or replace function public.schoolflow_link_sibling_guardian(
  p_student_id uuid,
  p_guardian_email text,
  p_guardian_name text default null,
  p_guardian_phone text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_actor_school uuid;
  v_actor_role text;
  v_student_school uuid;
  v_clean_email text;
  v_existing_user_id uuid;
  v_existing_row record;
  v_linked boolean := false;
begin
  v_actor_school := public.schoolflow_my_school_id();
  v_actor_role := public.schoolflow_my_role();

  if v_actor_school is null or v_actor_role not in ('admin','head_teacher') then
    raise exception 'Only school administrators or head teachers can manage guardian links.';
  end if;

  select s.school_id into v_student_school
  from public.students s
  where s.id = p_student_id;

  if v_student_school is null or v_student_school <> v_actor_school then
    raise exception 'Student not found in your active school workspace.';
  end if;

  v_clean_email := lower(btrim(coalesce(p_guardian_email, '')));
  if v_clean_email = '' or v_clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Enter a valid guardian email address.';
  end if;

  select u.id into v_existing_user_id
  from auth.users u
  where lower(u.email) = v_clean_email
    and u.email_confirmed_at is not null
    and not exists (select 1 from public.profiles p where p.id = u.id)
  order by u.created_at asc
  limit 1;

  select * into v_existing_row
  from public.student_guardians g
  where g.school_id = v_actor_school
    and g.student_id = p_student_id
    and (
      lower(coalesce(g.guardian_email, '')) = v_clean_email
      or (v_existing_user_id is not null and g.guardian_user_id = v_existing_user_id)
    )
  limit 1;

  if found then
    v_existing_user_id := coalesce(v_existing_user_id, v_existing_row.guardian_user_id);
    update public.student_guardians
    set guardian_email = v_clean_email,
        guardian_name = coalesce(nullif(btrim(p_guardian_name), ''), guardian_name),
        guardian_phone = coalesce(nullif(btrim(p_guardian_phone), ''), guardian_phone),
        guardian_user_id = coalesce(guardian_user_id, v_existing_user_id)
    where student_id = p_student_id
      and school_id = v_actor_school
      and (
        lower(coalesce(guardian_email, '')) = v_clean_email
        or (v_existing_user_id is not null and guardian_user_id = v_existing_user_id)
      );
    v_linked := (v_existing_user_id is not null);
  else
    update public.student_guardians
    set guardian_email = v_clean_email,
        guardian_name = coalesce(nullif(btrim(p_guardian_name), ''), guardian_name),
        guardian_phone = coalesce(nullif(btrim(p_guardian_phone), ''), guardian_phone),
        guardian_user_id = coalesce(guardian_user_id, v_existing_user_id)
    where student_id = p_student_id
      and school_id = v_actor_school
      and guardian_user_id is null
      and nullif(btrim(coalesce(guardian_email, '')), '') is null;

    if not found then
      if nullif(btrim(coalesce(p_guardian_phone, '')), '') is null then
        raise exception 'A guardian phone number is required when creating a new guardian record.';
      end if;

      insert into public.student_guardians (
        school_id, student_id, guardian_name, guardian_phone,
        guardian_email, guardian_user_id
      )
      values (
        v_actor_school, p_student_id,
        coalesce(nullif(btrim(p_guardian_name), ''), 'Parent / Guardian'),
        nullif(btrim(coalesce(p_guardian_phone, '')), ''),
        v_clean_email, v_existing_user_id
      );
    end if;
    v_linked := (v_existing_user_id is not null);
  end if;

  return jsonb_build_object(
    'student_id', p_student_id,
    'school_id', v_actor_school,
    'guardian_email', v_clean_email,
    'linked_existing_account', v_linked,
    'guardian_user_id', v_existing_user_id
  );
end;
$function$;

revoke all on function public.schoolflow_link_sibling_guardian(uuid,text,text,text) from public, anon;
grant execute on function public.schoolflow_link_sibling_guardian(uuid,text,text,text) to authenticated;

commit;
notify pgrst, 'reload schema';
