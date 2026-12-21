-- Remove inherited broad table grants from authenticated clients.
BEGIN;
REVOKE ALL ON TABLE public.school_social_links FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.school_social_links TO authenticated;
COMMIT;
