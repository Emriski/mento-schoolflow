-- ============================================================================
-- SchoolFlow Phase 0 — Financial Integrity, Audit & Currency Hardening
-- ============================================================================
-- Additive, transaction-safe migration for Staging validation before Production.
--
-- What this migration does:
--   1. Protects public.school_fee_records.amount_paid with a BEFORE UPDATE
--      trigger so authenticated clients cannot mutate paid balances outside
--      private.schoolflow_record_fee_payment / private.schoolflow_reverse_fee_payment.
--   2. Removes direct client INSERT policies on school_fee_payments and
--      school_salary_payments so all receipts flow through the atomic RPCs.
--   3. Removes unconstrained client UPDATE on school_salary_records and adds
--      a validated RPC (schoolflow_update_salary_record) that blocks lowering
--      net_amount below posted disbursements and records an audit entry.
--   4. Enforces separation of duties in private.schoolflow_transition_expense
--      (expense requester cannot approve or mark paid unless school owner).
--   5. Adds AFTER INSERT audit triggers on school_income_records,
--      school_expenses, school_salary_records, and school_finance_permissions.
--   6. Adds schoolflow_my_school_currency() RPC so both Staff and Parent
--      portals can safely read the school's configured currency code & symbol.
-- ============================================================================

begin;

-- 1. Update private fee payment RPCs to set transaction-local guard flag
create or replace function private.schoolflow_record_fee_payment(
  p_fee_record_id uuid, p_amount numeric, p_payment_method text default 'other',
  p_reference text default null, p_note text default null, p_paid_at timestamptz default now()
) returns uuid
language plpgsql security definer set search_path = public, private, pg_temp
as $$
declare
  v_school_id uuid;
  v_payment_id uuid;
  v_due numeric(14,2);
  v_paid numeric(14,2);
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment amount must be greater than zero'; end if;

  select school_id, amount_due, amount_paid
    into v_school_id, v_due, v_paid
  from public.school_fee_records
  where id = p_fee_record_id
  for update;

  if not found then raise exception 'Fee record not found'; end if;
  if v_school_id <> public.schoolflow_my_school_id()
     or not private.schoolflow_has_finance_permission(v_school_id, 'finance.fees.record') then
    raise exception 'Not authorized to record this fee payment';
  end if;
  if coalesce(v_paid, 0) + p_amount > v_due then
    raise exception 'Payment exceeds the outstanding fee balance';
  end if;
  if p_payment_method not in ('cash','bank_transfer','pos','online','cheque','other') then
    raise exception 'Invalid payment method';
  end if;

  insert into public.school_fee_payments
    (school_id, fee_record_id, amount, paid_at, payment_method, reference, note, received_by)
  values
    (v_school_id, p_fee_record_id, p_amount, coalesce(p_paid_at, now()),
     p_payment_method, p_reference, p_note, auth.uid())
  returning id into v_payment_id;

  perform set_config('schoolflow.allow_amount_paid_update', 'on', true);

  update public.school_fee_records
    set amount_paid = coalesce(amount_paid, 0) + p_amount, updated_at = now()
  where id = p_fee_record_id;

  perform public.schoolflow_finance_audit(
    v_school_id, 'fee_payment.recorded', 'fee_payment', v_payment_id,
    jsonb_build_object(
      'fee_record_id', p_fee_record_id,
      'amount', p_amount,
      'method', p_payment_method,
      'reference', p_reference
    )
  );
  return v_payment_id;
end;
$$;

create or replace function private.schoolflow_reverse_fee_payment(
  p_payment_id uuid, p_reason text
) returns void
language plpgsql security definer set search_path = public, private, pg_temp
as $$
declare
  v_payment public.school_fee_payments%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'A clear reversal reason is required'; end if;

  select * into v_payment from public.school_fee_payments where id = p_payment_id;
  if not found then raise exception 'Payment not found'; end if;
  if v_payment.school_id <> public.schoolflow_my_school_id()
     or not private.schoolflow_has_finance_permission(v_payment.school_id, 'finance.fees.record') then
    raise exception 'Not authorized to reverse this payment';
  end if;

  perform 1 from public.school_fee_records
    where id = v_payment.fee_record_id and school_id = v_payment.school_id for update;
  if not found then raise exception 'Fee record not found'; end if;

  select * into v_payment from public.school_fee_payments
    where id = p_payment_id for update;
  if not found or v_payment.status <> 'posted' then
    raise exception 'Only posted payments can be reversed';
  end if;

  perform set_config('schoolflow.allow_amount_paid_update', 'on', true);

  update public.school_fee_records
    set amount_paid = greatest(0, coalesce(amount_paid, 0) - v_payment.amount), updated_at = now()
  where id = v_payment.fee_record_id and school_id = v_payment.school_id;

  update public.school_fee_payments
    set status = 'reversed', reversed_at = now(), reversed_by = auth.uid(), reversal_reason = trim(p_reason)
  where id = p_payment_id;

  perform public.schoolflow_finance_audit(
    v_payment.school_id, 'fee_payment.reversed', 'fee_payment', p_payment_id,
    jsonb_build_object('fee_record_id', v_payment.fee_record_id, 'amount', v_payment.amount),
    trim(p_reason)
  );
