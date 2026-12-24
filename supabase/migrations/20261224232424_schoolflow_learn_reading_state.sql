begin;

create table if not exists public.learn_resource_bookmarks (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  resource_id uuid not null,
  page_number integer not null check (page_number > 0),
  label text not null default '' check (pg_catalog.char_length(label) <= 120),
  created_at timestamptz not null default pg_catalog.now(),
  unique (school_id, user_id, resource_id, page_number),
  foreign key (resource_id, school_id)
    references public.learn_resources (id, school_id)
    on delete cascade
);

create index if not exists idx_learn_resource_bookmarks_user
  on public.learn_resource_bookmarks (school_id, user_id, resource_id, page_number);

create table if not exists public.learn_reading_progress (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  resource_id uuid not null,
  last_page integer not null default 1 check (last_page > 0),
  total_pages integer check (total_pages is null or total_pages > 0),
  completed_at timestamptz,
  last_opened_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (school_id, user_id, resource_id),
  foreign key (resource_id, school_id)
    references public.learn_resources (id, school_id)
    on delete cascade,
  check (total_pages is null or last_page <= total_pages)
);

create index if not exists idx_learn_reading_progress_user
  on public.learn_reading_progress (school_id, user_id, last_opened_at desc);

alter table public.learn_resource_bookmarks enable row level security;
alter table public.learn_reading_progress enable row level security;

drop policy if exists learn_resource_bookmarks_select_own on public.learn_resource_bookmarks;
create policy learn_resource_bookmarks_select_own
  on public.learn_resource_bookmarks for select to authenticated
  using (
    user_id = (select auth.uid())
    and private.schoolflow_user_is_school_member(school_id)
    and private.schoolflow_learn_access_allowed(school_id)
    and private.schoolflow_learn_resource_visible_to_current_user(resource_id, school_id)
  );

drop policy if exists learn_resource_bookmarks_insert_own on public.learn_resource_bookmarks;
create policy learn_resource_bookmarks_insert_own
  on public.learn_resource_bookmarks for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.schoolflow_user_is_school_member(school_id)
    and private.schoolflow_learn_access_allowed(school_id)
    and private.schoolflow_learn_resource_visible_to_current_user(resource_id, school_id)
  );

drop policy if exists learn_resource_bookmarks_delete_own on public.learn_resource_bookmarks;
create policy learn_resource_bookmarks_delete_own
  on public.learn_resource_bookmarks for delete to authenticated
  using (
    user_id = (select auth.uid())
    and private.schoolflow_user_is_school_member(school_id)
    and private.schoolflow_learn_access_allowed(school_id)
    and private.schoolflow_learn_resource_visible_to_current_user(resource_id, school_id)
  );

drop policy if exists learn_reading_progress_select_own on public.learn_reading_progress;
create policy learn_reading_progress_select_own
  on public.learn_reading_progress for select to authenticated
  using (
    user_id = (select auth.uid())
    and private.schoolflow_user_is_school_member(school_id)
    and private.schoolflow_learn_access_allowed(school_id)
    and private.schoolflow_learn_resource_visible_to_current_user(resource_id, school_id)
  );

drop policy if exists learn_reading_progress_insert_own on public.learn_reading_progress;
create policy learn_reading_progress_insert_own
  on public.learn_reading_progress for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and private.schoolflow_user_is_school_member(school_id)
    and private.schoolflow_learn_access_allowed(school_id)
    and private.schoolflow_learn_resource_visible_to_current_user(resource_id, school_id)
  );

drop policy if exists learn_reading_progress_update_own on public.learn_reading_progress;
create policy learn_reading_progress_update_own
  on public.learn_reading_progress for update to authenticated
  using (
    user_id = (select auth.uid())
    and private.schoolflow_user_is_school_member(school_id)
    and private.schoolflow_learn_access_allowed(school_id)
    and private.schoolflow_learn_resource_visible_to_current_user(resource_id, school_id)
  )
  with check (
    user_id = (select auth.uid())
    and private.schoolflow_user_is_school_member(school_id)
    and private.schoolflow_learn_access_allowed(school_id)
    and private.schoolflow_learn_resource_visible_to_current_user(resource_id, school_id)
  );

revoke all privileges on table public.learn_resource_bookmarks, public.learn_reading_progress from anon, public;
grant select, insert, delete on table public.learn_resource_bookmarks to authenticated;
grant select, insert, update on table public.learn_reading_progress to authenticated;

commit;

notify pgrst, 'reload schema';
