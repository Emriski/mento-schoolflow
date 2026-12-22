create table if not exists public.class_result_completion_alerts (
 id uuid primary key default gen_random_uuid(),
 school_id uuid not null references public.schools(id) on delete cascade,
 class_id uuid not null references public.classes(id) on delete cascade,
 subject_id uuid not null references public.school_subjects(id) on delete cascade,
 academic_year text not null,
 term text not null check(term in ('First Term','Second Term','Third Term')),
 teacher_id uuid references auth.users(id) on delete set null,
 teacher_name text,
 subject_name text not null,
 missing_count integer not null default 0 check(missing_count>=0),
 missing_students jsonb not null default '[]'::jsonb,
 status text not null default 'open' check(status in ('open','resolved')),
 updated_at timestamptz not null default now(),
 constraint class_result_completion_alerts_unique unique(school_id,class_id,academic_year,term,subject_id)
);
create index if not exists idx_class_result_completion_alerts_teacher
 on public.class_result_completion_alerts(school_id,teacher_id,status,updated_at desc);
alter table public.class_result_completion_alerts enable row level security;
drop policy if exists "staff read their class result completion alerts" on public.class_result_completion_alerts;
create policy "staff read their class result completion alerts"
 on public.class_result_completion_alerts for select to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and (
   private.schoolflow_has_school_role(school_id,array['admin','head_teacher']::text[])
   or (
    private.schoolflow_has_school_role(school_id,array['teacher']::text[])
    and teacher_id=(select auth.uid())
   )
  )
 );
revoke all on public.class_result_completion_alerts from anon,authenticated;
grant select on public.class_result_completion_alerts to authenticated;

create or replace function private.schoolflow_sync_result_completion_alerts(
 p_school_id uuid,p_class_id uuid,p_academic_year text,p_term text,p_missing jsonb
) returns void
language plpgsql security definer set search_path='' as $$
begin
 update public.class_result_completion_alerts
 set status='resolved',missing_count=0,missing_students='[]'::jsonb,updated_at=now()
 where school_id=p_school_id and class_id=p_class_id
  and academic_year=trim(p_academic_year) and term=p_term and status='open';

 if coalesce(jsonb_array_length(p_missing),0)=0 then return; end if;

 with missing_rows as (
  select
   nullif(item->>'teacher_id','')::uuid as teacher_id,
   item->>'subject' as subject_name,
   nullif(item->>'student_id','')::uuid as student_id,
   item->>'student_name' as student_name,
   item->>'issue' as issue
  from jsonb_array_elements(p_missing) item
 ),
 grouped as (
  select a.subject_id,sub.name as subject_name,a.teacher_id,a.teacher_name,
   count(*)::integer as missing_count,
   jsonb_agg(jsonb_build_object('student_id',m.student_id,'student_name',m.student_name,'issue',m.issue) order by m.student_name) as missing_students
  from missing_rows m
  join public.class_subject_assignments a
   on a.school_id=p_school_id and a.class_id=p_class_id
   and lower(trim(a.teacher_name))=lower(trim(coalesce(a.teacher_name,'')))
  join public.school_subjects sub on sub.id=a.subject_id and sub.school_id=a.school_id
   and lower(trim(sub.name))=lower(trim(m.subject_name))
  where a.teacher_id is not distinct from m.teacher_id
  group by a.subject_id,sub.name,a.teacher_id,a.teacher_name
 )
 insert into public.class_result_completion_alerts(
  school_id,class_id,subject_id,academic_year,term,teacher_id,teacher_name,subject_name,
  missing_count,missing_students,status,updated_at
 )
 select p_school_id,p_class_id,g.subject_id,trim(p_academic_year),p_term,g.teacher_id,g.teacher_name,
  g.subject_name,g.missing_count,g.missing_students,'open',now()
 from grouped g
 on conflict(school_id,class_id,academic_year,term,subject_id)
 do update set teacher_id=excluded.teacher_id,teacher_name=excluded.teacher_name,
  subject_name=excluded.subject_name,missing_count=excluded.missing_count,
  missing_students=excluded.missing_students,status='open',updated_at=now();
end; $$;
revoke all on function private.schoolflow_sync_result_completion_alerts(uuid,uuid,text,text,jsonb) from public,anon,authenticated;

do $$
declare
 v_definition text;
 v_original text;
begin
 v_definition:=pg_get_functiondef('private.schoolflow_validate_class_result_completeness(uuid,uuid,text,text)'::regprocedure);
 v_original:=v_definition;
 v_definition:=replace(
  v_definition,
  'v_missing_count:=jsonb_array_length(v_missing);',
  'v_missing_count:=jsonb_array_length(v_missing); perform private.schoolflow_sync_result_completion_alerts(p_school_id,p_class_id,trim(p_academic_year),p_term,v_missing);'
 );
 if v_definition=v_original then
  raise exception 'Could not attach teacher completion alerts to the result validator.';
 end if;
 execute v_definition;
end $$;
