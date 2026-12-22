-- Activation codes also serve as secure recovery codes for existing student accounts.
BEGIN;

CREATE OR REPLACE FUNCTION public.student_activation_issue_code(
  p_school_id uuid,
  p_student_id uuid,
  p_method text,
  p_guardian_user_id uuid,
  p_created_by uuid,
  p_token_hash text,
  p_expires_at timestamptz
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $function$
DECLARE
  v_code_id uuid;
  v_link_status text;
  v_link_user_id uuid;
  v_membership_role text;
  v_membership_status text;
BEGIN
  IF p_method NOT IN ('school_managed','guardian_assisted') THEN
    RAISE EXCEPTION 'Invalid activation method';
  END IF;

  IF p_expires_at <= now() OR p_expires_at > now() + interval '24 hours' THEN
    RAISE EXCEPTION 'Activation expiry must be within 24 hours';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = p_student_id
      AND s.school_id = p_school_id
      AND s.active = true
      AND s.admission_status = 'admitted'
      AND nullif(btrim(s.student_code), '') IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'Student is not eligible for account activation';
  END IF;

  SELECT l.user_id, l.status
  INTO v_link_user_id, v_link_status
  FROM public.student_user_links l
  WHERE l.school_id = p_school_id AND l.student_id = p_student_id;

  IF v_link_status IS NOT NULL THEN
    IF v_link_status <> 'active' THEN
      RAISE EXCEPTION 'Student account link is not active';
    END IF;

    SELECT sm.role_key, sm.status
    INTO v_membership_role, v_membership_status
    FROM public.school_memberships sm
    WHERE sm.school_id = p_school_id AND sm.user_id = v_link_user_id;

    IF v_membership_role <> 'student' OR v_membership_status <> 'active' THEN
      RAISE EXCEPTION 'Student account membership is not active';
    END IF;
  END IF;

  IF p_method = 'guardian_assisted' THEN
    IF p_guardian_user_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.student_guardians g
      WHERE g.school_id = p_school_id
        AND g.student_id = p_student_id
        AND g.guardian_user_id = p_guardian_user_id
    ) THEN
      RAISE EXCEPTION 'Verified guardian relationship required';
    END IF;
  ELSIF p_guardian_user_id IS NOT NULL THEN
    RAISE EXCEPTION 'School-managed activation cannot be tied to a guardian account';
  END IF;

  UPDATE private.student_activation_codes
  SET status = 'revoked',
      revoked_at = now(),
      processing_token = NULL,
      processing_at = NULL
  WHERE school_id = p_school_id
    AND student_id = p_student_id
    AND status = 'processing'
    AND processing_at < now() - interval '10 minutes';

  UPDATE private.student_activation_codes
  SET status = 'revoked', revoked_at = now()
  WHERE school_id = p_school_id
    AND student_id = p_student_id
    AND status = 'issued';

  DELETE FROM private.student_activation_codes
  WHERE created_at < now() - interval '90 days'
    AND status IN ('consumed','revoked');

  INSERT INTO private.student_activation_codes (
    school_id, student_id, token_hash, method,
    guardian_user_id, created_by, expires_at
  )
  VALUES (
    p_school_id, p_student_id, p_token_hash, p_method,
    p_guardian_user_id, p_created_by, p_expires_at
  )
  RETURNING id INTO v_code_id;

  RETURN jsonb_build_object('code_id', v_code_id, 'expires_at', p_expires_at);
END;
$function$;

COMMIT;
