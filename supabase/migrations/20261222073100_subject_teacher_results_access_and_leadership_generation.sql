-- Let subject teachers work only with the classes and subjects explicitly assigned to them.
drop policy if exists "Subject teachers read assigned classes" on public.classes;
create policy "Subject teachers read assigned classes"
 on public.classes for select to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and private.schoolflow_has_school_role(school_id,array['teacher']::text[])
  and exists (
   select 1 from public.class_subject_assignments a
   where a.school_id=classes.school_id and a.class_id=classes.id and a.teacher_id=(select auth.uid())
  )
 );

drop policy if exists "Subject teachers read students in assigned classes" on public.students;
create policy "Subject teachers read students in assigned classes"
 on public.students for select to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and private.schoolflow_has_school_role(school_id,array['teacher']::text[])
  and exists (
   select 1 from public.class_subject_assignments a
   where a.school_id=students.school_id and a.class_id=students.class_id and a.teacher_id=(select auth.uid())
  )
 );

drop policy if exists "Subject teachers read their assigned subject results" on public.student_results;
create policy "Subject teachers read their assigned subject results"
 on public.student_results for select to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and private.schoolflow_has_school_role(school_id,array['teacher']::text[])
  and exists (
   select 1 from public.class_subject_assignments a
   join public.school_subjects sub on sub.id=a.subject_id and sub.school_id=a.school_id
   where a.school_id=student_results.school_id and a.class_id=student_results.class_id
    and a.teacher_id=(select auth.uid())
    and lower(trim(sub.name))=lower(trim(student_results.subject))
  )
 );

drop policy if exists "Subject teachers insert assigned subject results" on public.student_results;
create policy "Subject teachers insert assigned subject results"
 on public.student_results for insert to authenticated
 with check (
  school_id=public.schoolflow_my_school_id()
  and entered_by=(select auth.uid())
  and private.schoolflow_has_school_role(school_id,array['teacher']::text[])
  and exists (
   select 1 from public.students s
   join public.classes c on c.id=s.class_id and c.school_id=s.school_id
   join public.class_subject_assignments a on a.school_id=s.school_id and a.class_id=s.class_id
   join public.school_subjects sub on sub.id=a.subject_id and sub.school_id=a.school_id
   where s.id=student_results.student_id and s.school_id=student_results.school_id
    and s.class_id=student_results.class_id and s.active=true and s.admission_status='admitted'
    and a.teacher_id=(select auth.uid())
    and lower(trim(sub.name))=lower(trim(student_results.subject))
  )
 );

drop policy if exists "Subject teachers update assigned subject results" on public.student_results;
create policy "Subject teachers update assigned subject results"
 on public.student_results for update to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and private.schoolflow_has_school_role(school_id,array['teacher']::text[])
  and exists (
   select 1 from public.class_subject_assignments a
   join public.school_subjects sub on sub.id=a.subject_id and sub.school_id=a.school_id
   where a.school_id=student_results.school_id and a.class_id=student_results.class_id
    and a.teacher_id=(select auth.uid())
    and lower(trim(sub.name))=lower(trim(student_results.subject))
  )
 )
 with check (
  school_id=public.schoolflow_my_school_id()
  and entered_by=(select auth.uid())
  and private.schoolflow_has_school_role(school_id,array['teacher']::text[])
  and exists (
   select 1 from public.students s
   join public.class_subject_assignments a on a.school_id=s.school_id and a.class_id=s.class_id
   join public.school_subjects sub on sub.id=a.subject_id and sub.school_id=a.school_id
   where s.id=student_results.student_id and s.school_id=student_results.school_id
    and s.class_id=student_results.class_id and s.active=true and s.admission_status='admitted'
    and a.teacher_id=(select auth.uid())
    and lower(trim(sub.name))=lower(trim(student_results.subject))
  )
 );

do $$
declare v_definition text; v_original text;
begin
 v_definition:=pg_get_functiondef('private.schoolflow_lock_class_result_batch_impl(uuid,uuid,text,text)'::regprocedure);
 v_original:=v_definition;
 v_definition:=replace(v_definition,'v_role not in (''admin'',''head_teacher'',''teacher'')','v_role not in (''admin'',''head_teacher'')');
 if v_definition=v_original then raise exception 'Could not restrict result generation to school leadership.'; end if;
 execute v_definition;
end $$;
