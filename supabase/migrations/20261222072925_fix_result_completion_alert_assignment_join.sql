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
  select nullif(item->>'teacher_id','')::uuid as teacher_id,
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
