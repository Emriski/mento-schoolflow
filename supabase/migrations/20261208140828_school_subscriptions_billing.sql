-- SchoolFlow Subscription & Billing Foundation
-- Plans:
--   trial   : 14-day free trial (0-day grace period; access locks immediately after day 14)
--   monthly : ₦10,000 / month (30 days + 5-day grace period after expiry)
--   annual  : ₦70,000 / year  (365 days + 10-day grace period after expiry)
-- PCI-DSS note: No raw card numbers, CVVs, or full card expiry details are ever stored.

CREATE TABLE IF NOT EXISTS public.school_subscriptions (
  school_id uuid PRIMARY KEY REFERENCES public.schools(id) ON DELETE CASCADE,
  plan_code text NOT NULL DEFAULT 'trial' CHECK (plan_code IN ('trial', 'monthly', 'annual')),
  status text NOT NULL DEFAULT 'trialing' CHECK (status IN ('trialing', 'active', 'grace_period', 'locked')),
  trial_started_at timestamptz NOT NULL DEFAULT now(),
  trial_ends_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  current_period_start timestamptz,
  current_period_end timestamptz,
  grace_days integer NOT NULL DEFAULT 0 CHECK (grace_days IN (0, 5, 10)),
  last_payment_method text CHECK (last_payment_method IN ('card', 'bank_transfer')),
  last_payment_reference text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.school_subscription_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  school_id uuid NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  plan_code text NOT NULL CHECK (plan_code IN ('monthly', 'annual')),
  amount_ngn integer NOT NULL CHECK (amount_ngn IN (10000, 70000)),
  payment_method text NOT NULL CHECK (payment_method IN ('card', 'bank_transfer')),
  provider text NOT NULL DEFAULT 'manual_transfer',
  reference text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  payer_name text,
  payer_bank text,
  transfer_date date,
  notes text,
  submitted_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_school_sub_payments_school_created
  ON public.school_subscription_payments (school_id, created_at DESC);

ALTER TABLE public.school_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.school_subscription_payments ENABLE ROW LEVEL SECURITY;

-- Supabase projects may have different default privileges, especially when
-- staging was bootstrapped from a baseline. Grant only the operations needed
-- by signed-in school users; server-side billing uses the service role.
GRANT USAGE ON SCHEMA public TO authenticated, service_role;
GRANT SELECT ON public.school_subscriptions TO authenticated;
GRANT SELECT, INSERT ON public.school_subscription_payments TO authenticated;
GRANT ALL PRIVILEGES ON public.school_subscriptions, public.school_subscription_payments
  TO service_role;

-- Staff belonging to a school can read their own school's subscription status.
DROP POLICY IF EXISTS "school_subscriptions_staff_select" ON public.school_subscriptions;
CREATE POLICY "school_subscriptions_staff_select"
  ON public.school_subscriptions
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.school_id = school_subscriptions.school_id
        AND p.role IN ('admin', 'head_teacher', 'teacher')
    )
  );

-- School admins can view their own school's payment submissions and receipts.
DROP POLICY IF EXISTS "school_sub_payments_admin_select" ON public.school_subscription_payments;
CREATE POLICY "school_sub_payments_admin_select"
  ON public.school_subscription_payments
  FOR SELECT
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.school_id = school_subscription_payments.school_id
        AND p.role = 'admin'
    )
  );

-- School admins can submit a PENDING bank transfer record for their own school (never self-verified).
DROP POLICY IF EXISTS "school_sub_payments_admin_insert_pending" ON public.school_subscription_payments;
CREATE POLICY "school_sub_payments_admin_insert_pending"
  ON public.school_subscription_payments
  FOR INSERT
  WITH CHECK (
    status = 'pending'
    AND payment_method = 'bank_transfer'
    AND submitted_by = auth.uid()
    AND verified_by IS NULL
    AND verified_at IS NULL
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.school_id = school_subscription_payments.school_id
        AND p.role = 'admin'
    )
  );

