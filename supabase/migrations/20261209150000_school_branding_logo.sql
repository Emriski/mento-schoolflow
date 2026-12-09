-- SchoolFlow School Branding Crest / Logo (Zero-Cost Cross-Portal Sync)
-- Stores an optional compact base64 PNG/JPEG/WebP crest per school so Staff Portal,
-- Parent Portal, Public Admissions, Report Cards, and Fee Receipts display the same school logo.

ALTER TABLE public.schools
  ADD COLUMN IF NOT EXISTS logo_data_url text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'schools_logo_data_url_check'
      AND conrelid = 'public.schools'::regclass
  ) THEN
    ALTER TABLE public.schools
      ADD CONSTRAINT schools_logo_data_url_check
      CHECK (
        logo_data_url IS NULL
        OR (
          char_length(logo_data_url) <= 220000
          AND logo_data_url ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'
        )
      );
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.schoolflow_update_school_logo(
  p_school_id uuid,
  p_logo_data_url text
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_allowed boolean := false;
  v_clean text := NULLIF(btrim(COALESCE(p_logo_data_url, '')), '');
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = v_uid
      AND p.school_id = p_school_id
      AND p.role IN ('admin', 'head_teacher')
  ) OR EXISTS (
    SELECT 1
    FROM public.school_memberships m
    WHERE m.user_id = v_uid
      AND m.school_id = p_school_id
      AND m.role IN ('admin', 'head_teacher')
      AND COALESCE(m.active, true) = true
  )
  INTO v_allowed;

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Only school admins or head teachers can update the school logo.';
  END IF;

  IF v_clean IS NOT NULL THEN
    IF char_length(v_clean) > 220000
       OR v_clean !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' THEN
      RAISE EXCEPTION 'Logo must be a valid PNG, JPEG, or WebP image under 220 KB.';
    END IF;
  END IF;

  UPDATE public.schools
  SET logo_data_url = v_clean
  WHERE id = p_school_id;

  RETURN v_clean;
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_update_school_logo(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.schoolflow_update_school_logo(uuid, text) TO authenticated;
