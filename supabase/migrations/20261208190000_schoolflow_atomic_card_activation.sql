-- Atomically activate a verified Paystack card payment and persist its payment row.
create or replace function private.schoolflow_activate_card_payment(
  p_school_id uuid,
  p_reference text,
  p_verified_by uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = 'public','private','pg_temp'
as $function$
declare
  v_payment public.school_subscription_payments%rowtype;
  v_subscription public.school_subscriptions%rowtype;
  v_days integer;
  v_grace integer;
  v_amount integer;
  v_start timestamptz := now();
begin
  if coalesce(auth.role(),'') <> 'service_role' then
    raise exception 'Service role is required to activate card payments';
  end if;
  if p_school_id is null or length(trim(coalesce(p_reference,''))) < 8 then
    raise exception 'A valid school and payment reference are required';
  end if;

  select * into v_payment
  from public.school_subscription_payments
  where school_id=p_school_id and reference=p_reference
  for update;
  if not found then raise exception 'Registered SchoolFlow payment reference not found'; end if;
  if v_payment.payment_method <> 'card' or v_payment.provider <> 'paystack' then
    raise exception 'Reference is not a registered Paystack card payment';
  end if;

  if v_payment.plan_code='monthly' then
    v_days:=30; v_grace:=5; v_amount:=10000;
  elsif v_payment.plan_code='annual' then
    v_days:=365; v_grace:=10; v_amount:=70000;
  else
    raise exception 'Invalid paid plan on card payment';
  end if;
  if v_payment.amount_ngn <> v_amount then
    raise exception 'Registered payment amount does not match its plan';
  end if;

  select * into v_subscription
  from public.school_subscriptions
  where school_id=p_school_id
  for update;

  if found and v_subscription.last_payment_reference=p_reference then
    update public.school_subscription_payments
      set status='verified',
          verified_at=coalesce(verified_at,v_start),
          verified_by=coalesce(p_verified_by,verified_by)
      where id=v_payment.id
      returning * into v_payment;
    return jsonb_build_object(
      'payment',to_jsonb(v_payment),
      'subscription',to_jsonb(v_subscription),
      'already_activated',true
    );
  end if;

  if v_payment.status='verified' then
    raise exception 'Payment was already marked verified but is not the current activated subscription reference';
  end if;
  if v_payment.status <> 'pending' then
    raise exception 'Card payment is not pending';
  end if;

  update public.school_subscription_payments
    set status='verified',verified_by=coalesce(p_verified_by,verified_by),verified_at=v_start
    where id=v_payment.id and status='pending'
    returning * into v_payment;
  if not found then raise exception 'Card payment is no longer pending'; end if;

  insert into public.school_subscriptions
    (school_id,plan_code,status,current_period_start,current_period_end,grace_days,
     last_payment_method,last_payment_reference,updated_at)
  values
    (p_school_id,v_payment.plan_code,'active',v_start,v_start+make_interval(days=>v_days),
     v_grace,'card',p_reference,v_start)
  on conflict (school_id) do update set
    plan_code=excluded.plan_code,
    status='active',
    current_period_start=excluded.current_period_start,
    current_period_end=excluded.current_period_end,
    grace_days=excluded.grace_days,
    last_payment_method='card',
    last_payment_reference=p_reference,
    updated_at=v_start
  returning * into v_subscription;

  return jsonb_build_object(
    'payment',to_jsonb(v_payment),
    'subscription',to_jsonb(v_subscription),
    'already_activated',false
  );
end;
$function$;

revoke all on function private.schoolflow_activate_card_payment(uuid,text,uuid) from public;
revoke execute on function private.schoolflow_activate_card_payment(uuid,text,uuid) from anon,authenticated;
grant usage on schema private to service_role;
grant execute on function private.schoolflow_activate_card_payment(uuid,text,uuid) to service_role;

create or replace function public.schoolflow_activate_card_payment(
  p_school_id uuid,p_reference text,p_verified_by uuid default null
)
returns jsonb
language sql
security invoker
set search_path = 'public','private','pg_temp'
as $function$
  select private.schoolflow_activate_card_payment($1,$2,$3);
$function$;
revoke all on function public.schoolflow_activate_card_payment(uuid,text,uuid) from public;
revoke execute on function public.schoolflow_activate_card_payment(uuid,text,uuid) from anon,authenticated;
grant execute on function public.schoolflow_activate_card_payment(uuid,text,uuid) to service_role;