-- Automatically provision a 14-day free trial whenever a new school is created.
CREATE OR REPLACE FUNCTION public.schoolflow_init_school_trial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.school_subscriptions (
    school_id,
    plan_code,
    status,
    trial_started_at,
    trial_ends_at,
    grace_days
  )
  VALUES (
    NEW.id,
    'trial',
    'trialing',
    COALESCE(NEW.created_at, now()),
    COALESCE(NEW.created_at, now()) + interval '14 days',
    0
  )
  ON CONFLICT (school_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_schoolflow_init_school_trial ON public.schools;
CREATE TRIGGER trg_schoolflow_init_school_trial
  AFTER INSERT ON public.schools
  FOR EACH ROW
  EXECUTE FUNCTION public.schoolflow_init_school_trial();

-- Safe backfill for existing schools: grant a fresh 14-day trial window from migration time
-- so active pilot schools are never locked out abruptly on deployment.
INSERT INTO public.school_subscriptions (
  school_id,
  plan_code,
  status,
  trial_started_at,
  trial_ends_at,
  grace_days
)
SELECT
  s.id,
  'trial',
  'trialing',
  now(),
  now() + interval '14 days',
  0
FROM public.schools s
ON CONFLICT (school_id) DO NOTHING;

-- Atomically verify a bank transfer and activate the matching subscription.
-- This function is callable only by the server's Supabase service role.
CREATE OR REPLACE FUNCTION public.schoolflow_approve_bank_transfer(
  p_reference text,
  p_verified_by uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  payment_row public.school_subscription_payments%ROWTYPE;
  subscription_row public.school_subscriptions%ROWTYPE;
  period_days integer;
  grace_period_days integer;
  expected_amount integer;
  period_start timestamptz := now();
BEGIN
  SELECT *
    INTO payment_row
    FROM public.school_subscription_payments
   WHERE reference = p_reference
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bank transfer reference not found';
  END IF;

  IF payment_row.status <> 'pending' THEN
    RAISE EXCEPTION 'Bank transfer is not pending';
  END IF;

  IF payment_row.payment_method <> 'bank_transfer'
     OR payment_row.provider <> 'manual_transfer' THEN
    RAISE EXCEPTION 'Reference is not a bank transfer';
  END IF;

  IF payment_row.plan_code = 'monthly' THEN
    period_days := 30;
    grace_period_days := 5;
    expected_amount := 10000;
  ELSIF payment_row.plan_code = 'annual' THEN
    period_days := 365;
    grace_period_days := 10;
    expected_amount := 70000;
  ELSE
    RAISE EXCEPTION 'Invalid plan or amount on bank transfer';
  END IF;

  IF payment_row.amount_ngn <> expected_amount THEN
    RAISE EXCEPTION 'Invalid plan or amount on bank transfer';
  END IF;

  UPDATE public.school_subscription_payments
     SET status = 'verified',
         verified_by = p_verified_by,
         verified_at = period_start
   WHERE id = payment_row.id
     AND status = 'pending'
  RETURNING * INTO payment_row;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Bank transfer is no longer pending';
  END IF;

  INSERT INTO public.school_subscriptions (
    school_id,
    plan_code,
    status,
    current_period_start,
    current_period_end,
    grace_days,
    last_payment_method,
    last_payment_reference,
    updated_at
  )
  VALUES (
    payment_row.school_id,
    payment_row.plan_code,
    'active',
    period_start,
    period_start + make_interval(days => period_days),
    grace_period_days,
    'bank_transfer',
    payment_row.reference,
    period_start
  )
  ON CONFLICT (school_id) DO UPDATE
    SET plan_code = EXCLUDED.plan_code,
        status = 'active',
        current_period_start = EXCLUDED.current_period_start,
        current_period_end = EXCLUDED.current_period_end,
        grace_days = EXCLUDED.grace_days,
        last_payment_method = EXCLUDED.last_payment_method,
        last_payment_reference = EXCLUDED.last_payment_reference,
        updated_at = EXCLUDED.updated_at
  RETURNING * INTO subscription_row;

  RETURN jsonb_build_object(
    'payment', to_jsonb(payment_row),
    'subscription', to_jsonb(subscription_row)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.schoolflow_approve_bank_transfer(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.schoolflow_approve_bank_transfer(text, uuid)
  TO service_role;
