-- SchoolFlow Radio — Private Voice Message Storage Bucket, Upload Intents & Retention Schema
-- Mirrors SchoolFlow Learn's hardened upload-intent pattern:
--   Object path format: {school_id}/{channel_id}/{message_id}.{ext}
--   Direct arbitrary uploads are DENIED by storage.objects RLS; only server-issued upload intents succeed.
--   Live WebRTC conversations are NEVER recorded by default; this bucket stores only explicit voice messages,
--   school-wide broadcast clips, and automatic PTT-burst fallback clips.

BEGIN;

-- 1. Private audio storage bucket (5 MB ceiling, strict audio MIME allowlist)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'schoolflow-radio-audio',
  'schoolflow-radio-audio',
  false,
  5242880,
  ARRAY['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg']
)
ON CONFLICT (id) DO UPDATE
SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg'];

-- 2. Upload intents table (short-lived 5-minute server-issued authorization tokens)
CREATE TABLE IF NOT EXISTS public.radio_upload_intents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES public.radio_channels(id) ON DELETE CASCADE,
  uploader_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  message_kind text NOT NULL DEFAULT 'voice_note' CHECK (message_kind IN ('voice_note', 'broadcast_clip', 'ptt_burst')),
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg')),
  max_size_bytes integer NOT NULL DEFAULT 5242880 CHECK (max_size_bytes > 0 AND max_size_bytes <= 5242880),
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '5 minutes'),
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_radio_upload_intents_lookup
  ON public.radio_upload_intents (storage_path, uploader_user_id, expires_at DESC);

