-- Atomic public admission submission. Service-role-only because the form is anonymous.
create or replace function public.schoolflow_submit_public_admission(
  p_school_id uuid,
  p_class_id uuid,
  p_full_name text,
  p_date_of_birth date,
  p_student_code text,
  p_guardian_name text,
  p_guardian_phone text,
  p_guardian_email text default null
)
returns table(student_id uuid, student_code text, class_name text, school_name text)
language plpgsql
security definer
set search_path = 'public','pg_temp'
as $function$
declare
  v_school_name text;
  v_class_name text;
  v_student_id uuid;
begin
  if p_school_id is null or p_class_id is null then
    raise exception 'A valid school and class are required';
  end if;
  if length(trim(coalesce(p_full_name,''))) < 2 then
    raise exception 'Student name is required';
  end if;
  if length(trim(coalesce(p_guardian_name,''))) < 2
     or length(regexp_replace(coalesce(p_guardian_phone,''),'\D','','g')) < 7 then
    raise exception 'Valid parent or guardian details are required';
  end if;
  if length(trim(coalesce(p_student_code,''))) < 6 then
    raise exception 'Invalid admission reference';
  end if;

  select s.name,c.name into v_school_name,v_class_name
  from public.schools s
  join public.classes c on c.school_id=s.id
  where s.id=p_school_id and c.id=p_class_id
  limit 1;
  if v_school_name is null or v_class_name is null then
    raise exception 'Selected class does not belong to this school';
  end if;

  insert into public.students
    (school_id,class_id,full_name,student_code,active,admission_status)
  values
    (p_school_id,p_class_id,trim(p_full_name),p_student_code,false,'pending')
  returning id into v_student_id;

  insert into public.student_guardians
    (school_id,student_id,date_of_birth,guardian_name,guardian_phone,guardian_email)
  values
    (p_school_id,v_student_id,p_date_of_birth,trim(p_guardian_name),
     trim(p_guardian_phone),nullif(lower(trim(coalesce(p_guardian_email,''))), ''));

  return query select v_student_id,p_student_code,v_class_name,v_school_name;
end;
$function$;

revoke all on function public.schoolflow_submit_public_admission(uuid,uuid,text,date,text,text,text,text) from public;
revoke execute on function public.schoolflow_submit_public_admission(uuid,uuid,text,date,text,text,text,text) from anon,authenticated;
grant execute on function public.schoolflow_submit_public_admission(uuid,uuid,text,date,text,text,text,text) to service_role;
