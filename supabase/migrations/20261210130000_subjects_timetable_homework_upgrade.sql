-- Additive Migration: Subject Catalogue, Teacher Assignments, Timetable Rooms, Homework Submissions
-- Zero destructive changes. Strict school-scoped RLS enabled on all new tables.

-- 1. Canonical School Subject Catalogue
create table if not exists public.school_subjects (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  name text not null check (length(trim(name)) >= 2 and length(trim(name)) <= 100),
  code text check (code is null or length(trim(code)) <= 20),
  category text not null default 'Core' check (category in ('Core', 'Science', 'Arts', 'Commercial', 'Vocational', 'Languages', 'Other')),
  active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create unique index if not exists idx_school_subjects_unique_name
  on public.school_subjects (school_id, lower(trim(name)));

create index if not exists idx_school_subjects_school
  on public.school_subjects (school_id, active);

alter table public.school_subjects enable row level security;

drop policy if exists "school_members_read_subjects" on public.school_subjects;
create policy "school_members_read_subjects"
  on public.school_subjects
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.school_id = school_subjects.school_id
    )
    or exists (
      select 1 from public.student_guardians sg
      where sg.guardian_user_id = auth.uid() and sg.school_id = school_subjects.school_id
    )
  );

drop policy if exists "school_admins_manage_subjects" on public.school_subjects;
create policy "school_admins_manage_subjects"
  on public.school_subjects
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = school_subjects.school_id
        and p.role in ('admin', 'head_teacher')
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = school_subjects.school_id
        and p.role in ('admin', 'head_teacher')
    )
  );

grant select, insert, update, delete on public.school_subjects to authenticated;

-- 2. Class-to-Subject Teacher Assignments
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

drop policy if exists "school_members_read_subject_assignments" on public.class_subject_assignments;
create policy "school_members_read_subject_assignments"
  on public.class_subject_assignments
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.school_id = class_subject_assignments.school_id
    )
    or exists (
      select 1 from public.student_guardians sg
      join public.students st on st.id = sg.student_id
      where sg.guardian_user_id = auth.uid()
        and sg.school_id = class_subject_assignments.school_id
        and st.class_id = class_subject_assignments.class_id
    )
  );

drop policy if exists "school_admins_manage_subject_assignments" on public.class_subject_assignments;
create policy "school_admins_manage_subject_assignments"
  on public.class_subject_assignments
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_subject_assignments.school_id
        and p.role in ('admin', 'head_teacher')
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_subject_assignments.school_id
        and p.role in ('admin', 'head_teacher')
    )
  );

grant select, insert, update, delete on public.class_subject_assignments to authenticated;

-- 3. Additive Timetable Room & Teacher ID columns
alter table if exists public.class_timetables
  add column if not exists room text,
  add column if not exists teacher_id uuid references auth.users(id) on delete set null;

-- 4. Homework Student Submission Tracking
create table if not exists public.homework_submissions (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  homework_id uuid not null references public.class_homework(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'submitted', 'missing', 'excused')),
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

drop policy if exists "school_members_read_homework_submissions" on public.homework_submissions;
create policy "school_members_read_homework_submissions"
  on public.homework_submissions
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.school_id = homework_submissions.school_id
    )
    or exists (
      select 1 from public.student_guardians sg
      where sg.guardian_user_id = auth.uid()
        and sg.school_id = homework_submissions.school_id
        and sg.student_id = homework_submissions.student_id
    )
  );

drop policy if exists "school_staff_manage_homework_submissions" on public.homework_submissions;
create policy "school_staff_manage_homework_submissions"
  on public.homework_submissions
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = homework_submissions.school_id
        and p.role in ('admin', 'head_teacher', 'teacher')
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = homework_submissions.school_id
        and p.role in ('admin', 'head_teacher', 'teacher')
    )
  );

grant select, insert, update, delete on public.homework_submissions to authenticated;
