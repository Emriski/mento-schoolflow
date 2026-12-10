-- Additive Migration: Per-Class Grade Weightings Configuration
-- Allows teachers (for their assigned class) and admins / head teachers (for any class)
-- to configure percentage weights for Tests, Homework, and Exams (summing strictly to 100%).
-- Parents can read weightings for their linked children's classes.

create table if not exists public.class_grade_weightings (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  tests_pct integer not null default 20 check (tests_pct >= 0 and tests_pct <= 100),
  homework_pct integer not null default 20 check (homework_pct >= 0 and homework_pct <= 100),
  exams_pct integer not null default 60 check (exams_pct >= 0 and exams_pct <= 100),
  updated_by uuid references auth.users(id) on delete set null,
  updated_by_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint class_grade_weightings_total_100 check (tests_pct + homework_pct + exams_pct = 100),
  constraint class_grade_weightings_school_class_unique unique (school_id, class_id)
);

create index if not exists idx_class_grade_weightings_school_class
  on public.class_grade_weightings (school_id, class_id);

alter table public.class_grade_weightings enable row level security;

drop policy if exists "school_staff_select_grade_weightings" on public.class_grade_weightings;
create policy "school_staff_select_grade_weightings"
  on public.class_grade_weightings
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_grade_weightings.school_id
    )
    or exists (
      select 1
      from public.student_guardians sg
      join public.students st on st.id = sg.student_id
      where sg.guardian_user_id = auth.uid()
        and sg.school_id = class_grade_weightings.school_id
        and st.class_id = class_grade_weightings.class_id
    )
  );

drop policy if exists "school_staff_manage_grade_weightings" on public.class_grade_weightings;
create policy "school_staff_manage_grade_weightings"
  on public.class_grade_weightings
  for all
  to authenticated
  using (
    exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_grade_weightings.school_id
        and (
          p.role in ('admin', 'head_teacher')
          or (
            p.role = 'teacher'
            and exists (
              select 1
              from public.classes c
              where c.id = class_grade_weightings.class_id
                and c.school_id = class_grade_weightings.school_id
                and c.teacher_id = auth.uid()
            )
          )
        )
    )
  )
  with check (
    exists (
      select 1
      from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_grade_weightings.school_id
        and (
          p.role in ('admin', 'head_teacher')
          or (
            p.role = 'teacher'
            and exists (
              select 1
              from public.classes c
              where c.id = class_grade_weightings.class_id
                and c.school_id = class_grade_weightings.school_id
                and c.teacher_id = auth.uid()
            )
          )
        )
    )
  );

grant select, insert, update, delete on public.class_grade_weightings to authenticated;
