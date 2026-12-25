-- Add a safe presentation workflow: slide decks are exported as PDFs and
-- continue through the existing private PDF upload, moderation, and reader pipeline.
begin;

alter table public.learn_resources
  drop constraint if exists learn_resources_document_role_check;

alter table public.learn_resources
  add constraint learn_resources_document_role_check
  check (document_role in (
    'primary', 'question_paper', 'marking_scheme', 'solution',
    'supplement', 'presentation'
  ));

-- Add the collection for existing schools without creating sample schools or resources.
insert into public.learn_collections (
  school_id, slug, title, description, collection_type, icon_key,
  sort_order, is_system, is_active, is_coming_soon, created_by
)
select
  s.id,
  'presentation-slides',
  'Presentations',
  'Slide decks exported as PDF for in-app reading.',
  'general',
  'books',
  50,
  true,
  true,
  false,
  null
from public.schools s
where not exists (
  select 1
  from public.learn_collections c
  where c.school_id = s.id
    and c.slug = 'presentation-slides'
);

-- Ensure new schools also receive the Presentations collection.
do $presentation_seed$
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
    and p.proname = 'schoolflow_seed_default_learn_collections';

  if v_def is null then
    raise exception 'Could not locate schoolflow_seed_default_learn_collections.';
  end if;

  v_old := '  return query' || pg_catalog.chr(10) ||
           '  select *' || pg_catalog.chr(10) ||
           '  from public.learn_collections c';
  v_new := '  insert into public.learn_collections (' ||
           'school_id, slug, title, description, collection_type, icon_key, sort_order, is_system, is_active, is_coming_soon, created_by' ||
           ') values (' ||
           'p_school_id, ''presentation-slides'', ''Presentations'', ''Slide decks exported as PDF for in-app reading.'', ''general'', ''books'', 50, true, true, false, auth.uid()' ||
           ') on conflict (school_id, slug) do nothing;' || pg_catalog.chr(10) ||
           v_old;

  if pg_catalog.strpos(v_def, v_old) = 0 then
    raise exception 'Could not safely add Presentations to the default collection seed.';
  end if;

  v_def := pg_catalog.replace(v_def, v_old, v_new);
  execute v_def;
end
$presentation_seed$;

commit;

notify pgrst, 'reload schema';
