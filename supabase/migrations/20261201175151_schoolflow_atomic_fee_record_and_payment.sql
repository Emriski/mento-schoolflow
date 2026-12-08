create or replace function public.schoolflow_save_fee_record(
  p_student_id uuid,
  p_academic_year text,
  p_term text,
  p_amount_due numeric,
  p_amount_paid_now numeric default 0,
  p_payment_method text default 'other',
  p_reference text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, private, pg_temp
as $function$
declare
  v_school_id uuid;
  v_fee_record_id uuid;
  v_payment_id uuid;
  v_existing_paid numeric(14,2);
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  v_school_id := public.schoolflow_my_school_id();
  if v_school_id is null or public.schoolflow_my_role() <> 'admin' then
    raise exception 'Only the school administrator can manage fee records';
  end if;
  if p_student_id is null or not exists (
    select 1 from public.students s where s.id=p_student_id and s.school_id=v_school_id
  ) then raise exception 'Choose a student in your school'; end if;
  if coalesce(trim(p_academic_year),'') = '' or length(trim(p_academic_year)) > 20 then
    raise exception 'Enter a valid academic year';
  end if;
  if p_term not in ('First Term','Second Term','Third Term') then raise exception 'Choose a valid term'; end if;
  if p_amount_due is null or p_amount_due <= 0 then raise exception 'Total fees due must be greater than zero'; end if;
  if p_amount_paid_now is null or p_amount_paid_now < 0 then raise exception 'New payment cannot be negative'; end if;
  if p_payment_method not in ('cash','bank_transfer','pos','online','cheque','other') then raise exception 'Choose a valid payment method'; end if;

  select id, coalesce(amount_paid,0)
    into v_fee_record_id, v_existing_paid
  from public.school_fee_records
  where school_id=v_school_id
    and student_id=p_student_id
    and lower(academic_year)=lower(trim(p_academic_year))
    and lower(term)=lower(p_term)
  for update;

  if v_fee_record_id is null then
    insert into public.school_fee_records
      (school_id,student_id,academic_year,term,amount_due,amount_paid,note,recorded_by,updated_at)
    values
      (v_school_id,p_student_id,trim(p_academic_year),p_term,p_amount_due,0,nullif(trim(p_note),''),auth.uid(),now())
    returning id into v_fee_record_id;
    v_existing_paid := 0;
  else
    if v_existing_paid + p_amount_paid_now > p_amount_due then
      raise exception 'The new total fee cannot be lower than the amount already paid plus this payment';
    end if;
    update public.school_fee_records
       set amount_due=p_amount_due,
           note=nullif(trim(p_note),''),
           recorded_by=auth.uid(),
           updated_at=now()
     where id=v_fee_record_id;
  end if;

  if v_existing_paid + p_amount_paid_now > p_amount_due then
    raise exception 'Payment exceeds the outstanding fee balance';
  end if;

  if p_amount_paid_now > 0 then
    v_payment_id := private.schoolflow_record_fee_payment(
      v_fee_record_id,p_amount_paid_now,p_payment_method,
      nullif(trim(p_reference),''),nullif(trim(p_note),''),now()
    );
  end if;

  return jsonb_build_object(
    'fee_record_id',v_fee_record_id,
    'payment_id',v_payment_id,
    'amount_paid_now',p_amount_paid_now
  );
end;
$function$;

revoke all on function public.schoolflow_save_fee_record(uuid,text,text,numeric,numeric,text,text,text) from public;
revoke all on function public.schoolflow_save_fee_record(uuid,text,text,numeric,numeric,text,text,text) from anon;
grant execute on function public.schoolflow_save_fee_record(uuid,text,text,numeric,numeric,text,text,text) to authenticated;
