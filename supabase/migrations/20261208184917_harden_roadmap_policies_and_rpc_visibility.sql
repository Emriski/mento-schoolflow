-- Consolidate roadmap RLS read policies and keep SECURITY DEFINER internals out of exposed public schema.
drop policy if exists affective_staff_read on public.student_affective_ratings;
drop policy if exists affective_parent_read on public.student_affective_ratings;
create policy affective_read on public.student_affective_ratings for select to authenticated using (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
 or (private.schoolflow_has_school_role(school_id,array['teacher']) and exists (
  select 1 from public.students st join public.classes c on c.id=st.class_id and c.school_id=st.school_id
  where st.id=student_affective_ratings.student_id and st.school_id=student_affective_ratings.school_id and c.teacher_id=(select auth.uid())
 ))
 or exists (select 1 from public.student_guardians g where g.student_id=student_affective_ratings.student_id and g.school_id=student_affective_ratings.school_id and g.guardian_user_id=(select auth.uid()))
);
drop policy if exists fee_proofs_staff_read on public.student_fee_transfer_proofs;
drop policy if exists fee_proofs_parent_read on public.student_fee_transfer_proofs;
create policy fee_proofs_read on public.student_fee_transfer_proofs for select to authenticated using (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
 or exists (select 1 from public.student_guardians g where g.student_id=student_fee_transfer_proofs.student_id and g.school_id=student_fee_transfer_proofs.school_id and g.guardian_user_id=(select auth.uid()))
);
drop policy if exists timetable_staff_read on public.class_timetables;
drop policy if exists timetable_parent_read on public.class_timetables;
drop policy if exists timetable_staff_write on public.class_timetables;
create policy timetable_read on public.class_timetables for select to authenticated using (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher','teacher'])
 or exists (select 1 from public.student_guardians g join public.students st on st.id=g.student_id and st.school_id=g.school_id where g.guardian_user_id=(select auth.uid()) and g.school_id=class_timetables.school_id and st.class_id=class_timetables.class_id and st.active=true)
);
create policy timetable_insert on public.class_timetables for insert to authenticated with check (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
 or (private.schoolflow_has_school_role(school_id,array['teacher']) and exists(select 1 from public.classes c where c.id=class_timetables.class_id and c.school_id=class_timetables.school_id and c.teacher_id=(select auth.uid())))
);
create policy timetable_update on public.class_timetables for update to authenticated using (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
 or (private.schoolflow_has_school_role(school_id,array['teacher']) and exists(select 1 from public.classes c where c.id=class_timetables.class_id and c.school_id=class_timetables.school_id and c.teacher_id=(select auth.uid())))
) with check (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
 or (private.schoolflow_has_school_role(school_id,array['teacher']) and exists(select 1 from public.classes c where c.id=class_timetables.class_id and c.school_id=class_timetables.school_id and c.teacher_id=(select auth.uid())))
);
create policy timetable_delete on public.class_timetables for delete to authenticated using (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
 or (private.schoolflow_has_school_role(school_id,array['teacher']) and exists(select 1 from public.classes c where c.id=class_timetables.class_id and c.school_id=class_timetables.school_id and c.teacher_id=(select auth.uid())))
);
drop policy if exists homework_staff_read on public.class_homework;
drop policy if exists homework_parent_read on public.class_homework;
drop policy if exists homework_staff_write on public.class_homework;
create policy homework_read on public.class_homework for select to authenticated using (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher','teacher'])
 or exists (select 1 from public.student_guardians g join public.students st on st.id=g.student_id and st.school_id=g.school_id where g.guardian_user_id=(select auth.uid()) and g.school_id=class_homework.school_id and st.class_id=class_homework.class_id and st.active=true)
);
create policy homework_insert on public.class_homework for insert to authenticated with check (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
 or (private.schoolflow_has_school_role(school_id,array['teacher']) and exists(select 1 from public.classes c where c.id=class_homework.class_id and c.school_id=class_homework.school_id and c.teacher_id=(select auth.uid())))
);
create policy homework_update on public.class_homework for update to authenticated using (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
 or (private.schoolflow_has_school_role(school_id,array['teacher']) and exists(select 1 from public.classes c where c.id=class_homework.class_id and c.school_id=class_homework.school_id and c.teacher_id=(select auth.uid())))
) with check (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
 or (private.schoolflow_has_school_role(school_id,array['teacher']) and exists(select 1 from public.classes c where c.id=class_homework.class_id and c.school_id=class_homework.school_id and c.teacher_id=(select auth.uid())))
);
create policy homework_delete on public.class_homework for delete to authenticated using (
 private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
 or (private.schoolflow_has_school_role(school_id,array['teacher']) and exists(select 1 from public.classes c where c.id=class_homework.class_id and c.school_id=class_homework.school_id and c.teacher_id=(select auth.uid())))
);
alter function public.schoolflow_review_fee_transfer_proof(uuid,text,text) set schema private;
alter function public.schoolflow_my_parent_schools() set schema private;
grant usage on schema private to authenticated;
revoke all on function private.schoolflow_review_fee_transfer_proof(uuid,text,text) from public;
revoke execute on function private.schoolflow_review_fee_transfer_proof(uuid,text,text) from anon;
grant execute on function private.schoolflow_review_fee_transfer_proof(uuid,text,text) to authenticated;
revoke all on function private.schoolflow_my_parent_schools() from public;
revoke execute on function private.schoolflow_my_parent_schools() from anon;
grant execute on function private.schoolflow_my_parent_schools() to authenticated;
create or replace function public.schoolflow_review_fee_transfer_proof(p_proof_id uuid,p_decision text,p_review_note text default null)
returns jsonb language sql security invoker set search_path='public','private','pg_temp'
as $function$ select private.schoolflow_review_fee_transfer_proof($1,$2,$3); $function$;
revoke all on function public.schoolflow_review_fee_transfer_proof(uuid,text,text) from public;
revoke execute on function public.schoolflow_review_fee_transfer_proof(uuid,text,text) from anon;
grant execute on function public.schoolflow_review_fee_transfer_proof(uuid,text,text) to authenticated;
create or replace function public.schoolflow_my_parent_schools()
returns table(school_id uuid,school_name text,student_count bigint)
language sql stable security invoker set search_path='public','private','pg_temp'
as $function$ select * from private.schoolflow_my_parent_schools(); $function$;
revoke all on function public.schoolflow_my_parent_schools() from public;
revoke execute on function public.schoolflow_my_parent_schools() from anon;
grant execute on function public.schoolflow_my_parent_schools() to authenticated;
