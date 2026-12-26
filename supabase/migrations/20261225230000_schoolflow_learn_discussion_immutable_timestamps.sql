-- Keep thread identifiers and original timestamps immutable.
begin;

create or replace function private.schoolflow_learn_discussion_protect_post_update()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.id is distinct from old.id
     or new.school_id is distinct from old.school_id
     or new.class_id is distinct from old.class_id
     or new.author_user_id is distinct from old.author_user_id
     or new.author_role is distinct from old.author_role
     or new.created_at is distinct from old.created_at then
    raise exception 'Discussion identity, scope, and original timestamp fields cannot be changed.';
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

commit;
