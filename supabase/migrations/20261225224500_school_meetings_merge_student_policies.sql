-- Merge the new student class-session rules into the existing meeting policies
-- so each table action retains one permissive policy per authenticated role.
begin;

drop policy if exists school_meetings_student_class_read on public.school_meetings;
drop policy if exists school_meetings_class_students_insert on public.school_meetings;

drop policy if exists school_meetings_read on public.school_meetings;
create policy school_meetings_read
  on public.school_meetings
  for select to authenticated
  using (
    private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher'])
    or (
      private.schoolflow_has_school_role(school_id, array['teacher'])
      and (
        host_user_id = (select auth.uid())
        or target_user_id = (select auth.uid())
        or audience_type = any (array['staff_only', 'school_community'])
        or (
          class_id is not null
          and exists (
            select 1 from public.classes c
            where c.id = school_meetings.class_id
              and c.school_id = school_meetings.school_id
              and c.teacher_id = (select auth.uid())
          )
        )
      )
    )
    or (
      audience_type = 'school_community'
      and exists (
        select 1 from public.student_guardians g
        where g.guardian_user_id = (select auth.uid())
          and g.school_id = school_meetings.school_id
      )
    )
    or (
      audience_type = 'class_parents'
      and class_id is not null
      and exists (
        select 1
        from public.student_guardians g
        join public.students st
          on st.id = g.student_id
         and st.school_id = g.school_id
        where g.guardian_user_id = (select auth.uid())
          and g.school_id = school_meetings.school_id
          and st.class_id = school_meetings.class_id
          and st.active = true
      )
    )
    or (
      audience_type = 'direct_parent'
      and (
        target_user_id = (select auth.uid())
        or (
          student_id is not null
          and exists (
            select 1 from public.student_guardians g
            where g.guardian_user_id = (select auth.uid())
              and g.school_id = school_meetings.school_id
              and g.student_id = school_meetings.student_id
          )
        )
      )
    )
    or (
      audience_type = 'class_students'
      and status <> 'cancelled'
      and class_id is not null
      and exists (
        select 1
        from public.student_user_links l
        join public.students st
          on st.id = l.student_id
         and st.school_id = l.school_id
        where l.user_id = (select auth.uid())
          and l.school_id = school_meetings.school_id
          and l.status = 'active'
          and st.class_id = school_meetings.class_id
          and st.active = true
      )
    )
  );

drop policy if exists school_meetings_insert on public.school_meetings;
create policy school_meetings_insert
  on public.school_meetings
  for insert to authenticated
  with check (
    host_user_id = (select auth.uid())
    and (
      (
        private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher'])
        and (audience_type <> 'class_students' or class_id is not null)
      )
      or (
        private.schoolflow_has_school_role(school_id, array['teacher'])
        and audience_type = any (array['staff_only', 'class_parents', 'direct_parent'])
      )
      or (
        private.schoolflow_has_school_role(school_id, array['teacher'])
        and audience_type = 'class_students'
        and class_id is not null
        and exists (
          select 1 from public.classes c
          where c.id = school_meetings.class_id
            and c.school_id = school_meetings.school_id
            and c.teacher_id = (select auth.uid())
        )
      )
    )
  );

commit;
notify pgrst, 'reload schema';
