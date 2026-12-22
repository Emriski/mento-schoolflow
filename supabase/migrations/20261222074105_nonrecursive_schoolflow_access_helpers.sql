create or replace function private.schoolflow_current_user_linked_to_class(
 p_school_id uuid,p_class_id uuid
) returns boolean
language sql stable security definer set search_path=''
as $$
 select (select auth.uid()) is not null and exists(
  select 1 from public.students s
  where s.school_id=p_school_id and s.class_id=p_class_id
   and public.schoolflow_student_linked_to_student(s.id,s.school_id)
 );
$$;

create or replace function private.schoolflow_current_user_is_class_teacher(
 p_school_id uuid,p_class_id uuid
) returns boolean
language sql stable security definer set search_path=''
as $$
 select (select auth.uid()) is not null and exists(
  select 1 from public.classes c
  where c.school_id=p_school_id and c.id=p_class_id and c.teacher_id=(select auth.uid())
 );
$$;

create or replace function private.schoolflow_current_user_can_read_class_result(
 p_school_id uuid,p_class_id uuid,p_subject text
) returns boolean
language sql stable security definer set search_path=''
as $$
 select (select auth.uid()) is not null and (
  private.schoolflow_current_user_is_class_teacher(p_school_id,p_class_id)
  or private.schoolflow_teacher_assigned_subject(p_school_id,p_class_id,p_subject)
 );
$$;

revoke all on function private.schoolflow_current_user_linked_to_class(uuid,uuid) from public,anon;
revoke all on function private.schoolflow_current_user_is_class_teacher(uuid,uuid) from public,anon;
revoke all on function private.schoolflow_current_user_can_read_class_result(uuid,uuid,text) from public,anon;
grant execute on function private.schoolflow_current_user_linked_to_class(uuid,uuid) to authenticated;
grant execute on function private.schoolflow_current_user_is_class_teacher(uuid,uuid) to authenticated;
grant execute on function private.schoolflow_current_user_can_read_class_result(uuid,uuid,text) to authenticated;

drop policy if exists "Students read their own class" on public.classes;
create policy "Students read their own class" on public.classes for select to authenticated
 using (private.schoolflow_current_user_linked_to_class(school_id,id));

drop policy if exists "Students read permitted class" on public.students;
create policy "Students read permitted class" on public.students for select to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and (
   public.schoolflow_my_role() in ('admin','head_teacher')
   or private.schoolflow_current_user_is_class_teacher(school_id,class_id)
  )
 );

drop policy if exists "School staff read permitted student results" on public.student_results;
create policy "School staff read permitted student results" on public.student_results for select to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and (
   public.schoolflow_my_role() in ('admin','head_teacher')
   or (
    public.schoolflow_my_role()='teacher'
    and private.schoolflow_current_user_can_read_class_result(school_id,class_id,subject)
   )
  )
 );
