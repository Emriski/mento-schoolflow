-- Restore the atomic fee-record RPC used by the staff portal.
-- This SECURITY DEFINER entry point enforces workspace, role, subscription and payment checks itself.
CREATE OR REPLACE FUNCTION public.schoolflow_save_fee_record(
  p_student_id uuid,
  p_academic_year text,
  p_term text,
  p_amount_due numeric,
  p_amount_paid_now numeric DEFAULT 0,
  p_payment_method text DEFAULT 'other',
  p_reference text DEFAULT NULL,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_school_id uuid := public.schoolflow_my_school_id();
  v_user_id uuid := (SELECT auth.uid());
  v_role text := public.schoolflow_my_role();
  v_fee_record_id uuid;
  v_payment_id uuid;
  v_existing_paid numeric(14,2) := 0;
BEGIN
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  IF v_school_id IS NULL OR v_role <> 'admin' THEN
    RAISE EXCEPTION 'Only the school administrator can manage fee records' USING ERRCODE = '42501';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription access is required to manage fee records' USING ERRCODE = '42501';
  END IF;

  IF p_student_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.students s
    WHERE s.id = p_student_id AND s.school_id = v_school_id
  ) THEN
    RAISE EXCEPTION 'Choose a student in your school';
  END IF;

  IF coalesce(trim(p_academic_year), '') = '' OR length(trim(p_academic_year)) > 20 THEN
    RAISE EXCEPTION 'Enter a valid academic year';
  END IF;

  IF p_term NOT IN ('First Term', 'Second Term', 'Third Term') THEN
    RAISE EXCEPTION 'Choose a valid term';
  END IF;

  IF p_amount_due IS NULL OR p_amount_due <= 0 THEN
    RAISE EXCEPTION 'Total fees due must be greater than zero';
  END IF;

  IF p_amount_paid_now IS NULL OR p_amount_paid_now < 0 THEN
    RAISE EXCEPTION 'New payment cannot be negative';
  END IF;

  IF p_payment_method NOT IN ('cash', 'bank_transfer', 'pos', 'online', 'cheque', 'other') THEN
    RAISE EXCEPTION 'Choose a valid payment method';
  END IF;

  SELECT fr.id, coalesce(fr.amount_paid, 0)
    INTO v_fee_record_id, v_existing_paid
  FROM public.school_fee_records fr
  WHERE fr.school_id = v_school_id
    AND fr.student_id = p_student_id
    AND lower(fr.academic_year) = lower(trim(p_academic_year))
    AND lower(fr.term) = lower(p_term)
  FOR UPDATE;

  IF v_fee_record_id IS NULL THEN
    INSERT INTO public.school_fee_records
      (school_id, student_id, academic_year, term, amount_due, amount_paid, note, recorded_by, updated_at)
    VALUES
      (v_school_id, p_student_id, trim(p_academic_year), p_term, p_amount_due, 0,
       nullif(trim(p_note), ''), v_user_id, now())
    ON CONFLICT (student_id, academic_year, term) DO NOTHING
    RETURNING id INTO v_fee_record_id;

    IF v_fee_record_id IS NULL THEN
      SELECT fr.id, coalesce(fr.amount_paid, 0)
        INTO v_fee_record_id, v_existing_paid
      FROM public.school_fee_records fr
      WHERE fr.school_id = v_school_id
        AND fr.student_id = p_student_id
        AND lower(fr.academic_year) = lower(trim(p_academic_year))
        AND lower(fr.term) = lower(p_term)
      FOR UPDATE;
    ELSE
      v_existing_paid := 0;
    END IF;
  ELSE
    IF v_existing_paid + p_amount_paid_now > p_amount_due THEN
      RAISE EXCEPTION 'The new total fee cannot be lower than the amount already paid plus this payment';
    END IF;

    UPDATE public.school_fee_records
       SET amount_due = p_amount_due,
           note = nullif(trim(p_note), ''),
           recorded_by = v_user_id,
           updated_at = now()
     WHERE id = v_fee_record_id
       AND school_id = v_school_id;
  END IF;

  IF v_existing_paid + p_amount_paid_now > p_amount_due THEN
    RAISE EXCEPTION 'Payment exceeds the outstanding fee balance';
  END IF;

  IF p_amount_paid_now > 0 THEN
    v_payment_id := private.schoolflow_record_fee_payment(
      v_fee_record_id,
      p_amount_paid_now,
      p_payment_method,
      nullif(trim(p_reference), ''),
      nullif(trim(p_note), ''),
      now()
    );
  END IF;

  RETURN jsonb_build_object(
    'fee_record_id', v_fee_record_id,
    'payment_id', v_payment_id,
    'amount_paid_now', p_amount_paid_now
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.schoolflow_save_fee_record(uuid, text, text, numeric, numeric, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_save_fee_record(uuid, text, text, numeric, numeric, text, text, text) TO authenticated;
