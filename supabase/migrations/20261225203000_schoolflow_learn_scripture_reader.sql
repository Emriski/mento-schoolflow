-- Enable the built-in Scripture Library reader for existing and new schools.
-- Scripture content is fetched from free, attributed public sources; no copyrighted
-- translations or sample school data are inserted into the database.

begin;

update public.learn_collections
set is_coming_soon = false, updated_at = pg_catalog.now()
where slug = 'scripture-library'
  and collection_type = 'scripture'
  and is_coming_soon = true;

do $scripture_seed$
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

  v_old := $old$'scripture-library',\s*'Scripture Library',\s*'Structured religious studies and school-provided reference texts\.',\s*'scripture',\s*'scroll',\s*40,\s*true,\s*true,\s*true,\s*auth.uid\(\)$old$;
  v_new := $new$'scripture-library', 'Scripture Library', 'Structured religious studies and school-provided reference texts.', 'scripture', 'scroll', 40, true, true, false, auth.uid()$new$;

  v_def := pg_catalog.regexp_replace(v_def, v_old, v_new);
  if v_def ~ v_old then
    raise exception 'Could not safely enable the Scripture Library default seed.';
  end if;

  execute v_def;
end
$scripture_seed$;

commit;

notify pgrst, 'reload schema';
