-- SchoolFlow roadmap tables, multi-tenant RLS, and atomic fee-proof review.
-- Applied after the existing multi-tenant foundation; never relies on profiles.school_id
-- as the sole tenant membership source.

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

create table if not exists public.student_fee_transfer_proofs (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  fee_record_id uuid references public.school_fee_records(id) on delete set null,
  academic_year text not null,
  term text not null,
  amount_ngn numeric(12,2) not null check (amount_ngn > 0),
  sender_name text not null,
  sender_bank text not null,
  transfer_reference text not null,
  transfer_date date not null,
  note text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  review_note text,
  submitted_by uuid references auth.users(id) on delete set null,
  submitted_by_email text,
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists idx_fee_transfer_proofs_school_status
  on public.student_fee_transfer_proofs (school_id, status, created_at desc);
create unique index if not exists idx_fee_transfer_proofs_unique_bank_reference
  on public.student_fee_transfer_proofs (school_id, lower(sender_bank), lower(transfer_reference));

create table if not exists public.class_timetables (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  day_of_week text not null check (day_of_week in ('Monday','Tuesday','Wednesday','Thursday','Friday')),
  start_time text not null,
  end_time text not null,
  subject text not null,
  teacher_name text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists idx_class_timetables_school_class
  on public.class_timetables (school_id, class_id, day_of_week, start_time);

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
  on public.class_homework (school_id, class_id, due_date);

-- Central role predicate for RLS policies on multi-school memberships.
create or replace function private.schoolflow_has_school_role(p_school_id uuid, p_roles text[])
returns boolean
language sql stable security definer
set search_path = ''
as $function$
  select (select auth.uid()) is not null
    and (
      exists (
        select 1 from public.school_memberships sm
        where sm.school_id = p_school_id
          and sm.user_id = (select auth.uid())
          and sm.status = 'active'
          and sm.role_key = any(p_roles)
      )
      or (
        'admin' = any(p_roles)
        and exists (
          select 1 from public.schools s
          where s.id = p_school_id
            and private.schoolflow_is_organization_admin(s.organization_id)
        )
      )
    );
$function$;
revoke all on function private.schoolflow_has_school_role(uuid,text[]) from public;
grant execute on function private.schoolflow_has_school_role(uuid,text[]) to authenticated;

alter table public.student_affective_ratings enable row level security;
alter table public.student_fee_transfer_proofs enable row level security;
alter table public.class_timetables enable row level security;
alter table public.class_homework enable row level security;

drop policy if exists affective_staff_read on public.student_affective_ratings;
create policy affective_staff_read on public.student_affective_ratings
for select to authenticated
using (private.schoolflow_has_school_role(school_id,array['admin','head_teacher','teacher']));

drop policy if exists affective_staff_write on public.student_affective_ratings;
create policy affective_staff_write on public.student_affective_ratings
for all to authenticated
using (
  private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
  or (
    private.schoolflow_has_school_role(school_id,array['teacher'])
    and exists (
      select 1 from public.students st
      join public.classes c on c.id=st.class_id and c.school_id=st.school_id
      where st.id=student_affective_ratings.student_id
        and st.school_id=student_affective_ratings.school_id
        and c.teacher_id=(select auth.uid())
    )
  )
)
with check (
  private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
  or (
    private.schoolflow_has_school_role(school_id,array['teacher'])
    and exists (
      select 1 from public.students st
      join public.classes c on c.id=st.class_id and c.school_id=st.school_id
      where st.id=student_affective_ratings.student_id
        and st.school_id=student_affective_ratings.school_id
        and c.teacher_id=(select auth.uid())
    )
  )
);

drop policy if exists affective_parent_read on public.student_affective_ratings;
create policy affective_parent_read on public.student_affective_ratings
for select to authenticated
using (exists (
  select 1 from public.student_guardians g
  where g.student_id=student_affective_ratings.student_id
    and g.school_id=student_affective_ratings.school_id
    and g.guardian_user_id=(select auth.uid())
));

drop policy if exists fee_proofs_staff_read on public.student_fee_transfer_proofs;
create policy fee_proofs_staff_read on public.student_fee_transfer_proofs
for select to authenticated
using (private.schoolflow_has_school_role(school_id,array['admin','head_teacher']));

drop policy if exists fee_proofs_staff_write on public.student_fee_transfer_proofs;
create policy fee_proofs_staff_write on public.student_fee_transfer_proofs
for all to authenticated
using (private.schoolflow_has_school_role(school_id,array['admin']))
with check (private.schoolflow_has_school_role(school_id,array['admin']));

drop policy if exists fee_proofs_parent_read on public.student_fee_transfer_proofs;
create policy fee_proofs_parent_read on public.student_fee_transfer_proofs
for select to authenticated
using (exists (
  select 1 from public.student_guardians g
  where g.student_id=student_fee_transfer_proofs.student_id
    and g.school_id=student_fee_transfer_proofs.school_id
    and g.guardian_user_id=(select auth.uid())
));

drop policy if exists fee_proofs_parent_insert on public.student_fee_transfer_proofs;
create policy fee_proofs_parent_insert on public.student_fee_transfer_proofs
for insert to authenticated
with check (
  submitted_by=(select auth.uid())
  and status='pending'
  and exists (
    select 1 from public.student_guardians g
    where g.student_id=student_fee_transfer_proofs.student_id
      and g.school_id=student_fee_transfer_proofs.school_id
      and g.guardian_user_id=(select auth.uid())
  )
);

drop policy if exists timetable_staff_read on public.class_timetables;
create policy timetable_staff_read on public.class_timetables
for select to authenticated
using (private.schoolflow_has_school_role(school_id,array['admin','head_teacher','teacher']));

drop policy if exists timetable_staff_write on public.class_timetables;
create policy timetable_staff_write on public.class_timetables
for all to authenticated
using (
  private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
  or (
    private.schoolflow_has_school_role(school_id,array['teacher'])
    and exists (select 1 from public.classes c
      where c.id=class_timetables.class_id and c.school_id=class_timetables.school_id
        and c.teacher_id=(select auth.uid()))
  )
)
with check (
  private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
  or (
    private.schoolflow_has_school_role(school_id,array['teacher'])
    and exists (select 1 from public.classes c
      where c.id=class_timetables.class_id and c.school_id=class_timetables.school_id
        and c.teacher_id=(select auth.uid()))
  )
);

drop policy if exists timetable_parent_read on public.class_timetables;
create policy timetable_parent_read on public.class_timetables
for select to authenticated
using (exists (
  select 1 from public.student_guardians g
  join public.students st on st.id=g.student_id and st.school_id=g.school_id
  where g.guardian_user_id=(select auth.uid())
    and g.school_id=class_timetables.school_id
    and st.class_id=class_timetables.class_id
    and st.active=true
));

drop policy if exists homework_staff_read on public.class_homework;
create policy homework_staff_read on public.class_homework
for select to authenticated
using (private.schoolflow_has_school_role(school_id,array['admin','head_teacher','teacher']));

drop policy if exists homework_staff_write on public.class_homework;
create policy homework_staff_write on public.class_homework
for all to authenticated
using (
  private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
  or (
    private.schoolflow_has_school_role(school_id,array['teacher'])
    and exists (select 1 from public.classes c
      where c.id=class_homework.class_id and c.school_id=class_homework.school_id
        and c.teacher_id=(select auth.uid()))
  )
)
with check (
  private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
  or (
    private.schoolflow_has_school_role(school_id,array['teacher'])
    and exists (select 1 from public.classes c
      where c.id=class_homework.class_id and c.school_id=class_homework.school_id
        and c.teacher_id=(select auth.uid()))
  )
);

drop policy if exists homework_parent_read on public.class_homework;
create policy homework_parent_read on public.class_homework
for select to authenticated
using (exists (
  select 1 from public.student_guardians g
  join public.students st on st.id=g.student_id and st.school_id=g.school_id
  where g.guardian_user_id=(select auth.uid())
    and g.school_id=class_homework.school_id
    and st.class_id=class_homework.class_id
    and st.active=true
));

grant select,insert,update,delete on public.student_affective_ratings to authenticated;
grant select,insert,update,delete on public.student_fee_transfer_proofs to authenticated;
grant select,insert,update,delete on public.class_timetables to authenticated;
grant select,insert,update,delete on public.class_homework to authenticated;

-- Atomic review: status change, ledger posting, balance update, and audit are one transaction.
create or replace function public.schoolflow_review_fee_transfer_proof(
  p_proof_id uuid,
  p_decision text,
  p_review_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = 'public','private','pg_temp'
as $function$
declare
  v_proof public.student_fee_transfer_proofs%rowtype;
  v_fee public.school_fee_records%rowtype;
  v_payment_id uuid;
  v_actor_profile uuid;
  v_note text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_decision is null or p_decision not in ('approved','rejected') then raise exception 'Decision must be approved or rejected'; end if;

  select * into v_proof
  from public.student_fee_transfer_proofs
  where id=p_proof_id
  for update;
  if not found then raise exception 'Transfer proof not found'; end if;

  if not (
    private.schoolflow_has_school_role(v_proof.school_id,array['admin'])
  ) then
    raise exception 'Only an administrator of this school can review transfer proofs';
  end if;
  if v_proof.status <> 'pending' then
    raise exception 'This transfer proof has already been reviewed';
  end if;

  v_note := nullif(left(trim(coalesce(p_review_note,'')),240),'');
  if p_decision='approved' then
    if v_proof.fee_record_id is null then
      raise exception 'This proof is not linked to a fee record. Link it to an outstanding fee before approval';
    end if;

    select * into v_fee
    from public.school_fee_records
    where id=v_proof.fee_record_id
      and school_id=v_proof.school_id
      and student_id=v_proof.student_id
    for update;
    if not found then raise exception 'The linked fee record does not match this student and school'; end if;
    if v_proof.amount_ngn <= 0 or coalesce(v_fee.amount_paid,0)+v_proof.amount_ngn > v_fee.amount_due then
      raise exception 'Transfer amount exceeds the outstanding fee balance';
    end if;

    select id into v_actor_profile from public.profiles where id=auth.uid();
    if v_actor_profile is null then
      raise exception 'Your staff profile is incomplete. Ask the school owner to finish your account setup';
    end if;

    insert into public.school_fee_payments
      (school_id,fee_record_id,amount,paid_at,payment_method,reference,note,received_by)
    values
      (v_proof.school_id,v_proof.fee_record_id,v_proof.amount_ngn,
       (v_proof.transfer_date::timestamp at time zone 'UTC'),
       'bank_transfer',v_proof.transfer_reference,
       concat('Parent transfer proof ',v_proof.id,case when v_note is null then '' else ': '||v_note end),
       v_actor_profile)
    returning id into v_payment_id;

    update public.school_fee_records
      set amount_paid=coalesce(amount_paid,0)+v_proof.amount_ngn,
          updated_at=now()
      where id=v_proof.fee_record_id and school_id=v_proof.school_id;

    update public.student_fee_transfer_proofs
      set status='approved',review_note=v_note,reviewed_by=auth.uid(),reviewed_at=now()
      where id=p_proof_id;

    insert into public.school_finance_audit_log
      (school_id,actor_user_id,action,entity_type,entity_id,details,reason)
    values
      (v_proof.school_id,v_actor_profile,'fee_payment.recorded_from_parent_proof',
       'fee_payment',v_payment_id,
       jsonb_build_object('proof_id',p_proof_id,'fee_record_id',v_proof.fee_record_id,
         'amount',v_proof.amount_ngn,'reference',v_proof.transfer_reference),
       v_note);
  else
    update public.student_fee_transfer_proofs
      set status='rejected',review_note=v_note,reviewed_by=auth.uid(),reviewed_at=now()
      where id=p_proof_id;
  end if;

  return jsonb_build_object('proof_id',p_proof_id,'status',p_decision,'payment_id',v_payment_id);
end;
$function$;

revoke all on function public.schoolflow_review_fee_transfer_proof(uuid,text,text) from public;
revoke execute on function public.schoolflow_review_fee_transfer_proof(uuid,text,text) from anon;
grant execute on function public.schoolflow_review_fee_transfer_proof(uuid,text,text) to authenticated;
