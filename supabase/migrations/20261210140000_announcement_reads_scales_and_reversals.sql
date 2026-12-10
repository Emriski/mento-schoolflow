-- Additive Migration: Announcement Read Acknowledgements, School Grading Scales, and Atomic Fee Payment Reversals
-- Zero destructive changes. Preserves all existing data, accounts, and RLS policies.

-- 1. Announcement Read Acknowledgements
create table if not exists public.announcement_reads (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  announcement_id uuid not null references public.school_announcements(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  reader_name text,
  reader_role text,
  read_at timestamptz not null default now(),
  constraint announcement_reads_unique unique (announcement_id, user_id)
);

create index if not exists idx_announcement_reads_school_ann
  on public.announcement_reads (school_id, announcement_id);

alter table public.announcement_reads enable row level security;

drop policy if exists "school_members_read_announcement_reads" on public.announcement_reads;
create policy "school_members_read_announcement_reads"
  on public.announcement_reads
  for select
  to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = announcement_reads.school_id
        and p.role in ('admin', 'head_teacher')
    )
  );

drop policy if exists "school_members_insert_own_announcement_read" on public.announcement_reads;
create policy "school_members_insert_own_announcement_read"
  on public.announcement_reads
  for insert
  to authenticated
  with check (
    user_id = auth.uid()
    and (
      exists (
        select 1 from public.profiles p
        where p.id = auth.uid() and p.school_id = announcement_reads.school_id
      )
      or exists (
        select 1 from public.student_guardians sg
        where sg.guardian_user_id = auth.uid() and sg.school_id = announcement_reads.school_id
      )
    )
  );

grant select, insert on public.announcement_reads to authenticated;

-- 2. School-Configurable Grading Scales (A-F or WAEC A1-F9)
create table if not exists public.school_grading_scales (
  id uuid primary key default gen_random_uuid(),
  school_id uuid not null references public.schools(id) on delete cascade,
  scale_name text not null default 'Nigerian Standard (A-F)',
  bands_json jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  constraint school_grading_scales_school_unique unique (school_id)
);

alter table public.school_grading_scales enable row level security;

drop policy if exists "school_members_read_grading_scales" on public.school_grading_scales;
create policy "school_members_read_grading_scales"
  on public.school_grading_scales
  for select
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.school_id = school_grading_scales.school_id
    )
    or exists (
      select 1 from public.student_guardians sg
      where sg.guardian_user_id = auth.uid() and sg.school_id = school_grading_scales.school_id
    )
  );

drop policy if exists "school_admins_manage_grading_scales" on public.school_grading_scales;
create policy "school_admins_manage_grading_scales"
  on public.school_grading_scales
  for all
  to authenticated
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = school_grading_scales.school_id
        and p.role in ('admin', 'head_teacher')
    )
  )
  with check (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid()
        and p.school_id = school_grading_scales.school_id
        and p.role in ('admin', 'head_teacher')
    )
  );

grant select, insert, update, delete on public.school_grading_scales to authenticated;

-- 3. Immutable Fee Payment Reversal Columns + Admin-Only Atomic Reversal RPC
alter table if exists public.school_fee_payments
  add column if not exists is_reversed boolean not null default false,
  add column if not exists reversed_at timestamptz,
  add column if not exists reversed_by uuid references auth.users(id) on delete set null,
  add column if not exists reversal_reason text;

create or replace function public.schoolflow_reverse_fee_payment(
  p_payment_id uuid,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $function$
declare
  v_school_id uuid;
  v_role text;
  v_reason text;
  v_payment record;
  v_record record;
  v_new_paid numeric(14,2);
  v_new_status text;
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  v_school_id := public.schoolflow_my_school_id();
  v_role := public.schoolflow_my_role();

  if v_school_id is null or v_role <> 'admin' then
    raise exception 'Only the School Administrator can reverse recorded fee payments';
  end if;

  v_reason := trim(coalesce(p_reason, ''));
  if length(v_reason) < 10 or length(v_reason) > 300 then
    raise exception 'Provide a clear audit reason (10 to 300 characters) for this payment reversal';
  end if;

  select *
    into v_payment
  from public.school_fee_payments
  where id = p_payment_id
    and school_id = v_school_id
  for update;

  if not found then
    raise exception 'Fee payment record not found in your school';
  end if;

  if coalesce(v_payment.is_reversed, false) then
    raise exception 'This fee payment has already been reversed';
  end if;

  select *
    into v_record
  from public.school_fee_records
  where id = v_payment.fee_record_id
    and school_id = v_school_id
  for update;

  if not found then
    raise exception 'Linked fee bill record not found';
  end if;

  v_new_paid := greatest(0, coalesce(v_record.amount_paid, 0) - coalesce(v_payment.amount, 0));
  v_new_status := case
    when v_new_paid <= 0 then 'unpaid'
    when v_new_paid >= coalesce(v_record.amount_due, 0) then 'paid'
    else 'part_payment'
  end;

  update public.school_fee_payments
     set is_reversed = true,
         reversed_at = now(),
         reversed_by = auth.uid(),
         reversal_reason = v_reason
   where id = v_payment.id;

  update public.school_fee_records
     set amount_paid = v_new_paid,
         payment_status = v_new_status,
         updated_at = now()
   where id = v_record.id;

  -- Record immutable entry in finance audit log when available
  begin
    insert into public.school_finance_audit_log
      (school_id, actor_id, entity_type, entity_id, action, summary, metadata)
    values (
      v_school_id,
      auth.uid(),
      'fee_payment',
      v_payment.id,
      'payment_reversed',
      'Reversed fee payment of ' || coalesce(v_payment.amount, 0)::text || ' — Reason: ' || v_reason,
      jsonb_build_object(
        'fee_record_id', v_record.id,
        'student_id', v_record.student_id,
        'amount_reversed', v_payment.amount,
        'previous_amount_paid', v_record.amount_paid,
        'new_amount_paid', v_new_paid,
        'payment_method', v_payment.payment_method,
        'reference', v_payment.reference,
        'reason', v_reason
      )
    );
  exception when undefined_table or undefined_column then
    null;
  end;

  return jsonb_build_object(
    'payment_id', v_payment.id,
    'fee_record_id', v_record.id,
    'amount_reversed', v_payment.amount,
    'new_amount_paid', v_new_paid,
    'new_payment_status', v_new_status,
    'reversed_at', now(),
    'reversal_reason', v_reason
  );
end;
$function$;

revoke all on function public.schoolflow_reverse_fee_payment(uuid, text) from public;
revoke all on function public.schoolflow_reverse_fee_payment(uuid, text) from anon;
grant execute on function public.schoolflow_reverse_fee_payment(uuid, text) to authenticated;
