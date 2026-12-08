-- SchoolFlow Zero-Cost Competitive Roadmap Tables
-- Adds:
--   1. student_affective_ratings   (Nigerian report card affective/psychomotor ratings & term comments)
--   2. student_fee_transfer_proofs (Parent bank-transfer proof uploads & admin approval workflow)
--   3. class_timetables            (Weekly Mon-Fri class schedules)
--   4. class_homework              (Class homework board with due dates)

-- 1. Affective & Psychomotor Domain Ratings + Term Comments
create table if not exists public.student_affective_ratings (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  academic_year text not null,
  term text not null,
  punctuality smallint not null default 4 check (punctuality between 1 and 5),
  neatness smallint not null default 4 check (neatness between 1 and 5),
  politeness smallint not null default 4 check (politeness between 1 and 5),
  honesty smallint not null default 4 check (honesty between 1 and 5),
  attentiveness smallint not null default 4 check (attentiveness between 1 and 5),
  handwriting smallint not null default 4 check (handwriting between 1 and 5),
  sports smallint not null default 4 check (sports between 1 and 5),
  teacher_comment text,
  principal_comment text,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  unique (student_id, academic_year, term)
);

create index if not exists idx_student_affective_school_term
  on public.student_affective_ratings (school_id, academic_year, term);

alter table public.student_affective_ratings enable row level security;

drop policy if exists "staff_manage_school_affective_ratings" on public.student_affective_ratings;
drop policy if exists "staff_read_school_affective_ratings" on public.student_affective_ratings;
create policy "staff_read_school_affective_ratings"
  on public.student_affective_ratings
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = student_affective_ratings.school_id
        and p.role in ('admin', 'head_teacher', 'teacher')
    )
  );

drop policy if exists "staff_write_assigned_affective_ratings" on public.student_affective_ratings;
create policy "staff_write_assigned_affective_ratings"
  on public.student_affective_ratings
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = student_affective_ratings.school_id
        and (
          p.role in ('admin', 'head_teacher')
          or (
            p.role = 'teacher'
            and exists (
              select 1 from public.students s
              join public.classes c on c.id = s.class_id
              where s.id = student_affective_ratings.student_id
                and s.school_id = student_affective_ratings.school_id
                and c.teacher_id = auth.uid()
            )
          )
        )
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = student_affective_ratings.school_id
        and (
          p.role in ('admin', 'head_teacher')
          or (
            p.role = 'teacher'
            and exists (
              select 1 from public.students s
              join public.classes c on c.id = s.class_id
              where s.id = student_affective_ratings.student_id
                and s.school_id = student_affective_ratings.school_id
                and c.teacher_id = auth.uid()
            )
          )
        )
    )
  );

drop policy if exists "parents_read_linked_affective_ratings" on public.student_affective_ratings;
create policy "parents_read_linked_affective_ratings"
  on public.student_affective_ratings
  for select
  to authenticated
  using (
    exists (
      select 1 from public.student_guardians g
      where g.student_id = student_affective_ratings.student_id
        and g.guardian_user_id = auth.uid()
    )
  );

-- 2. Parent Bank-Transfer Fee Proof Uploads
create table if not exists public.student_fee_transfer_proofs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  fee_record_id uuid references public.school_fee_records(id) on delete set null,
  academic_year text not null,
  term text not null,
  amount_ngn numeric(12, 2) not null check (amount_ngn > 0),
  sender_name text not null,
  sender_bank text not null,
  transfer_reference text not null,
  transfer_date date not null,
  note text,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  review_note text,
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_by_email text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_fee_transfer_proofs_school_status
  on public.student_fee_transfer_proofs (school_id, status, created_at desc);

alter table public.student_fee_transfer_proofs enable row level security;

drop policy if exists "admins_manage_school_fee_proofs" on public.student_fee_transfer_proofs;
drop policy if exists "leadership_read_school_fee_proofs" on public.student_fee_transfer_proofs;
create policy "leadership_read_school_fee_proofs"
  on public.student_fee_transfer_proofs
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = student_fee_transfer_proofs.school_id
        and p.role in ('admin', 'head_teacher')
    )
  );

drop policy if exists "admins_write_school_fee_proofs" on public.student_fee_transfer_proofs;
create policy "admins_write_school_fee_proofs"
  on public.student_fee_transfer_proofs
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = student_fee_transfer_proofs.school_id
        and p.role = 'admin'
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = student_fee_transfer_proofs.school_id
        and p.role = 'admin'
    )
  );

