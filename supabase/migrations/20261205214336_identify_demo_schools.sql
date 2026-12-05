ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS is_demo boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.schools.is_demo IS
  'Marks a SchoolFlow school account as a demonstration/test account. Does not restrict access or alter school data.';

UPDATE public.schools
SET is_demo = true
WHERE id IN (
  '0a953bb3-72d7-45fd-8223-ea6b291e3cc9'::uuid,
  '71de42b0-c7af-4b84-b06a-e64512acc807'::uuid
);
