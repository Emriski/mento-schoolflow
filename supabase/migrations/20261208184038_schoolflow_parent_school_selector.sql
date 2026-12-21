create or replace function public.schoolflow_my_parent_schools()
returns table(school_id uuid, school_name text, student_count bigint)
language sql
stable
security definer
set search_path = 'public','pg_temp'
as $function$
  select g.school_id,s.name,count(distinct g.student_id)::bigint
  from public.student_guardians g
  join public.schools s on s.id=g.school_id
  where (select auth.uid()) is not null
    and g.guardian_user_id=(select auth.uid())
  group by g.school_id,s.name
  order by s.name;
$function$;
revoke all on function public.schoolflow_my_parent_schools() from public;
revoke execute on function public.schoolflow_my_parent_schools() from anon;
grant execute on function public.schoolflow_my_parent_schools() to authenticated;
