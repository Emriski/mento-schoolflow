-- Prevent class discussion authorship/tenant fields from being altered after insertion.
begin;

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
     and not (
       private.schoolflow_has_school_role(old.school_id, array['admin','head_teacher'])
       or (
         private.schoolflow_has_school_role(old.school_id, array['teacher'])
         and exists (
           select 1 from public.classes c
           where c.id = old.class_id
             and c.school_id = old.school_id
             and c.teacher_id = (select auth.uid())
         )
       )
     ) then
    raise exception 'Only the class teacher or school leadership can moderate a discussion.';
  end if;

  new.updated_at := pg_catalog.now();
  return new;
end;
$function$;

drop trigger if exists learn_discussion_posts_protect_update on public.learn_discussion_posts;
create trigger learn_discussion_posts_protect_update
  before update on public.learn_discussion_posts
  for each row execute function private.schoolflow_learn_discussion_protect_post_update();

revoke all on function private.schoolflow_learn_discussion_protect_post_update() from public, anon;

commit;
notify pgrst, 'reload schema';