drop policy if exists "parents_read_own_fee_proofs" on public.student_fee_transfer_proofs;
create policy "parents_read_own_fee_proofs"
  on public.student_fee_transfer_proofs
  for select
  to authenticated
  using (
    exists (
      select 1 from public.student_guardians g
      where g.student_id = student_fee_transfer_proofs.student_id
        and g.guardian_user_id = auth.uid()
    )
  );

drop policy if exists "parents_insert_own_fee_proofs" on public.student_fee_transfer_proofs;
create policy "parents_insert_own_fee_proofs"
  on public.student_fee_transfer_proofs
  for insert
  to authenticated
  with check (
    submitted_by = auth.uid()
    and status = 'pending'
    and exists (
      select 1 from public.student_guardians g
      where g.student_id = student_fee_transfer_proofs.student_id
        and g.school_id = student_fee_transfer_proofs.school_id
        and g.guardian_user_id = auth.uid()
    )
  );

-- 3. Weekly Class Timetables
create table if not exists public.class_timetables (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  day_of_week text not null check (day_of_week in ('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday')),
  start_time text not null,
  end_time text not null,
  subject text not null,
  teacher_name text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists idx_class_timetables_school_class
  on public.class_timetables (school_id, class_id, day_of_week, start_time);

alter table public.class_timetables enable row level security;

drop policy if exists "staff_manage_school_timetables" on public.class_timetables;
drop policy if exists "staff_read_school_timetables" on public.class_timetables;
create policy "staff_read_school_timetables"
  on public.class_timetables
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_timetables.school_id
        and p.role in ('admin', 'head_teacher', 'teacher')
    )
  );

drop policy if exists "staff_write_assigned_timetables" on public.class_timetables;
create policy "staff_write_assigned_timetables"
  on public.class_timetables
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_timetables.school_id
        and (
          p.role in ('admin', 'head_teacher')
          or (
            p.role = 'teacher'
            and exists (
              select 1 from public.classes c
              where c.id = class_timetables.class_id
                and c.school_id = class_timetables.school_id
                and c.teacher_id = auth.uid()
            )
          )
        )
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_timetables.school_id
        and (
          p.role in ('admin', 'head_teacher')
          or (
            p.role = 'teacher'
            and exists (
              select 1 from public.classes c
              where c.id = class_timetables.class_id
                and c.school_id = class_timetables.school_id
                and c.teacher_id = auth.uid()
            )
          )
        )
    )
  );

drop policy if exists "parents_read_child_timetables" on public.class_timetables;
create policy "parents_read_child_timetables"
  on public.class_timetables
  for select
  to authenticated
  using (
    exists (
      select 1 from public.student_guardians g
      join public.students s on s.id = g.student_id
      where g.guardian_user_id = auth.uid()
        and s.class_id = class_timetables.class_id
        and s.active = true
    )
  );

-- 4. Class Homework Board
create table if not exists public.class_homework (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  subject text not null,
  title text not null,
  instructions text,
  due_date date not null,
  posted_by uuid references auth.users(id) on delete set null,
  posted_by_name text,
  created_at timestamptz not null default now()
);

create index if not exists idx_class_homework_school_class_due
  on public.class_homework (school_id, class_id, due_date asc);

alter table public.class_homework enable row level security;

drop policy if exists "staff_manage_school_homework" on public.class_homework;
drop policy if exists "staff_read_school_homework" on public.class_homework;
create policy "staff_read_school_homework"
  on public.class_homework
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_homework.school_id
        and p.role in ('admin', 'head_teacher', 'teacher')
    )
  );

drop policy if exists "staff_write_assigned_homework" on public.class_homework;
create policy "staff_write_assigned_homework"
  on public.class_homework
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_homework.school_id
        and (
          p.role in ('admin', 'head_teacher')
          or (
            p.role = 'teacher'
            and exists (
              select 1 from public.classes c
              where c.id = class_homework.class_id
                and c.school_id = class_homework.school_id
                and c.teacher_id = auth.uid()
            )
          )
        )
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = class_homework.school_id
        and (
          p.role in ('admin', 'head_teacher')
          or (
            p.role = 'teacher'
            and exists (
              select 1 from public.classes c
              where c.id = class_homework.class_id
                and c.school_id = class_homework.school_id
                and c.teacher_id = auth.uid()
            )
          )
        )
    )
  );

drop policy if exists "parents_read_child_homework" on public.class_homework;
create policy "parents_read_child_homework"
  on public.class_homework
  for select
  to authenticated
  using (
    exists (
      select 1 from public.student_guardians g
      join public.students s on s.id = g.student_id
      where g.guardian_user_id = auth.uid()
        and s.class_id = class_homework.class_id
        and s.active = true
    )
  );
