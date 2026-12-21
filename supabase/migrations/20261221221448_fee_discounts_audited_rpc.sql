-- Audited, multi-school-safe fee discounts, waivers and scholarships.
-- Uses a private SECURITY DEFINER implementation with an empty search_path.
BEGIN;

CREATE TABLE IF NOT EXISTS public.school_fee_discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  fee_record_id uuid NOT NULL REFERENCES public.school_fee_records(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.students(id) ON DELETE CASCADE,
  discount_type text NOT NULL CHECK (
    discount_type IN ('scholarship', 'fee_waiver', 'sibling_discount', 'staff_concession', 'bursary', 'custom')
  ),
  calc_mode text NOT NULL DEFAULT 'fixed' CHECK (calc_mode IN ('fixed', 'percent')),
  discount_value numeric(14,2) NOT NULL CHECK (discount_value > 0),
  discount_amount numeric(14,2) NOT NULL CHECK (discount_amount > 0),
  previous_amount_due numeric(14,2) NOT NULL CHECK (previous_amount_due >= 0),
  new_amount_due numeric(14,2) NOT NULL CHECK (new_amount_due >= 0),
  reason text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 5 AND 240),
  applied_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  applied_by_name text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_school_fee_discounts_school_created
  ON public.school_fee_discounts (school_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_school_fee_discounts_fee_record
  ON public.school_fee_discounts (fee_record_id, created_at DESC);

ALTER TABLE public.school_fee_discounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS school_fee_discounts_read ON public.school_fee_discounts;
DROP POLICY IF EXISTS school_fee_discounts_read_authorized ON public.school_fee_discounts;
CREATE POLICY school_fee_discounts_read_authorized
  ON public.school_fee_discounts
  FOR SELECT TO authenticated
  USING (
    private.schoolflow_current_user_subscription_access_allowed(school_id)
    AND (
      private.schoolflow_has_school_role(school_id, ARRAY['admin', 'head_teacher']::text[])
      OR EXISTS (
        SELECT 1
        FROM public.school_finance_permissions fp
        WHERE fp.school_id = school_fee_discounts.school_id
          AND fp.user_id = (SELECT auth.uid())
          AND fp.permission_key IN ('finance.fees.view', 'finance.fees.record')
          AND fp.revoked_at IS NULL
      )
      OR public.schoolflow_parent_linked_student(student_id, school_id)
    )
  );

REVOKE ALL ON public.school_fee_discounts FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.school_fee_discounts TO authenticated;

CREATE OR REPLACE FUNCTION private.schoolflow_apply_fee_discount_impl(
  p_fee_record_id uuid,
  p_discount_type text,
  p_calc_mode text,
  p_discount_value numeric,
  p_reason text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
  v_uid uuid := (SELECT auth.uid());
  v_school_id uuid;
  v_role text;
  v_allowed boolean := false;
  v_actor_name text;
  v_record public.school_fee_records%ROWTYPE;
  v_type text := lower(btrim(coalesce(p_discount_type, 'scholarship')));
  v_mode text := lower(btrim(coalesce(p_calc_mode, 'fixed')));
  v_reason text := btrim(coalesce(p_reason, ''));
  v_due numeric(14,2);
  v_paid numeric(14,2);
  v_balance numeric(14,2);
  v_deduction numeric(14,2);
  v_new_due numeric(14,2);
  v_new_balance numeric(14,2);
  v_new_status text;
  v_note_tag text;
  v_updated_note text;
  v_discount_id uuid;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;

  v_school_id := public.schoolflow_my_school_id();
  v_role := public.schoolflow_my_role();

  IF v_school_id IS NULL THEN
    RAISE EXCEPTION 'No active school workspace found' USING ERRCODE = '42501';
  END IF;

  IF NOT private.schoolflow_current_user_subscription_access_allowed(v_school_id) THEN
    RAISE EXCEPTION 'School subscription access is required' USING ERRCODE = '42501';
  END IF;

  v_allowed :=
    private.schoolflow_has_school_role(v_school_id, ARRAY['admin', 'head_teacher']::text[])
    OR EXISTS (
      SELECT 1
      FROM public.school_finance_permissions fp
      WHERE fp.school_id = v_school_id
        AND fp.user_id = v_uid
        AND fp.permission_key = 'finance.fees.record'
        AND fp.revoked_at IS NULL
    );

  IF NOT v_allowed THEN
    RAISE EXCEPTION 'Only school administrators, head teachers, or authorized finance staff can apply fee waivers or scholarships'
      USING ERRCODE = '42501';
  END IF;

  IF v_type NOT IN ('scholarship', 'fee_waiver', 'sibling_discount', 'staff_concession', 'bursary', 'custom') THEN
    RAISE EXCEPTION 'Invalid discount type' USING ERRCODE = '22023';
  END IF;
  IF v_mode NOT IN ('fixed', 'percent') THEN
    RAISE EXCEPTION 'Discount mode must be fixed or percent' USING ERRCODE = '22023';
  END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 240 THEN
    RAISE EXCEPTION 'Enter an approval reason between 5 and 240 characters' USING ERRCODE = '22023';
  END IF;
  IF p_discount_value IS NULL OR p_discount_value <= 0 THEN
    RAISE EXCEPTION 'Discount value must be greater than zero' USING ERRCODE = '22023';
  END IF;
  IF v_mode = 'percent' AND p_discount_value > 100 THEN
    RAISE EXCEPTION 'Percentage discount cannot exceed 100%%' USING ERRCODE = '22023';
  END IF;

  SELECT fr.*
    INTO v_record
  FROM public.school_fee_records fr
  JOIN public.students st
    ON st.id = fr.student_id
   AND st.school_id = fr.school_id
  WHERE fr.id = p_fee_record_id
    AND fr.school_id = v_school_id
  FOR UPDATE OF fr;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Fee record not found in your school' USING ERRCODE = 'P0002';
  END IF;

  v_due := round(greatest(0, coalesce(v_record.amount_due, 0)), 2);
  v_paid := round(greatest(0, coalesce(v_record.amount_paid, 0)), 2);
  v_balance := round(greatest(0, v_due - v_paid), 2);

  IF v_balance <= 0 THEN
    RAISE EXCEPTION 'This fee record is already settled in full' USING ERRCODE = '22023';
  END IF;

  v_deduction := CASE
    WHEN v_mode = 'percent' THEN round((v_balance * p_discount_value) / 100.0, 2)
    ELSE round(p_discount_value, 2)
  END;

  IF v_deduction <= 0 OR v_deduction > v_balance THEN
    RAISE EXCEPTION 'Discount amount cannot exceed the remaining outstanding balance' USING ERRCODE = '22023';
  END IF;

  v_new_due := round(greatest(v_paid, v_due - v_deduction), 2);
  v_new_balance := round(greatest(0, v_new_due - v_paid), 2);
  v_new_status := CASE
    WHEN v_new_balance <= 0 THEN 'paid'
    WHEN v_paid > 0 THEN 'part_payment'
    ELSE 'unpaid'
  END;

  SELECT coalesce(
    nullif(btrim(p.full_name), ''),
    nullif(btrim(u.raw_user_meta_data ->> 'full_name'), ''),
    'Staff'
  )
  INTO v_actor_name
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE u.id = v_uid;

  v_note_tag := '[' || initcap(replace(v_type, '_', ' ')) ||
    CASE WHEN v_mode = 'percent' THEN ' (' || p_discount_value::text || '%)' ELSE '' END ||
    ': -' || v_deduction::text || ' — ' || v_reason || ']';
  v_updated_note := left(
    CASE
      WHEN nullif(btrim(coalesce(v_record.note, '')), '') IS NULL THEN v_note_tag
      ELSE btrim(v_record.note) || ' ' || v_note_tag
    END,
    240
  );

  UPDATE public.school_fee_records
     SET amount_due = v_new_due,
         payment_status = v_new_status,
         note = v_updated_note,
         recorded_by = v_uid,
         updated_at = now()
   WHERE id = v_record.id
     AND school_id = v_school_id;

  INSERT INTO public.school_fee_discounts (
    school_id, fee_record_id, student_id, discount_type, calc_mode,
    discount_value, discount_amount, previous_amount_due, new_amount_due,
    reason, applied_by, applied_by_name
  )
  VALUES (
    v_school_id, v_record.id, v_record.student_id, v_type, v_mode,
    round(p_discount_value, 2), v_deduction, v_due, v_new_due,
    v_reason, v_uid, coalesce(v_actor_name, 'Staff')
  )
  RETURNING id INTO v_discount_id;

  BEGIN
    INSERT INTO public.school_finance_audit_log
      (school_id, actor_id, entity_type, entity_id, action, summary, metadata)
    VALUES (
      v_school_id,
      v_uid,
      'fee_record',
      v_record.id,
      'fee_discount_applied',
      initcap(replace(v_type, '_', ' ')) || ' of ' || v_deduction::text || ' applied — ' || v_reason,
      jsonb_build_object(
        'discount_id', v_discount_id,
        'student_id', v_record.student_id,
        'discount_type', v_type,
        'calc_mode', v_mode,
        'discount_value', p_discount_value,
        'discount_amount', v_deduction,
        'previous_amount_due', v_due,
        'new_amount_due', v_new_due,
        'reason', v_reason
      )
    );
  EXCEPTION
    WHEN undefined_table OR undefined_column THEN NULL;
  END;

  RETURN jsonb_build_object(
    'discount_id', v_discount_id,
    'fee_record_id', v_record.id,
    'student_id', v_record.student_id,
    'discount_type', v_type,
    'calc_mode', v_mode,
    'discount_value', round(p_discount_value, 2),
    'discount_amount', v_deduction,
    'previous_amount_due', v_due,
    'new_amount_due', v_new_due,
    'new_balance', v_new_balance,
    'new_payment_status', v_new_status,
    'reason', v_reason,
    'applied_by', v_uid,
    'applied_by_name', coalesce(v_actor_name, 'Staff')
  );
END;
$function$;

REVOKE ALL ON FUNCTION private.schoolflow_apply_fee_discount_impl(uuid, text, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.schoolflow_apply_fee_discount_impl(uuid, text, text, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.schoolflow_apply_fee_discount(
  p_fee_record_id uuid,
  p_discount_type text,
  p_calc_mode text,
  p_discount_value numeric,
  p_reason text
)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path = ''
AS $function$
  SELECT private.schoolflow_apply_fee_discount_impl($1, $2, $3, $4, $5);
$function$;

REVOKE ALL ON FUNCTION public.schoolflow_apply_fee_discount(uuid, text, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.schoolflow_apply_fee_discount(uuid, text, text, numeric, text) TO authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
