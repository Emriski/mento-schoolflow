-- Permit explicitly authorised finance viewers to read school fee balances.
-- Fee record creation and modification remain under the existing administrator policy.
BEGIN;

DROP POLICY IF EXISTS finance_staff_read_school_fee_records
  ON public.school_fee_records;

CREATE POLICY finance_staff_read_school_fee_records
ON public.school_fee_records
FOR SELECT
TO authenticated
USING (
  private.schoolflow_has_finance_permission(school_id, 'finance.fees.view')
  OR private.schoolflow_has_finance_permission(school_id, 'finance.fees.record')
);

COMMIT;
