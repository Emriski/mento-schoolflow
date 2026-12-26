-- Add class-scoped asynchronous discussions and student access to live class sessions.
-- All discussion access is tenant/class scoped and parent access respects the Learn opt-in.

begin;

-- Live class sessions can target enrolled students without exposing staff-only meetings.
alter table public.school_meetings
  drop constraint if exists school_meetings_audience_type_check;

alter table public.school_meetings
  add constraint school_meetings_audience_type_check
  check (audience_type in (
    'staff_only', 'direct_parent', 'class_parents', 'class_students', 'school_community'
  ));

drop policy if exists school_meetings_student_class_read on public.school_meetings;
create policy school_meetings_student_class_read
  on public.school_meetings
  for select to authenticated
  using (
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
      limit 1
    )
  );

drop policy if exists school_meetings_class_students_insert on public.school_meetings;
create policy school_meetings_class_students_insert
  on public.school_meetings
  for insert to authenticated
  with check (
    host_user_id = (select auth.uid())
    and audience_type = 'class_students'
    and class_id is not null
    and (
      private.schoolflow_has_school_role(school_id, array['admin', 'head_teacher'])
      or (
        private.schoolflow_has_school_role(school_id, array['teacher'])
        and exists (
          select 1 from public.classes c
          where c.id = school_meetings.class_id
            and c.school_id = school_meetings.school_id
            and c.teacher_id = (select auth.uid())
        )
      )
    )
  );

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
     and exists (
       select 1 from public.classes c
       where c.id = p_class_id
         and c.school_id = p_school_id
         and c.teacher_id = (select auth.uid())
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

create or replace function private.schoolflow_learn_discussion_class_access(
  p_school_id uuid,
  p_class_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $function$
  select private.schoolflow_learn_discussion_current_role(p_school_id, p_class_id) is not null;
$function$;

revoke all on function private.schoolflow_learn_discussion_current_role(uuid, uuid) from public, anon;
revoke all on function private.schoolflow_learn_discussion_class_access(uuid, uuid) from public, anon;
grant execute on function private.schoolflow_learn_discussion_class_access(uuid, uuid) to authenticated;
grant execute on function private.schoolflow_learn_discussion_current_role(uuid, uuid) to authenticated;

create table if not exists public.learn_discussion_posts (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  author_user_id uuid not null references auth.users(id) on delete cascade,
  author_role text not null check (author_role in ('admin','head_teacher','teacher','student','parent')),
  title text not null check (char_length(btrim(title)) between 3 and 140),
  body text not null check (char_length(btrim(body)) between 3 and 3000),
  status text not null default 'published' check (status in ('published','hidden')),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (id, school_id, class_id)
);

create table if not exists public.learn_discussion_replies (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  post_id uuid not null,
  author_user_id uuid not null references auth.users(id) on delete cascade,
  author_role text not null check (author_role in ('admin','head_teacher','teacher','student','parent')),
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint learn_discussion_replies_post_scope_fk
    foreign key (post_id, school_id, class_id)
    references public.learn_discussion_posts(id, school_id, class_id)
    on delete cascade
);

create index if not exists idx_learn_discussion_posts_class_created
  on public.learn_discussion_posts (school_id, class_id, created_at desc);
create index if not exists idx_learn_discussion_replies_post_created
  on public.learn_discussion_replies (post_id, created_at asc);

alter table public.learn_discussion_posts enable row level security;
alter table public.learn_discussion_replies enable row level security;

drop policy if exists learn_discussion_posts_select on public.learn_discussion_posts;
create policy learn_discussion_posts_select
  on public.learn_discussion_posts
  for select to authenticated
  using (
    private.schoolflow_learn_discussion_class_access(school_id, class_id)
    and (
      status = 'published'
      or author_user_id = (select auth.uid())
      or private.schoolflow_has_school_role(school_id, array['admin','head_teacher'])
      or (
        private.schoolflow_has_school_role(school_id, array['teacher'])
        and exists (
          select 1 from public.classes c
          where c.id = learn_discussion_posts.class_id
            and c.school_id = learn_discussion_posts.school_id
            and c.teacher_id = (select auth.uid())
        )
      )
    )
  );

drop policy if exists learn_discussion_posts_insert on public.learn_discussion_posts;
create policy learn_discussion_posts_insert
  on public.learn_discussion_posts
  for insert to authenticated
  with check (
    author_user_id = (select auth.uid())
    and private.schoolflow_learn_discussion_class_access(school_id, class_id)
    and author_role = private.schoolflow_learn_discussion_current_role(school_id, class_id)
  );

drop policy if exists learn_discussion_posts_update on public.learn_discussion_posts;
create policy learn_discussion_posts_update
  on public.learn_discussion_posts
  for update to authenticated
  using (
    private.schoolflow_learn_discussion_class_access(school_id, class_id)
    and (
      author_user_id = (select auth.uid())
      or private.schoolflow_has_school_role(school_id, array['admin','head_teacher'])
      or (
        private.schoolflow_has_school_role(school_id, array['teacher'])
        and exists (
          select 1 from public.classes c
          where c.id = learn_discussion_posts.class_id
            and c.school_id = learn_discussion_posts.school_id
            and c.teacher_id = (select auth.uid())
        )
      )
    )
  )
  with check (
    private.schoolflow_learn_discussion_class_access(school_id, class_id)
    and (
      author_user_id = (select auth.uid())
      or private.schoolflow_has_school_role(school_id, array['admin','head_teacher'])
      or (
        private.schoolflow_has_school_role(school_id, array['teacher'])
        and exists (
          select 1 from public.classes c
          where c.id = learn_discussion_posts.class_id
            and c.school_id = learn_discussion_posts.school_id
            and c.teacher_id = (select auth.uid())
        )
      )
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
      or private.schoolflow_has_school_role(school_id, array['admin','head_teacher'])
      or (
        private.schoolflow_has_school_role(school_id, array['teacher'])
        and exists (
          select 1 from public.classes c
          where c.id = learn_discussion_posts.class_id
            and c.school_id = learn_discussion_posts.school_id
            and c.teacher_id = (select auth.uid())
        )
      )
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
          or private.schoolflow_has_school_role(p.school_id, array['admin','head_teacher'])
          or (
            private.schoolflow_has_school_role(p.school_id, array['teacher'])
            and exists (
              select 1 from public.classes c
              where c.id = p.class_id
                and c.school_id = p.school_id
                and c.teacher_id = (select auth.uid())
            )
          )
        )
    )
  );

drop policy if exists learn_discussion_replies_insert on public.learn_discussion_replies;
create policy learn_discussion_replies_insert
  on public.learn_discussion_replies
  for insert to authenticated
  with check (
    author_user_id = (select auth.uid())
    and private.schoolflow_learn_discussion_class_access(school_id, class_id)
    and author_role = private.schoolflow_learn_discussion_current_role(school_id, class_id)
    and exists (
      select 1 from public.learn_discussion_posts p
      where p.id = learn_discussion_replies.post_id
        and p.school_id = learn_discussion_replies.school_id
        and p.class_id = learn_discussion_replies.class_id
        and p.status = 'published'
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
      or private.schoolflow_has_school_role(school_id, array['admin','head_teacher'])
      or (
        private.schoolflow_has_school_role(school_id, array['teacher'])
        and exists (
          select 1 from public.classes c
          where c.id = learn_discussion_replies.class_id
            and c.school_id = learn_discussion_replies.school_id
            and c.teacher_id = (select auth.uid())
        )
      )
    )
  );

drop trigger if exists learn_discussion_posts_set_author_role on public.learn_discussion_posts;
create or replace function private.schoolflow_learn_discussion_set_post_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text;
begin
  if new.author_user_id is distinct from (select auth.uid()) then
    raise exception 'Discussion author must match the signed-in user.';
  end if;
  v_role := private.schoolflow_learn_discussion_current_role(new.school_id, new.class_id);
  if v_role is null then
    raise exception 'You are not allowed to post in this class discussion.';
  end if;
  new.author_role := v_role;
  return new;
end;
$function$;

drop trigger if exists learn_discussion_replies_set_author_role on public.learn_discussion_replies;
create or replace function private.schoolflow_learn_discussion_set_reply_role()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_role text;
begin
  if new.author_user_id is distinct from (select auth.uid()) then
    raise exception 'Discussion reply author must match the signed-in user.';
  end if;
  v_role := private.schoolflow_learn_discussion_current_role(new.school_id, new.class_id);
  if v_role is null then
    raise exception 'You are not allowed to reply in this class discussion.';
  end if;
  new.author_role := v_role;
  return new;
end;
$function$;

create trigger learn_discussion_posts_set_author_role
  before insert on public.learn_discussion_posts
  for each row execute function private.schoolflow_learn_discussion_set_post_role();
create trigger learn_discussion_replies_set_author_role
  before insert on public.learn_discussion_replies
  for each row execute function private.schoolflow_learn_discussion_set_reply_role();

revoke all on function private.schoolflow_learn_discussion_set_post_role() from public, anon;
revoke all on function private.schoolflow_learn_discussion_set_reply_role() from public, anon;

grant select, insert, update, delete on public.learn_discussion_posts to authenticated;
grant select, insert, delete on public.learn_discussion_replies to authenticated;
revoke all on public.learn_discussion_posts from anon;
revoke all on public.learn_discussion_replies from anon;

do $realtime$
begin
  if exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'learn_discussion_posts'
    ) then
      alter publication supabase_realtime add table public.learn_discussion_posts;
    end if;
    if not exists (
      select 1 from pg_catalog.pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'learn_discussion_replies'
    ) then
      alter publication supabase_realtime add table public.learn_discussion_replies;
    end if;
  end if;
end
$realtime$;

commit;

notify pgrst, 'reload schema';
