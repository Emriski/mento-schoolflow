-- Cover discussion table foreign keys and common class/thread lookups.
begin;
create index if not exists idx_learn_discussion_posts_class
  on public.learn_discussion_posts (class_id);
create index if not exists idx_learn_discussion_posts_author
  on public.learn_discussion_posts (author_user_id);
create index if not exists idx_learn_discussion_replies_class
  on public.learn_discussion_replies (class_id);
create index if not exists idx_learn_discussion_replies_author
  on public.learn_discussion_replies (author_user_id);
create index if not exists idx_learn_discussion_replies_school
  on public.learn_discussion_replies (school_id);
create index if not exists idx_learn_discussion_replies_post_scope
  on public.learn_discussion_replies (post_id, school_id, class_id);
commit;
