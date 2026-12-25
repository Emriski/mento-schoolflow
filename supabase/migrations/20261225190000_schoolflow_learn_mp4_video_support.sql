-- SchoolFlow Learn: add secure MP4 practical-lesson uploads and playback.
-- Keeps the private bucket, 25 MiB per-file ceiling, upload intents, quota reservations,
-- server-side verification, moderation, and short-lived signed reads.

begin;

-- Enable the practical-lessons collection for existing schools; scripture remains gated.
update public.learn_collections
set is_coming_soon = false, updated_at = pg_catalog.now()
where slug = 'practical-lessons'
  and collection_type = 'practical_videos'
  and is_coming_soon = true;

-- Permit a dedicated video resource type and the MP4 MIME type while preserving the
-- existing 25 MiB database ceilings for both resources and pending reservations.
alter table public.learn_resources
  drop constraint if exists learn_resources_resource_type_check,
  drop constraint if exists learn_resources_mime_type_check,
  drop constraint if exists learn_resources_media_consistency_check;

alter table public.learn_resources
  add constraint learn_resources_resource_type_check
    check (resource_type in (
      'pdf_book', 'past_question', 'marking_scheme', 'solution',
      'lesson_notes', 'worksheet', 'video_external', 'video_file', 'scripture_ref'
    )),
  add constraint learn_resources_mime_type_check
    check (mime_type in ('application/pdf', 'video/mp4')),
  add constraint learn_resources_media_consistency_check
    check (
      (mime_type = 'application/pdf' and pg_catalog.lower(storage_path) like '%.pdf')
      or
      (mime_type = 'video/mp4' and resource_type = 'video_file' and pg_catalog.lower(storage_path) like '%.mp4')
    );

-- Keep all existing PDF resources intact. New reservations may use only PDF or MP4 paths.
do $migration$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  select pg_catalog.pg_get_functiondef(p.oid)
    into v_def
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'schoolflow_reserve_learn_upload_intent';

  if v_def is null then
    raise exception 'Could not locate schoolflow_reserve_learn_upload_intent.';
  end if;

  v_old := 'or pg_catalog.lower(coalesce(p_storage_path, '''')) not like ''%.pdf'' then';
  v_new := 'or (pg_catalog.lower(coalesce(p_storage_path, '''')) not like ''%.pdf'' and pg_catalog.lower(coalesce(p_storage_path, '''')) not like ''%.mp4'') then';
  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Expected PDF-only path guard was not found in upload-intent RPC; migration stopped safely.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);
  execute v_def;

  select pg_catalog.pg_get_functiondef(p.oid)
    into v_def
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'schoolflow_finalize_learn_upload';

  if v_def is null then
    raise exception 'Could not locate schoolflow_finalize_learn_upload.';
  end if;

  v_old := '''application/pdf'',';
  v_new := 'case when pg_catalog.lower(v_intent.storage_path) like ''%.mp4'' then ''video/mp4'' else ''application/pdf'' end,';
  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Expected PDF MIME assignment was not found in upload finalization RPC; migration stopped safely.';
  end if;
  v_def := pg_catalog.replace(v_def, v_old, v_new);
  execute v_def;

  -- Newly provisioned schools should receive the practical-video collection as enabled.
  select pg_catalog.pg_get_functiondef(p.oid)
    into v_def
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public'
    and p.proname = 'schoolflow_seed_default_learn_collections';

  if v_def is null then
    raise exception 'Could not locate schoolflow_seed_default_learn_collections.';
  end if;

  v_old := $old$'practical_videos',\s*'lab',\s*30,\s*true,\s*true,\s*true,\s*auth.uid\(\)$old$;
  v_new := $new$'practical_videos', 'lab', 30, true, true, false, auth.uid()$new$;
  v_def := pg_catalog.regexp_replace(v_def, v_old, v_new);
  if v_def ~ $check
    raise exception 'Expected practical-video collection seed was not found; migration stopped safely.';
  end if;
  execute v_def;
end
$migration$;

-- Update only this private bucket. Existing PDFs remain allowed; MP4 is added.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'schoolflow-learn-files',
  'schoolflow-learn-files',
  false,
  26214400,
  array['application/pdf', 'video/mp4']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = array['application/pdf', 'video/mp4'];

-- Continue requiring an exact, live server-issued upload intent for every upload.
-- The path extension is restricted to the two supported formats.
drop policy if exists "schoolflow_learn_storage_insert_authorized" on storage.objects;
create policy "schoolflow_learn_storage_insert_authorized"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'schoolflow-learn-files'
    and private.schoolflow_learn_path_school_id(name) is not null
    and private.schoolflow_learn_access_allowed(private.schoolflow_learn_path_school_id(name))
    and (
      pg_catalog.lower(name) like '%.pdf'
      or pg_catalog.lower(name) like '%.mp4'
    )
    and private.schoolflow_learn_upload_intent_authorized(name)
  );

commit;

notify pgrst, 'reload schema';
practical_videos',\s*'lab',\s*30,\s*true,\s*true,\s*true,\s*auth.uid\(\)$check$ then
    raise exception 'Expected practical-video collection seed was not found; migration stopped safely.';
  end if;
  execute v_def;
end
$migration$;

-- Update only this private bucket. Existing PDFs remain allowed; MP4 is added.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'schoolflow-learn-files',
  'schoolflow-learn-files',
  false,
  26214400,
  array['application/pdf', 'video/mp4']
)
on conflict (id) do update
set
  public = false,
  file_size_limit = 26214400,
  allowed_mime_types = array['application/pdf', 'video/mp4'];

-- Continue requiring an exact, live server-issued upload intent for every upload.
-- The path extension is restricted to the two supported formats.
drop policy if exists "schoolflow_learn_storage_insert_authorized" on storage.objects;
create policy "schoolflow_learn_storage_insert_authorized"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'schoolflow-learn-files'
    and private.schoolflow_learn_path_school_id(name) is not null
    and private.schoolflow_learn_access_allowed(private.schoolflow_learn_path_school_id(name))
    and (
      pg_catalog.lower(name) like '%.pdf'
      or pg_catalog.lower(name) like '%.mp4'
    )
    and private.schoolflow_learn_upload_intent_authorized(name)
  );

commit;

notify pgrst, 'reload schema';
