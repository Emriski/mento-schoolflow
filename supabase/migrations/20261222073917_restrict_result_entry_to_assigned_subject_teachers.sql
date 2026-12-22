drop policy if exists "Assigned teachers and leadership insert results" on public.student_results;
drop policy if exists "Assigned teachers and leadership update results" on public.student_results;
drop policy if exists "Subject teachers insert assigned subject results" on public.student_results;
drop policy if exists "Subject teachers update assigned subject results" on public.student_results;

create policy "School staff insert only authorised subject results"
 on public.student_results for insert to authenticated
 with check (
  school_id=public.schoolflow_my_school_id()
  and entered_by=(select auth.uid())
  and exists (
   select 1 from public.students s
   join public.classes c on c.id=s.class_id and c.school_id=s.school_id
   where s.id=student_results.student_id and s.school_id=student_results.school_id
    and s.class_id=student_results.class_id and s.active=true and s.admission_status='admitted'
    and (
     public.schoolflow_my_role() in ('admin','head_teacher')
     or (
      public.schoolflow_my_role()='teacher'
      and exists (
       select 1 from public.class_subject_assignments a
       join public.school_subjects sub on sub.id=a.subject_id and sub.school_id=a.school_id
       where a.school_id=student_results.school_id and a.class_id=student_results.class_id
        and a.teacher_id=(select auth.uid())
        and lower(trim(sub.name))=lower(trim(student_results.subject))
      )
     )
    )
  )
 );

create policy "School staff update only authorised subject results"
 on public.student_results for update to authenticated
 using (
  school_id=public.schoolflow_my_school_id()
  and exists (
   select 1 from public.students s
   where s.id=student_results.student_id and s.school_id=student_results.school_id
    and s.class_id=student_results.class_id
    and (
     public.schoolflow_my_role() in ('admin','head_teacher')
     or (
      public.schoolflow_my_role()='teacher'
      and exists (
       select 1 from public.class_subject_assignments a
       join public.school_subjects sub on sub.id=a.subject_id and sub.school_id=a.school_id
       where a.school_id=student_results.school_id and a.class_id=student_results.class_id
        and a.teacher_id=(select auth.uid())
        and lower(trim(sub.name))=lower(trim(student_results.subject))
      )
     )
    )
  )
 )
 with check (
  school_id=public.schoolflow_my_school_id()
  and entered_by=(select auth.uid())
  and exists (
   select 1 from public.students s
   where s.id=student_results.student_id and s.school_id=student_results.school_id
    and s.class_id=student_results.class_id and s.active=true and s.admission_status='admitted'
    and (
     public.schoolflow_my_role() in ('admin','head_teacher')
     or (
      public.schoolflow_my_role()='teacher'
      and exists (
       select 1 from public.class_subject_assignments a
       join public.school_subjects sub on sub.id=a.subject_id and sub.school_id=a.school_id
       where a.school_id=student_results.school_id and a.class_id=student_results.class_id
        and a.teacher_id=(select auth.uid())
        and lower(trim(sub.name))=lower(trim(student_results.subject))
      )
     )
    )
  )
 );
