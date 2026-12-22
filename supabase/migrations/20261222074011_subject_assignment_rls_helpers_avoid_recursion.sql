create or replace function private.schoolflow_teacher_assigned_class(
 p_school_id uuid,p_class_id uuid
) returns boolean
language sql stable security definer set search_path=''
as $$
 select (select auth.uid()) is not null and exists(
  select 1 from public.class_subject_assignments a
  where a.school_id=p_school_id and a.class_id=p_class_id and a.teacher_id=(select auth.uid())
 );
$$;

create or replace function private.schoolflow_teacher_assigned_subject(
 p_school_id uuid,p_class_id uuid,p_subject text
) returns boolean
language sql stable security definer set search_path=''
as $$
 select (select auth.uid()) is not null and exists(
  select 1 from public.class_subject_assignments a
  join public.school_subjects sub on sub.id=a.subject_id and sub.school_id=a.school_id and sub.active=true
  where a.school_id=p_school_id and a.class_id=p_class_id and a.teacher_id=(select auth.uid())
   and lower(trim(sub.name))=lower(trim(coalesce(p_subject,'')))
 );
$$;

create or replace function private.schoolflow_result_student_is_eligible(
 p_school_id uuid,p_class_id uuid,p_student_id uuid
) returns boolean
language sql stable security definer set search_path=''
as $$
 select exists(
  select 1 from public.students s
  where s.id=p_student_id and s.school_id=p_school_id and s.class_id=p_class_id
   and s.active=true and s.admission_status='admitted'
 );
$$;

revoke all on function private.schoolflow_teacher_assigned_class(uuid,uuid) from public,anon;
revoke all on function private.schoolflow_teacher_assigned_subject(uuid,uuid,text) from public,anon;
revoke all on function private.schoolflow_result_student_is_eligible(uuid,uuid,uuid) from public,anon;
grant execute on function private.schoolflow_teacher_assigned_class(uuid,uuid) to authenticated;
grant execute on function private.schoolflow_teacher_assigned_subject(uuid,uuid,text) to authenticated;
grant execute on function private.schoolflow_result_student_is_eligible(uuid,uuid,uuid) to authenticated;

drop policy if exists "Subject teachers read assigned classes" on public.classes;
create policy "Subject teachers read assigned classes" on public.classes for select to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and private.schoolflow_has_school_role(school_id,array['teacher']::text[])
  and private.schoolflow_teacher_assigned_class(school_id,id)
 );

drop policy if exists "Subject teachers read students in assigned classes" on public.students;
create policy "Subject teachers read students in assigned classes" on public.students for select to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and private.schoolflow_has_school_role(school_id,array['teacher']::text[])
  and private.schoolflow_teacher_assigned_class(school_id,class_id)
 );

drop policy if exists "Subject teachers read their assigned subject results" on public.student_results;
create policy "Subject teachers read their assigned subject results" on public.student_results for select to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and private.schoolflow_has_school_role(school_id,array['teacher']::text[])
  and private.schoolflow_teacher_assigned_subject(school_id,class_id,subject)
 );

drop policy if exists "School staff insert only authorised subject results" on public.student_results;
create policy "School staff insert only authorised subject results" on public.student_results for insert to authenticated
 with check (
  school_id=public.schoolflow_my_school_id()
  and entered_by=(select auth.uid())
  and private.schoolflow_result_student_is_eligible(school_id,class_id,student_id)
  and (
   public.schoolflow_my_role() in ('admin','head_teacher')
   or (public.schoolflow_my_role()='teacher' and private.schoolflow_teacher_assigned_subject(school_id,class_id,subject))
  )
 );

drop policy if exists "School staff update only authorised subject results" on public.student_results;
create policy "School staff update only authorised subject results" on public.student_results for update to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and private.schoolflow_result_student_is_eligible(school_id,class_id,student_id)
  and (
   public.schoolflow_my_role() in ('admin','head_teacher')
   or (public.schoolflow_my_role()='teacher' and private.schoolflow_teacher_assigned_subject(school_id,class_id,subject))
  )
 )
 with check (
  school_id=public.schoolflow_my_school_id()
  and entered_by=(select auth.uid())
  and private.schoolflow_result_student_is_eligible(school_id,class_id,student_id)
  and (
   public.schoolflow_my_role() in ('admin','head_teacher')
   or (public.schoolflow_my_role()='teacher' and private.schoolflow_teacher_assigned_subject(school_id,class_id,subject))
  )
 );
