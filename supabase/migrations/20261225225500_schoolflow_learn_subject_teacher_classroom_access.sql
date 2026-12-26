-- Subject teachers are assigned to classes through class_subject_assignments.
-- Keep discussion and live-class access aligned with the Learn bootstrap class list.

begin;

create or replace function private.schoolflow_learn_discussion_current_role(
  p_school_id uuid,
  p_class_id uuid
)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $function$
begin
  if p_school_id is null or p_class_id is null
     or not private.schoolflow_learn_access_allowed(p_school_id) then
    return null;
  end if;

  if private.schoolflow_has_school_role(p_school_id, array['admin']) then
    return 'admin';
  end if;

  if private.schoolflow_has_school_role(p_school_id, array['head_teacher']) then
    return 'head_teacher';
  end if;

  if private.schoolflow_has_school_role(p_school_id, array['teacher'])
     and (
       exists (
         select 1 from public.classes c
         where c.id = p_class_id
           and c.school_id = p_school_id
           and c.teacher_id = (select auth.uid())
       )
       or exists (
         select 1 from public.class_subject_assignments a
         where a.class_id = p_class_id
           and a.school_id = p_school_id
           and a.teacher_id = (select auth.uid())
       )
     ) then
    return 'teacher';
  end if;

  if exists (
    select 1
    from public.student_user_links l
    join public.students st
      on st.id = l.student_id
     and st.school_id = l.school_id
    where l.user_id = (select auth.uid())
      and l.school_id = p_school_id
      and l.status = 'active'
      and st.class_id = p_class_id
      and st.active = true
  ) then
    return 'student';
  end if;

  if exists (
    select 1
    from public.school_learn_entitlements e
    join public.student_guardians g
      on g.school_id = e.school_id
     and g.guardian_user_id = (select auth.uid())
    join public.students st
      on st.id = g.student_id
     and st.school_id = g.school_id
    where e.school_id = p_school_id
      and e.allow_parent_access = true
      and st.class_id = p_class_id
      and st.active = true
      and private.schoolflow_learn_access_allowed(e.school_id)
  ) then
    return 'parent';
  end if;

  return null;
end;
$function$;

-- Use the same role resolver for discussion visibility and moderation.
drop policy if exists learn_discussion_posts_select on public.learn_discussion_posts;
create policy learn_discussion_posts_select
  on public.learn_discussion_posts
  for select to authenticated
  using (
    private.schoolflow_learn_discussion_class_access(school_id, class_id)
    and (
      status = 'published'
      or author_user_id = (select auth.uid())
      or private.schoolflow_learn_discussion_current_role(school_id, class_id)
        in ('admin','head_teacher','teacher')
    )
  );

drop policy if exists learn_discussion_posts_update on public.learn_discussion_posts;
create policy learn_discussion_posts_update
  on public.learn_discussion_posts
  for update to authenticated
  using (
    private.schoolflow_learn_discussion_class_access(school_id, class_id)
    and (
      author_user_id = (select auth.uid())
      or private.schoolflow_learn_discussion_current_role(school_id, class_id)
        in ('admin','head_teacher','teacher')
    )
  )
  with check (
    private.schoolflow_learn_discussion_class_access(school_id, class_id)
    and (
      author_user_id = (select auth.uid())
      or private.schoolflow_learn_discussion_current_role(school_id, class_id)
        in ('admin','head_teacher','teacher')
    )
  );

drop policy if exists learn_discussion_posts_delete on public.learn_discussion_posts;
create policy learn_discussion_posts_delete
  on public.learn_discussion_posts
  for delete to authenticated
  using (
    private.schoolflow_learn_discussion_class_access(school_id, class_id)
    and (
      author_user_id = (select auth.uid())
      or private.schoolflow_learn_discussion_current_role(school_id, class_id)
        in ('admin','head_teacher','teacher')
    )
  );

drop policy if exists learn_discussion_replies_select on public.learn_discussion_replies;
create policy learn_discussion_replies_select
  on public.learn_discussion_replies
  for select to authenticated
  using (
    private.schoolflow_learn_discussion_class_access(school_id, class_id)
    and exists (
      select 1 from public.learn_discussion_posts p
      where p.id = learn_discussion_replies.post_id
        and p.school_id = learn_discussion_replies.school_id
        and p.class_id = learn_discussion_replies.class_id
        and (
          p.status = 'published'
          or p.author_user_id = (select auth.uid())
          or private.schoolflow_learn_discussion_current_role(p.school_id, p.class_id)
            in ('admin','head_teacher','teacher')
        )
    )
  );

drop policy if exists learn_discussion_replies_delete on public.learn_discussion_replies;
create policy learn_discussion_replies_delete
  on public.learn_discussion_replies
  for delete to authenticated
  using (
    private.schoolflow_learn_discussion_class_access(school_id, class_id)
    and (
      author_user_id = (select auth.uid())
      or private.schoolflow_learn_discussion_current_role(school_id, class_id)
        in ('admin','head_teacher','teacher')
    )
  );

create or replace function private.schoolflow_learn_discussion_protect_post_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.school_id is distinct from old.school_id
     or new.class_id is distinct from old.class_id
     or new.author_user_id is distinct from old.author_user_id
     or new.author_role is distinct from old.author_role then
    raise exception 'Discussion school, class, and author fields cannot be changed.';
  end if;

  if new.status is distinct from old.status
     and private.schoolflow_learn_discussion_current_role(old.school_id, old.class_id)
       not in ('admin','head_teacher','teacher') then
    raise exception 'Only the class teacher or school leadership can moderate a discussion.';
  end if;

  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

-- Subject teachers can read/create sessions for their assigned classes as well.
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
          and (
            exists (
              select 1 from public.classes c
              where c.id = school_meetings.class_id
                and c.school_id = school_meetings.school_id
                and c.teacher_id = (select auth.uid())
            )
            or exists (
              select 1 from public.class_subject_assignments a
              where a.class_id = school_meetings.class_id
                and a.school_id = school_meetings.school_id
                and a.teacher_id = (select auth.uid())
            )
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
        and (
          exists (
            select 1 from public.classes c
            where c.id = school_meetings.class_id
              and c.school_id = school_meetings.school_id
              and c.teacher_id = (select auth.uid())
          )
          or exists (
            select 1 from public.class_subject_assignments a
            where a.class_id = school_meetings.class_id
              and a.school_id = school_meetings.school_id
              and a.teacher_id = (select auth.uid())
          )
        )
      )
    )
  );

commit;
notify pgrst, 'reload schema';
