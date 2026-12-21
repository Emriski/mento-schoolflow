-- All project SECURITY DEFINER functions use schema-qualified tables and helper calls.
-- Pin every such function to an empty search path to prevent object-shadowing attacks.
BEGIN;

DO $migration$
DECLARE
  function_row record;
BEGIN
  FOR function_row IN
    SELECT p.oid::regprocedure AS signature
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private')
      AND p.prosecdef
      AND p.prokind = 'f'
  LOOP
    EXECUTE format(
      'ALTER FUNCTION %s SET search_path = %L',
      function_row.signature,
      ''
    );
  END LOOP;
END;
$migration$;

COMMIT;