end;
$$;

-- 2. Trigger preventing direct client mutations of school_fee_records.amount_paid
create or replace function private.schoolflow_guard_fee_amount_paid()
returns trigger
language plpgsql
set search_path = public, private, pg_temp
as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null
       and coalesce(new.amount_paid, 0) <> 0
       and current_setting('schoolflow.allow_amount_paid_update', true) is distinct from 'on' then
      raise exception 'New fee obligations must start with 0 paid. Record payments through Finance Ledger.';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if new.amount_paid is distinct from old.amount_paid
       and auth.uid() is not null
       and current_setting('schoolflow.allow_amount_paid_update', true) is distinct from 'on' then
      raise exception 'Direct edits to amount_paid are disabled. Record or reverse payments through Finance Ledger.';
    end if;
    if new.amount_due < coalesce(new.amount_paid, 0) then
      raise exception 'Total fee due cannot be lower than the amount already paid.';
    end if;
    return new;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_school_fee_records_guard_amount_paid on public.school_fee_records;
create trigger trg_school_fee_records_guard_amount_paid
  before insert or update on public.school_fee_records
  for each row execute function private.schoolflow_guard_fee_amount_paid();

-- 3. Drop bypass INSERT policies on payment ledgers and unconstrained UPDATE on salary records
drop policy if exists finance_fee_payments_insert on public.school_fee_payments;
drop policy if exists finance_salary_payments_insert on public.school_salary_payments;
drop policy if exists finance_salary_records_update on public.school_salary_records;

-- 4. Controlled RPC for updating open salary records safely
create or replace function private.schoolflow_update_salary_record(
  p_salary_record_id uuid,
  p_gross_amount numeric,
  p_deductions numeric default 0,
  p_note text default null,
  p_reason text default null
) returns void
language plpgsql security definer set search_path = public, private, pg_temp
as $$
declare
  v_salary public.school_salary_records%rowtype;
  v_posted numeric(14,2);
  v_new_net numeric(14,2);
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_gross_amount is null or p_gross_amount < 0 or p_deductions is null or p_deductions < 0 then
    raise exception 'Gross salary and deductions must be zero or positive';
  end if;
  if p_deductions > p_gross_amount then
    raise exception 'Deductions cannot exceed gross salary';
  end if;

  select * into v_salary
  from public.school_salary_records
  where id = p_salary_record_id
  for update;

  if not found then raise exception 'Salary record not found'; end if;
  if v_salary.school_id <> public.schoolflow_my_school_id()
     or not private.schoolflow_has_finance_permission(v_salary.school_id, 'finance.payroll.manage') then
    raise exception 'Not authorized to update salary records';
  end if;
  if v_salary.status = 'void' then
    raise exception 'Void salary records cannot be edited';
  end if;

  v_new_net := round((p_gross_amount - p_deductions)::numeric, 2);
  select coalesce(sum(amount), 0) into v_posted
  from public.school_salary_payments
  where salary_record_id = p_salary_record_id and status = 'posted';

  if v_new_net < v_posted then
    raise exception 'Net salary cannot be lower than posted salary payments (% already paid)', v_posted;
  end if;

  update public.school_salary_records
    set gross_amount = p_gross_amount,
        deductions = p_deductions,
        note = p_note,
        status = case when v_posted >= v_new_net and v_new_net > 0 then 'paid' else 'open' end
  where id = p_salary_record_id;

  perform public.schoolflow_finance_audit(
    v_salary.school_id, 'salary_record.updated', 'salary_record', p_salary_record_id,
    jsonb_build_object(
      'old_gross', v_salary.gross_amount,
      'new_gross', p_gross_amount,
      'old_deductions', v_salary.deductions,
      'new_deductions', p_deductions,
      'new_net', v_new_net
    ),
    p_reason
  );
