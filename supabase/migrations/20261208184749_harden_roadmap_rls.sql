-- Tighten roadmap table policies after end-to-end review.
-- Teachers can only view/edit affective ratings for their assigned classes.
drop policy if exists affective_staff_read on public.student_affective_ratings;
create policy affective_staff_read on public.student_affective_ratings
for select to authenticated
using (
  private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
  or (
    private.schoolflow_has_school_role(school_id,array['teacher'])
    and exists (
      select 1 from public.students st
      join public.classes c on c.id=st.class_id and c.school_id=st.school_id
      where st.id=student_affective_ratings.student_id
        and st.school_id=student_affective_ratings.school_id
        and c.teacher_id=(select auth.uid())
    )
  )
);

drop policy if exists affective_staff_write on public.student_affective_ratings;
create policy affective_staff_insert on public.student_affective_ratings
for insert to authenticated
with check (
  private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
  or (
    private.schoolflow_has_school_role(school_id,array['teacher'])
    and exists (
      select 1 from public.students st
      join public.classes c on c.id=st.class_id and c.school_id=st.school_id
      where st.id=student_affective_ratings.student_id
        and st.school_id=student_affective_ratings.school_id
        and c.teacher_id=(select auth.uid())
    )
  )
);

create policy affective_staff_update on public.student_affective_ratings
for update to authenticated
using (
  private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
  or (
    private.schoolflow_has_school_role(school_id,array['teacher'])
    and exists (
      select 1 from public.students st
      join public.classes c on c.id=st.class_id and c.school_id=st.school_id
      where st.id=student_affective_ratings.student_id
        and st.school_id=student_affective_ratings.school_id
        and c.teacher_id=(select auth.uid())
    )
  )
)
with check (
  private.schoolflow_has_school_role(school_id,array['admin','head_teacher'])
  or (
    private.schoolflow_has_school_role(school_id,array['teacher'])
    and exists (
      select 1 from public.students st
      join public.classes c on c.id=st.class_id and c.school_id=st.school_id
      where st.id=student_affective_ratings.student_id
        and st.school_id=student_affective_ratings.school_id
        and c.teacher_id=(select auth.uid())
    )
  )
);
grant select,insert,update on public.student_affective_ratings to authenticated;
revoke delete on public.student_affective_ratings from authenticated;

-- Parent submissions must reference an outstanding fee belonging to their linked child.
drop policy if exists fee_proofs_parent_insert on public.student_fee_transfer_proofs;
create policy fee_proofs_parent_insert on public.student_fee_transfer_proofs
for insert to authenticated
with check (
  submitted_by=(select auth.uid())
  and status='pending'
  and fee_record_id is not null
  and amount_ngn > 0
  and exists (
    select 1 from public.student_guardians g
    where g.student_id=student_fee_transfer_proofs.student_id
      and g.school_id=student_fee_transfer_proofs.school_id
      and g.guardian_user_id=(select auth.uid())
  )
  and exists (
    select 1 from public.school_fee_records fr
    where fr.id=student_fee_transfer_proofs.fee_record_id
      and fr.school_id=student_fee_transfer_proofs.school_id
      and fr.student_id=student_fee_transfer_proofs.student_id
      and student_fee_transfer_proofs.amount_ngn <= greatest(0,fr.amount_due-coalesce(fr.amount_paid,0))
  )
);

-- All proof reviews must go through the atomic RPC; direct table edits are denied.
drop policy if exists fee_proofs_staff_write on public.student_fee_transfer_proofs;
grant select,insert on public.student_fee_transfer_proofs to authenticated;
revoke update,delete on public.student_fee_transfer_proofs from authenticated;
