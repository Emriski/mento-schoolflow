-- ============================================================================
-- SchoolFlow Phase 0 — Financial Reconciliation Audit & Safe Backfill Template
-- ============================================================================
-- PURPOSE:
--   1. Inspect discrepancies between public.school_fee_records.amount_paid
--      and posted public.school_fee_payments BEFORE enforcing the DB trigger
--      in 20261201100000_phase0_finance_hardening.sql.
--   2. Inspect salary record status vs posted school_salary_payments.
--   3. Identify any school_expenses rows categorised as 'Salaries' that may
--      overlap with school_salary_payments.
--
-- SAFETY:
--   - Queries 1–4 below are 100% READ-ONLY.
--   - Section 5 (idempotent legacy backfill) is COMMENTED OUT by default.
--     Review Bucket B & C rows with the school administrator before running
--     any backfill in Staging, then Production.
-- ============================================================================

-- 1. Summary by reconciliation bucket (Fee Records vs Posted Fee Payments)
with posted_fee_sums as (
  select
    fee_record_id,
    coalesce(sum(amount), 0)::numeric(14,2) as ledger_paid,
    count(*) as posted_receipt_count
  from public.school_fee_payments
  where status = 'posted'
  group by fee_record_id
),
classified as (
  select
    fr.id as fee_record_id,
    fr.school_id,
    s.name as school_name,
    st.full_name as student_name,
    fr.academic_year,
    fr.term,
    fr.amount_due,
    coalesce(fr.amount_paid, 0)::numeric(14,2) as record_paid,
    coalesce(p.ledger_paid, 0)::numeric(14,2) as ledger_paid,
    coalesce(p.posted_receipt_count, 0) as posted_receipt_count,
    (coalesce(fr.amount_paid, 0) - coalesce(p.ledger_paid, 0))::numeric(14,2) as delta,
    case
      when coalesce(fr.amount_paid, 0) = coalesce(p.ledger_paid, 0)
        then 'A_MATCHED'
      when coalesce(fr.amount_paid, 0) > 0 and coalesce(p.ledger_paid, 0) = 0
        then 'B_LEGACY_UNLEDGERED'
      when coalesce(fr.amount_paid, 0) > coalesce(p.ledger_paid, 0)
        then 'C_PARTIAL_DRIFT_RECORD_HIGHER'
      else 'D_ANOMALY_LEDGER_HIGHER'
    end as bucket
  from public.school_fee_records fr
  left join posted_fee_sums p on p.fee_record_id = fr.id
  left join public.schools s on s.id = fr.school_id
  left join public.students st on st.id = fr.student_id
)
select
  bucket,
  count(*) as record_count,
  sum(record_paid) as total_record_paid,
  sum(ledger_paid) as total_ledger_paid,
  sum(delta) as total_delta
from classified
group by bucket
order by bucket;

-- 2. Detailed list of non-matching fee records (Buckets B, C, D)
with posted_fee_sums as (
  select
    fee_record_id,
    coalesce(sum(amount), 0)::numeric(14,2) as ledger_paid,
    count(*) as posted_receipt_count
  from public.school_fee_payments
  where status = 'posted'
  group by fee_record_id
)
select
  s.name as school_name,
  st.full_name as student_name,
  fr.academic_year,
  fr.term,
  fr.id as fee_record_id,
  fr.amount_due,
  coalesce(fr.amount_paid, 0)::numeric(14,2) as record_paid,
  coalesce(p.ledger_paid, 0)::numeric(14,2) as ledger_paid,
  (coalesce(fr.amount_paid, 0) - coalesce(p.ledger_paid, 0))::numeric(14,2) as delta,
  fr.note,
  fr.recorded_by,
  fr.updated_at
from public.school_fee_records fr
left join posted_fee_sums p on p.fee_record_id = fr.id
left join public.schools s on s.id = fr.school_id
left join public.students st on st.id = fr.student_id
where coalesce(fr.amount_paid, 0) <> coalesce(p.ledger_paid, 0)
order by s.name, fr.academic_year desc, fr.term, st.full_name;