end;
$$;

revoke all on function private.schoolflow_update_salary_record(uuid, numeric, numeric, text, text) from public, anon, authenticated;
grant execute on function private.schoolflow_update_salary_record(uuid, numeric, numeric, text, text) to authenticated, service_role;

create or replace function public.schoolflow_update_salary_record(
  p_salary_record_id uuid,
  p_gross_amount numeric,
  p_deductions numeric default 0,
  p_note text default null,
  p_reason text default null
) returns void
language sql security invoker set search_path = public, private, pg_temp
as $$
  select private.schoolflow_update_salary_record($1, $2, $3, $4, $5);
$$;

revoke all on function public.schoolflow_update_salary_record(uuid, numeric, numeric, text, text) from public, anon;
grant execute on function public.schoolflow_update_salary_record(uuid, numeric, numeric, text, text) to authenticated, service_role;

-- 5. Enforce separation of duties in expense approval / mark_paid (school owner exempt)
create or replace function private.schoolflow_transition_expense(
  p_expense_id uuid, p_action text, p_reason text default null,
  p_payment_reference text default null
) returns void
language plpgsql security definer set search_path = public, private, pg_temp
as $$
declare
  v_expense public.school_expenses%rowtype;
  v_next text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  select * into v_expense from public.school_expenses where id = p_expense_id for update;
  if not found then raise exception 'Expense not found'; end if;
  if v_expense.school_id <> public.schoolflow_my_school_id() then raise exception 'Wrong school'; end if;

  if p_action = 'submit' then
    if v_expense.requested_by <> auth.uid() or v_expense.status <> 'draft' then
      raise exception 'Only the requester can submit a draft expense';
    end if;
    v_next := 'submitted';
  elsif p_action in ('approve','reject') then
    if not private.schoolflow_has_finance_permission(v_expense.school_id, 'finance.expenses.approve') then
      raise exception 'Not authorized to approve expenses';
    end if;
    if v_expense.requested_by = auth.uid()
       and not private.schoolflow_is_finance_owner(v_expense.school_id) then
      raise exception 'A different authorised approver must review your expense request';
    end if;
    if v_expense.status <> 'submitted' then raise exception 'Only submitted expenses can be reviewed'; end if;
    if p_action = 'approve' then
      v_next := 'approved';
    else
      if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'A rejection reason is required'; end if;
      v_next := 'rejected';
    end if;
  elsif p_action = 'mark_paid' then
    if not private.schoolflow_has_finance_permission(v_expense.school_id, 'finance.expenses.approve') then
      raise exception 'Not authorized to mark expenses paid';
    end if;
    if v_expense.requested_by = auth.uid()
       and not private.schoolflow_is_finance_owner(v_expense.school_id) then
      raise exception 'A different authorised approver must mark your expense as paid';
    end if;
    if v_expense.status <> 'approved' then raise exception 'Only approved expenses can be marked paid'; end if;
    v_next := 'paid';
  elsif p_action = 'void' then
    if not private.schoolflow_has_finance_permission(v_expense.school_id, 'finance.expenses.approve') then
      raise exception 'Not authorized to void expenses';
    end if;
    if v_expense.status not in ('draft','submitted','approved','rejected') then
      raise exception 'This expense cannot be voided';
    end if;
    if length(trim(coalesce(p_reason, ''))) < 5 then raise exception 'A void reason is required'; end if;
    v_next := 'void';
  else
    raise exception 'Unsupported expense action';
  end if;

  update public.school_expenses set
    status = v_next,
    approved_by = case when p_action = 'approve' then auth.uid() else approved_by end,
    approved_at = case when p_action = 'approve' then now() else approved_at end,
    rejection_reason = case when p_action = 'reject' then trim(p_reason) else rejection_reason end,
    paid_by = case when p_action = 'mark_paid' then auth.uid() else paid_by end,
    paid_at = case when p_action = 'mark_paid' then now() else paid_at end,
    payment_reference = case when p_action = 'mark_paid' then p_payment_reference else payment_reference end,
    updated_at = now()
  where id = p_expense_id;

  perform public.schoolflow_finance_audit(
    v_expense.school_id, 'expense.' || p_action, 'expense', p_expense_id,
    jsonb_build_object('from', v_expense.status, 'to', v_next, 'payment_reference', p_payment_reference),
    p_reason
  );
end;
$$;

