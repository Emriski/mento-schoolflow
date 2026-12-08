-- Tighten the trial trigger function so it cannot be invoked as a public RPC.
REVOKE ALL ON FUNCTION public.schoolflow_init_school_trial() FROM PUBLIC, anon, authenticated;

-- Avoid per-row auth function evaluation in the new billing RLS policies.
DROP POLICY IF EXISTS "school_subscriptions_staff_select" ON public.school_subscriptions;
CREATE POLICY "school_subscriptions_staff_select" ON public.school_subscriptions FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.school_id = school_subscriptions.school_id AND p.role IN ('admin', 'head_teacher', 'teacher'))
);
DROP POLICY IF EXISTS "school_sub_payments_admin_select" ON public.school_subscription_payments;
CREATE POLICY "school_sub_payments_admin_select" ON public.school_subscription_payments FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.school_id = school_subscription_payments.school_id AND p.role = 'admin')
);
DROP POLICY IF EXISTS "school_sub_payments_admin_insert_pending" ON public.school_subscription_payments;
CREATE POLICY "school_sub_payments_admin_insert_pending" ON public.school_subscription_payments FOR INSERT WITH CHECK (
  status = 'pending' AND payment_method = 'bank_transfer' AND submitted_by = (SELECT auth.uid()) AND verified_by IS NULL AND verified_at IS NULL
  AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.school_id = school_subscription_payments.school_id AND p.role = 'admin')
);