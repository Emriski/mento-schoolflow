-- A fully approved scholarship or fee waiver may reduce the remaining fee balance to zero.
-- Keep amount_paid <= amount_due while allowing zero-balance records.
BEGIN;

ALTER TABLE public.school_fee_records
  DROP CONSTRAINT IF EXISTS school_fee_records_amount_due_check;

ALTER TABLE public.school_fee_records
  ADD CONSTRAINT school_fee_records_amount_due_nonnegative_check
  CHECK (amount_due >= 0) NOT VALID;

ALTER TABLE public.school_fee_records
  VALIDATE CONSTRAINT school_fee_records_amount_due_nonnegative_check;

NOTIFY pgrst, 'reload schema';
COMMIT;