-- 6. AFTER INSERT audit triggers for direct-insert finance tables
create or replace function private.schoolflow_audit_finance_insert()
returns trigger
language plpgsql security definer set search_path = public, private, pg_temp
as $$
begin
  if tg_table_name = 'school_income_records' then
    perform public.schoolflow_finance_audit(
      new.school_id, 'income.recorded', 'income', new.id,
      jsonb_build_object('category', new.category, 'amount', new.amount, 'reference', new.reference)
    );
  elsif tg_table_name = 'school_expenses' then
    perform public.schoolflow_finance_audit(
      new.school_id, 'expense.created', 'expense', new.id,
      jsonb_build_object('category', new.category, 'amount', new.amount, 'status', new.status)
    );
  elsif tg_table_name = 'school_salary_records' then
    perform public.schoolflow_finance_audit(
      new.school_id, 'salary_record.created', 'salary_record', new.id,
      jsonb_build_object('staff_user_id', new.staff_user_id, 'net_amount', new.net_amount, 'currency_code', new.currency_code)
    );
  elsif tg_table_name = 'school_finance_permissions' then
    perform public.schoolflow_finance_audit(
      new.school_id, 'permission.granted', 'finance_permission', new.id,
      jsonb_build_object('user_id', new.user_id, 'permission_key', new.permission_key)
    );
  end if;
  return new;
end;
$$;

drop trigger if exists trg_audit_school_income_insert on public.school_income_records;
create trigger trg_audit_school_income_insert
  after insert on public.school_income_records
  for each row execute function private.schoolflow_audit_finance_insert();

drop trigger if exists trg_audit_school_expenses_insert on public.school_expenses;
create trigger trg_audit_school_expenses_insert
  after insert on public.school_expenses
  for each row execute function private.schoolflow_audit_finance_insert();

drop trigger if exists trg_audit_school_salary_records_insert on public.school_salary_records;
create trigger trg_audit_school_salary_records_insert
  after insert on public.school_salary_records
  for each row execute function private.schoolflow_audit_finance_insert();

drop trigger if exists trg_audit_school_finance_permissions_insert on public.school_finance_permissions;
create trigger trg_audit_school_finance_permissions_insert
  after insert on public.school_finance_permissions
  for each row execute function private.schoolflow_audit_finance_insert();

-- 7. Narrow currency helper RPC accessible to authenticated staff and linked parents
create or replace function private.schoolflow_my_school_currency()
returns table (currency_code text, currency_symbol text)
language sql stable security definer set search_path = public, private, pg_temp
as $$
  with resolved_school as (
    select p.school_id
    from public.profiles p
    where p.id = auth.uid()
    union all
    select g.school_id
    from public.student_guardians g
    where g.guardian_user_id = auth.uid()
    limit 1
  )
  select
    coalesce(s.currency_code, 'NGN') as currency_code,
    coalesce(s.currency_symbol, '₦') as currency_symbol
  from resolved_school rs
  join public.schools s on s.id = rs.school_id
  limit 1;
$$;

revoke all on function private.schoolflow_my_school_currency() from public, anon, authenticated;
grant execute on function private.schoolflow_my_school_currency() to authenticated, service_role;

create or replace function public.schoolflow_my_school_currency()
returns table (currency_code text, currency_symbol text)
language sql stable security invoker set search_path = public, private, pg_temp
as $$
  select currency_code, currency_symbol from private.schoolflow_my_school_currency();
$$;

revoke all on function public.schoolflow_my_school_currency() from public, anon;
grant execute on function public.schoolflow_my_school_currency() to authenticated, service_role;

commit;

-- ============================================================================
-- ROLLBACK REFERENCE (do not execute unless reverting Phase 0 hardening)
-- ============================================================================
/*
begin;
drop trigger if exists trg_school_fee_records_guard_amount_paid on public.school_fee_records;
drop function if exists private.schoolflow_guard_fee_amount_paid();
drop trigger if exists trg_audit_school_income_insert on public.school_income_records;
drop trigger if exists trg_audit_school_expenses_insert on public.school_expenses;
drop trigger if exists trg_audit_school_salary_records_insert on public.school_salary_records;
drop trigger if exists trg_audit_school_finance_permissions_insert on public.school_finance_permissions;
drop function if exists private.schoolflow_audit_finance_insert();
drop function if exists public.schoolflow_update_salary_record(uuid, numeric, numeric, text, text);
drop function if exists private.schoolflow_update_salary_record(uuid, numeric, numeric, text, text);
drop function if exists public.schoolflow_my_school_currency();
drop function if exists private.schoolflow_my_school_currency();
commit;
*/
