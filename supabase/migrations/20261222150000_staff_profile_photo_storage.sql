BEGIN;

CREATE TABLE IF NOT EXISTS public.staff_profile_photos (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  object_path text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, school_id),
  CONSTRAINT staff_profile_photos_object_path_matches_owner
    CHECK (object_path = user_id::text || '/' || school_id::text || '/avatar')
);

ALTER TABLE public.staff_profile_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_profile_photos FROM anon, PUBLIC;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_profile_photos TO authenticated;

DROP POLICY IF EXISTS staff_profile_photos_select_own ON public.staff_profile_photos;
DROP POLICY IF EXISTS staff_profile_photos_insert_own ON public.staff_profile_photos;
DROP POLICY IF EXISTS staff_profile_photos_update_own ON public.staff_profile_photos;
DROP POLICY IF EXISTS staff_profile_photos_delete_own ON public.staff_profile_photos;

CREATE POLICY staff_profile_photos_select_own ON public.staff_profile_photos
FOR SELECT TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher','teacher']::text[])
  AND private.schoolflow_current_user_subscription_access_allowed(school_id)
);

CREATE POLICY staff_profile_photos_insert_own ON public.staff_profile_photos
FOR INSERT TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher','teacher']::text[])
  AND private.schoolflow_current_user_subscription_access_allowed(school_id)
);

CREATE POLICY staff_profile_photos_update_own ON public.staff_profile_photos
FOR UPDATE TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher','teacher']::text[])
  AND private.schoolflow_current_user_subscription_access_allowed(school_id)
)
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher','teacher']::text[])
  AND private.schoolflow_current_user_subscription_access_allowed(school_id)
);

CREATE POLICY staff_profile_photos_delete_own ON public.staff_profile_photos
FOR DELETE TO authenticated
USING (
  user_id = (SELECT auth.uid())
  AND private.schoolflow_announcement_has_role(school_id, ARRAY['admin','head_teacher','teacher']::text[])
  AND private.schoolflow_current_user_subscription_access_allowed(school_id)
);

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('staff-profile-photos', 'staff-profile-photos', false, 2097152,
        ARRAY['image/png','image/jpeg','image/webp'])
ON CONFLICT (id) DO UPDATE
SET public = false, file_size_limit = 2097152,
    allowed_mime_types = ARRAY['image/png','image/jpeg','image/webp'];

DROP POLICY IF EXISTS staff_profile_photos_storage_select_own ON storage.objects;
DROP POLICY IF EXISTS staff_profile_photos_storage_insert_own ON storage.objects;
DROP POLICY IF EXISTS staff_profile_photos_storage_update_own ON storage.objects;
DROP POLICY IF EXISTS staff_profile_photos_storage_delete_own ON storage.objects;

CREATE POLICY staff_profile_photos_storage_select_own ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'staff-profile-photos'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND private.schoolflow_announcement_has_role(((storage.foldername(name))[2])::uuid, ARRAY['admin','head_teacher','teacher']::text[])
  AND private.schoolflow_current_user_subscription_access_allowed(((storage.foldername(name))[2])::uuid)
);

CREATE POLICY staff_profile_photos_storage_insert_own ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'staff-profile-photos'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND private.schoolflow_announcement_has_role(((storage.foldername(name))[2])::uuid, ARRAY['admin','head_teacher','teacher']::text[])
  AND private.schoolflow_current_user_subscription_access_allowed(((storage.foldername(name))[2])::uuid)
);

CREATE POLICY staff_profile_photos_storage_update_own ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'staff-profile-photos'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND private.schoolflow_announcement_has_role(((storage.foldername(name))[2])::uuid, ARRAY['admin','head_teacher','teacher']::text[])
  AND private.schoolflow_current_user_subscription_access_allowed(((storage.foldername(name))[2])::uuid)
)
WITH CHECK (
  bucket_id = 'staff-profile-photos'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND private.schoolflow_announcement_has_role(((storage.foldername(name))[2])::uuid, ARRAY['admin','head_teacher','teacher']::text[])
  AND private.schoolflow_current_user_subscription_access_allowed(((storage.foldername(name))[2])::uuid)
);

CREATE POLICY staff_profile_photos_storage_delete_own ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'staff-profile-photos'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND private.schoolflow_announcement_has_role(((storage.foldername(name))[2])::uuid, ARRAY['admin','head_teacher','teacher']::text[])
  AND private.schoolflow_current_user_subscription_access_allowed(((storage.foldername(name))[2])::uuid)
);

COMMIT;
NOTIFY pgrst, 'reload schema';