-- 3. Recorded voice messages & broadcast/burst clips
CREATE TABLE IF NOT EXISTS public.radio_voice_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  channel_id uuid NOT NULL REFERENCES public.radio_channels(id) ON DELETE CASCADE,
  sender_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  sender_name text NOT NULL,
  sender_role text NOT NULL,
  message_kind text NOT NULL DEFAULT 'voice_note' CHECK (message_kind IN ('voice_note', 'broadcast_clip', 'ptt_burst')),
  storage_bucket text NOT NULL DEFAULT 'schoolflow-radio-audio',
  storage_path text NOT NULL UNIQUE,
  mime_type text NOT NULL CHECK (mime_type IN ('audio/webm', 'audio/ogg', 'audio/mp4', 'audio/mpeg')),
  file_size_bytes integer NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 5242880),
  duration_ms integer NOT NULL CHECK (duration_ms > 0 AND duration_ms <= 120000),
  is_emergency boolean NOT NULL DEFAULT false,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '30 days'),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_radio_voice_messages_channel_recent
  ON public.radio_voice_messages (channel_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_radio_voice_messages_school_expiry
  ON public.radio_voice_messages (school_id, expires_at ASC);

-- 4. Voice message listened receipts
CREATE TABLE IF NOT EXISTS public.radio_voice_message_reads (
  message_id uuid NOT NULL REFERENCES public.radio_voice_messages(id) ON DELETE CASCADE,
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  listened_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_radio_voice_message_reads_user
  ON public.radio_voice_message_reads (user_id, school_id, listened_at DESC);

-- 5. Storage path & upload-intent verification helpers
CREATE OR REPLACE FUNCTION private.schoolflow_radio_path_school_id(p_object_name text)
RETURNS uuid
LANGUAGE plpgsql
IMMUTABLE
SET search_path = ''
AS $$
DECLARE
  v_first text := pg_catalog.split_part(coalesce(p_object_name, ''), '/', 1);
BEGIN
  IF v_first ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' THEN
    RETURN v_first::uuid;
  END IF;
  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION private.schoolflow_radio_upload_intent_authorized(p_object_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.radio_upload_intents i
    WHERE i.storage_path = p_object_name
      AND i.uploader_user_id = (SELECT auth.uid())
      AND i.consumed_at IS NULL
      AND i.expires_at > now()
      AND i.school_id = private.schoolflow_radio_path_school_id(p_object_name)
      AND private.schoolflow_can_transmit_radio_channel(i.channel_id, (SELECT auth.uid()))
      AND private.schoolflow_subscription_access_allowed(i.school_id)
  );
$$;

REVOKE ALL ON FUNCTION private.schoolflow_radio_path_school_id(text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.schoolflow_radio_upload_intent_authorized(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_radio_path_school_id(text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.schoolflow_radio_upload_intent_authorized(text) TO authenticated, service_role;

-- 6. Enable RLS & strict policies on voice message tables
ALTER TABLE public.radio_upload_intents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radio_voice_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.radio_voice_message_reads ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS radio_upload_intents_own_select ON public.radio_upload_intents;
CREATE POLICY radio_upload_intents_own_select ON public.radio_upload_intents
  FOR SELECT TO authenticated
  USING (
    uploader_user_id = (SELECT auth.uid())
    AND private.schoolflow_is_radio_staff(school_id)
  );

DROP POLICY IF EXISTS radio_upload_intents_own_insert ON public.radio_upload_intents;
CREATE POLICY radio_upload_intents_own_insert ON public.radio_upload_intents
  FOR INSERT TO authenticated
  WITH CHECK (
    uploader_user_id = (SELECT auth.uid())
    AND private.schoolflow_can_transmit_radio_channel(channel_id)
    AND private.schoolflow_subscription_access_allowed(school_id)
  );

DROP POLICY IF EXISTS radio_upload_intents_own_update ON public.radio_upload_intents;
CREATE POLICY radio_upload_intents_own_update ON public.radio_upload_intents
  FOR UPDATE TO authenticated
  USING (uploader_user_id = (SELECT auth.uid()) AND private.schoolflow_is_radio_staff(school_id))
  WITH CHECK (uploader_user_id = (SELECT auth.uid()) AND private.schoolflow_is_radio_staff(school_id));

DROP POLICY IF EXISTS radio_voice_messages_select_authorized ON public.radio_voice_messages;
CREATE POLICY radio_voice_messages_select_authorized ON public.radio_voice_messages
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_can_access_radio_channel(channel_id)
    AND expires_at > now()
  );

DROP POLICY IF EXISTS radio_voice_messages_insert_authorized ON public.radio_voice_messages;
CREATE POLICY radio_voice_messages_insert_authorized ON public.radio_voice_messages
  FOR INSERT TO authenticated
  WITH CHECK (
    sender_user_id = (SELECT auth.uid())
    AND private.schoolflow_can_transmit_radio_channel(channel_id)
    AND private.schoolflow_subscription_access_allowed(school_id)
    AND (
      is_emergency = false
      OR private.schoolflow_is_radio_leadership(school_id)
    )
  );

DROP POLICY IF EXISTS radio_voice_messages_delete_authorized ON public.radio_voice_messages;
CREATE POLICY radio_voice_messages_delete_authorized ON public.radio_voice_messages
  FOR DELETE TO authenticated
  USING (
    private.schoolflow_is_radio_staff(school_id)
    AND (
      sender_user_id = (SELECT auth.uid())
      OR private.schoolflow_is_radio_leadership(school_id)
    )
  );

DROP POLICY IF EXISTS radio_voice_message_reads_own ON public.radio_voice_message_reads;
CREATE POLICY radio_voice_message_reads_own ON public.radio_voice_message_reads
  FOR ALL TO authenticated
  USING (
    user_id = (SELECT auth.uid())
    AND private.schoolflow_is_radio_staff(school_id)
  )
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND private.schoolflow_is_radio_staff(school_id)
    AND EXISTS (
      SELECT 1
      FROM public.radio_voice_messages vm
      WHERE vm.id = radio_voice_message_reads.message_id
        AND vm.school_id = radio_voice_message_reads.school_id
        AND private.schoolflow_can_access_radio_channel(vm.channel_id)
    )
  );

REVOKE ALL ON public.radio_upload_intents FROM PUBLIC, anon;
REVOKE ALL ON public.radio_voice_messages FROM PUBLIC, anon;
REVOKE ALL ON public.radio_voice_message_reads FROM PUBLIC, anon;

GRANT SELECT, INSERT, UPDATE ON public.radio_upload_intents TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.radio_voice_messages TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.radio_voice_message_reads TO authenticated;
GRANT ALL ON public.radio_upload_intents, public.radio_voice_messages, public.radio_voice_message_reads TO service_role;

-- 7. Hardened storage.objects policies for schoolflow-radio-audio
DROP POLICY IF EXISTS schoolflow_radio_storage_select_authorized ON storage.objects;
CREATE POLICY schoolflow_radio_storage_select_authorized
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'schoolflow-radio-audio'
    AND private.schoolflow_radio_path_school_id(name) IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.radio_voice_messages vm
      WHERE vm.school_id = private.schoolflow_radio_path_school_id(name)
        AND vm.storage_bucket = 'schoolflow-radio-audio'
        AND vm.storage_path = storage.objects.name
        AND vm.expires_at > now()
        AND private.schoolflow_can_access_radio_channel(vm.channel_id)
    )
  );

DROP POLICY IF EXISTS schoolflow_radio_storage_insert_authorized ON storage.objects;
CREATE POLICY schoolflow_radio_storage_insert_authorized
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'schoolflow-radio-audio'
    AND private.schoolflow_radio_path_school_id(name) IS NOT NULL
    AND private.schoolflow_radio_upload_intent_authorized(name)
  );

DROP POLICY IF EXISTS schoolflow_radio_storage_delete_authorized ON storage.objects;
CREATE POLICY schoolflow_radio_storage_delete_authorized
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'schoolflow-radio-audio'
    AND private.schoolflow_radio_path_school_id(name) IS NOT NULL
    AND (
      private.schoolflow_is_radio_leadership(private.schoolflow_radio_path_school_id(name))
      OR EXISTS (
        SELECT 1
        FROM public.radio_voice_messages vm
        WHERE vm.school_id = private.schoolflow_radio_path_school_id(name)
          AND vm.storage_path = storage.objects.name
          AND vm.sender_user_id = (SELECT auth.uid())
      )
    )
  );

-- 8. Add radio_voice_messages to supabase_realtime publication
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'radio_voice_messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.radio_voice_messages;
  END IF;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';