-- 3. Payroll status reconciliation check (Salary Records vs Posted Salary Payments)
with salary_sums as (
  select
    salary_record_id,
    coalesce(sum(amount), 0)::numeric(14,2) as posted_paid
  from public.school_salary_payments
  where status = 'posted'
  group by salary_record_id
)
select
  s.name as school_name,
  p.full_name as staff_name,
  sr.id as salary_record_id,
  sr.pay_period_start,
  sr.pay_period_end,
  sr.net_amount,
  coalesce(ss.posted_paid, 0)::numeric(14,2) as posted_paid,
  sr.status,
  case
    when sr.status = 'void' and coalesce(ss.posted_paid, 0) > 0 then 'VOID_WITH_POSTED_PAYMENTS'
    when sr.status <> 'void' and coalesce(ss.posted_paid, 0) > sr.net_amount then 'OVERPAID_AGAINST_NET'
    when sr.status = 'paid' and coalesce(ss.posted_paid, 0) < sr.net_amount then 'MARKED_PAID_UNDERPAID'
    when sr.status = 'open' and coalesce(ss.posted_paid, 0) >= sr.net_amount and sr.net_amount > 0 then 'OPEN_BUT_FULLY_PAID'
    else 'OK'
  end as check_result
from public.school_salary_records sr
left join salary_sums ss on ss.salary_record_id = sr.id
left join public.schools s on s.id = sr.school_id
left join public.profiles p on p.id = sr.staff_user_id
where
  (sr.status = 'void' and coalesce(ss.posted_paid, 0) > 0)
  or (sr.status <> 'void' and coalesce(ss.posted_paid, 0) > sr.net_amount)
  or (sr.status = 'paid' and coalesce(ss.posted_paid, 0) < sr.net_amount)
  or (sr.status = 'open' and coalesce(ss.posted_paid, 0) >= sr.net_amount and sr.net_amount > 0)
order by s.name, sr.pay_period_end desc;

-- 4. Check for legacy 'Salaries' rows in school_expenses (double-counting risk)
select
  s.name as school_name,
  e.id as expense_id,
  e.expense_date,
  e.category,
  e.description,
  e.amount,
  e.status,
  e.supplier
from public.school_expenses e
left join public.schools s on s.id = e.school_id
where lower(trim(e.category)) = 'salaries'
  and e.status <> 'void'
order by s.name, e.expense_date desc;

-- ============================================================================
-- 5. OPTIONAL IDEMPOTENT BACKFILL TEMPLATE (Buckets B & C ONLY)
-- ============================================================================
-- IMPORTANT:
--   - Do NOT uncomment or execute without reviewing Query 2 output first.
--   - Inserts reconciliation receipts directly into school_fee_payments ONLY
--     (never modifies school_fee_records.amount_paid, avoiding double-counting).
--   - Uses deterministic reference 'LEGACY-RECON-<fee_record_id>' so it is
--     safe against duplicate runs.
-- ============================================================================
/*
begin;

with posted_fee_sums as (
  select
    fee_record_id,
    coalesce(sum(amount), 0)::numeric(14,2) as ledger_paid
  from public.school_fee_payments
  where status = 'posted'
  group by fee_record_id
),
to_backfill as (
  select
    fr.id as fee_record_id,
    fr.school_id,
    (coalesce(fr.amount_paid, 0) - coalesce(p.ledger_paid, 0))::numeric(14,2) as delta,
    coalesce(fr.updated_at, fr.created_at, now()) as recon_paid_at,
    coalesce(
      fr.recorded_by,
      (select s.created_by from public.schools s where s.id = fr.school_id)
    ) as actor_id,
    'LEGACY-RECON-' || fr.id::text as recon_ref
  from public.school_fee_records fr
  left join posted_fee_sums p on p.fee_record_id = fr.id
  where coalesce(fr.amount_paid, 0) > coalesce(p.ledger_paid, 0)
    and not exists (
      select 1
      from public.school_fee_payments existing
      where existing.fee_record_id = fr.id
        and existing.reference = 'LEGACY-RECON-' || fr.id::text
    )
),
inserted as (
  insert into public.school_fee_payments (
    school_id,
    fee_record_id,
    amount,
    paid_at,
    payment_method,
    reference,
    note,
    received_by,
    status
  )
  select
    school_id,
    fee_record_id,
    delta,
    recon_paid_at,
    'other',
    recon_ref,
    'Opening reconciliation of pre-ledger school_fee_records.amount_paid',
    actor_id,
    'posted'
  from to_backfill
  where actor_id is not null and delta > 0
  returning id, school_id, fee_record_id, amount, reference
)
insert into public.school_finance_audit_log (
  school_id,
  actor_user_id,
  action,
  entity_type,
  entity_id,
  details,
  reason
)
select
  school_id,
  null,
  'fee_payment.reconciled_legacy',
  'fee_payment',
  id,
  jsonb_build_object('fee_record_id', fee_record_id, 'amount', amount, 'reference', reference),
  'Phase 0 opening reconciliation backfill'
from inserted;

commit;
*/
