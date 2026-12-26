begin;

create table if not exists public.learn_scripture_state (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  corpus_key text not null default 'default' check (corpus_key = 'default'),
  reading_position jsonb not null default '{}'::jsonb
    check (pg_catalog.octet_length(reading_position::text) <= 4096),
  bookmarks jsonb not null default '[]'::jsonb
    check (pg_catalog.jsonb_typeof(bookmarks) = 'array' and pg_catalog.octet_length(bookmarks::text) <= 65536),
  updated_at timestamptz not null default pg_catalog.now(),
  unique (school_id, user_id, corpus_key)
);

create index if not exists idx_learn_scripture_state_user
  on public.learn_scripture_state (school_id, user_id);

alter table public.learn_scripture_state enable row level security;
revoke all privileges on table public.learn_scripture_state from anon, public;
grant select, insert, update on public.learn_scripture_state to authenticated;

drop policy if exists learn_scripture_state_select_own on public.learn_scripture_state;
create policy learn_scripture_state_select_own
  on public.learn_scripture_state for select to authenticated
  using (
    user_id = (select auth.uid())
    and (select private.schoolflow_user_is_school_member(school_id))
    and (select private.schoolflow_learn_access_allowed(school_id))
  );

drop policy if exists learn_scripture_state_insert_own on public.learn_scripture_state;
create policy learn_scripture_state_insert_own
  on public.learn_scripture_state for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select private.schoolflow_user_is_school_member(school_id))
    and (select private.schoolflow_learn_access_allowed(school_id))
  );

drop policy if exists learn_scripture_state_update_own on public.learn_scripture_state;
create policy learn_scripture_state_update_own
  on public.learn_scripture_state for update to authenticated
  using (
    user_id = (select auth.uid())
    and (select private.schoolflow_user_is_school_member(school_id))
    and (select private.schoolflow_learn_access_allowed(school_id))
  )
  with check (
    user_id = (select auth.uid())
    and (select private.schoolflow_user_is_school_member(school_id))
    and (select private.schoolflow_learn_access_allowed(school_id))
  );

commit;
notify pgrst, 'reload schema';
