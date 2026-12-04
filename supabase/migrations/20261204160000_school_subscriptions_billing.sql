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
