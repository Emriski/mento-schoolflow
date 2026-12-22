create or replace function private.schoolflow_validate_class_result_completeness(
 p_school_id uuid,p_class_id uuid,p_academic_year text,p_term text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_uid uuid:=auth.uid();
 v_role text:=public.schoolflow_my_role();
 v_profile_school_id uuid:=public.schoolflow_my_school_id();
 v_student_count integer:=0;
 v_subject_count integer:=0;
 v_expected_count integer:=0;
 v_missing jsonb:='[]'::jsonb;
 v_missing_count integer:=0;
begin
 if v_uid is null then return jsonb_build_object('ok',false,'message','Sign in before checking result completeness.'); end if;
 if v_profile_school_id is distinct from p_school_id or v_role not in ('admin','head_teacher','teacher') then
  return jsonb_build_object('ok',false,'message','You are not authorized to validate results for this school.');
 end if;
 if p_academic_year is null or length(trim(p_academic_year))=0 or p_term not in ('First Term','Second Term','Third Term') then
  return jsonb_build_object('ok',false,'message','Choose a valid academic year and term.');
 end if;
 if not exists(select 1 from public.classes c where c.id=p_class_id and c.school_id=p_school_id) then
  return jsonb_build_object('ok',false,'message','The selected class was not found in this school.');
 end if;
 if v_role='teacher' and not exists(
  select 1 from public.classes c where c.id=p_class_id and c.school_id=p_school_id and c.teacher_id=v_uid
  union all
  select 1 from public.class_subject_assignments a where a.school_id=p_school_id and a.class_id=p_class_id and a.teacher_id=v_uid
 ) then return jsonb_build_object('ok',false,'message','You are not assigned to this class.'); end if;
 select count(*)::integer into v_student_count from public.students s
 where s.school_id=p_school_id and s.class_id=p_class_id and s.active=true and s.admission_status='admitted';
 select count(*)::integer into v_subject_count from public.class_subject_assignments a
 join public.school_subjects sub on sub.id=a.subject_id and sub.school_id=a.school_id and sub.active=true
 where a.school_id=p_school_id and a.class_id=p_class_id;
 if v_student_count=0 then return jsonb_build_object('ok',false,'message','There are no active, admitted students in this class. No results were generated.','student_count',0,'subject_count',v_subject_count); end if;
 if v_subject_count=0 then return jsonb_build_object('ok',false,'message','No active subjects are assigned to this class. Assign the class subjects before generating results.','student_count',v_student_count,'subject_count',0); end if;
 v_expected_count:=v_student_count*v_subject_count;
 with expected as (
  select s.id student_id,s.full_name student_name,sub.name subject_name,a.teacher_id,a.teacher_name,
   r.id result_id,r.ca_score,r.ca_max,r.exam_score,r.exam_max
  from public.students s cross join public.class_subject_assignments a
  join public.school_subjects sub on sub.id=a.subject_id and sub.school_id=a.school_id and sub.active=true
  left join public.student_results r on r.school_id=p_school_id and r.class_id=p_class_id and r.student_id=s.id
   and r.academic_year=trim(p_academic_year) and r.term=p_term and lower(trim(r.subject))=lower(trim(sub.name))
  where s.school_id=p_school_id and s.class_id=p_class_id and s.active=true and s.admission_status='admitted'
   and a.school_id=p_school_id and a.class_id=p_class_id
 )
 select coalesce(jsonb_agg(jsonb_build_object(
  'student_id',e.student_id,'student_name',e.student_name,'subject',e.subject_name,
  'teacher_id',e.teacher_id,'teacher_name',e.teacher_name,
  'issue',case when e.result_id is null then 'No marks submitted'
   when e.ca_score is null or e.ca_max is null or e.ca_max<=0 or e.exam_score is null or e.exam_max is null or e.exam_max<=0
    or e.ca_score<0 or e.exam_score<0 or e.ca_score>e.ca_max or e.exam_score>e.exam_max
   then 'Marks are incomplete or outside the permitted score range' else 'Marks need review' end
 ) order by e.student_name,e.subject_name) filter(
  where e.result_id is null or e.ca_score is null or e.ca_max is null or e.ca_max<=0
   or e.exam_score is null or e.exam_max is null or e.exam_max<=0
   or e.ca_score<0 or e.exam_score<0 or e.ca_score>e.ca_max or e.exam_score>e.exam_max
 ),'[]'::jsonb) into v_missing from expected e;
 v_missing_count:=jsonb_array_length(v_missing);
 return jsonb_build_object('ok',v_missing_count=0,
  'message',case when v_missing_count=0 then 'All active students have complete marks for every assigned subject.'
   else 'Result generation is blocked. Complete every missing student-subject mark before generating any report card.' end,
  'student_count',v_student_count,'subject_count',v_subject_count,'expected_records',v_expected_count,
  'missing_count',v_missing_count,'missing',v_missing);
end; $$;

create or replace function private.schoolflow_lock_class_result_batch_impl(
 p_school_id uuid,p_class_id uuid,p_academic_year text,p_term text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_uid uuid:=auth.uid();
 v_role text:=public.schoolflow_my_role();
 v_profile_school_id uuid:=public.schoolflow_my_school_id();
 v_check jsonb;
 v_batch public.class_result_batches%rowtype;
 v_inserted integer:=0;
begin
 if v_uid is null or v_profile_school_id is distinct from p_school_id or v_role not in ('admin','head_teacher','teacher') then
  return jsonb_build_object('ok',false,'message','You are not authorized to generate results for this school.');
 end if;
 v_check:=private.schoolflow_validate_class_result_completeness(p_school_id,p_class_id,p_academic_year,p_term);
 if coalesce((v_check->>'ok')::boolean,false) is not true then return v_check; end if;
 insert into public.class_result_batches(school_id,class_id,academic_year,term,status,version,student_count,subject_count,expected_records,generated_by,generated_at)
 values(p_school_id,p_class_id,trim(p_academic_year),p_term,'locked',1,(v_check->>'student_count')::integer,(v_check->>'subject_count')::integer,(v_check->>'expected_records')::integer,v_uid,now())
 on conflict(school_id,class_id,academic_year,term) do nothing;
 get diagnostics v_inserted=row_count;
 select * into v_batch from public.class_result_batches b where b.school_id=p_school_id and b.class_id=p_class_id
  and b.academic_year=trim(p_academic_year) and b.term=p_term for update;
 if v_batch.status='locked' and v_inserted=0 then
  return jsonb_build_object('ok',true,'already_locked',true,'batch_id',v_batch.id,'version',v_batch.version,
   'student_count',v_batch.student_count,'subject_count',v_batch.subject_count,'expected_records',v_batch.expected_records,
   'message','This class result batch is already generated and locked. You are reopening the same result version for printing.');
 end if;
 if v_batch.status='reopened' then
  update public.class_result_batches set status='locked',version=version+1,student_count=(v_check->>'student_count')::integer,
   subject_count=(v_check->>'subject_count')::integer,expected_records=(v_check->>'expected_records')::integer,
   generated_by=v_uid,generated_at=now(),updated_at=now() where id=v_batch.id returning * into v_batch;
 end if;
 insert into public.class_result_batch_events(batch_id,school_id,class_id,academic_year,term,version,action,performed_by)
 values(v_batch.id,p_school_id,p_class_id,trim(p_academic_year),p_term,v_batch.version,'generated',v_uid);
 return jsonb_build_object('ok',true,'already_locked',false,'batch_id',v_batch.id,'version',v_batch.version,
  'student_count',v_batch.student_count,'subject_count',v_batch.subject_count,'expected_records',v_batch.expected_records,
  'message','All class marks are complete. This result version is now locked.');
end; $$;

create or replace function private.schoolflow_reopen_class_result_batch_impl(
 p_school_id uuid,p_class_id uuid,p_academic_year text,p_term text,p_reason text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_uid uuid:=auth.uid();
 v_role text:=public.schoolflow_my_role();
 v_profile_school_id uuid:=public.schoolflow_my_school_id();
 v_batch public.class_result_batches%rowtype;
 v_reason text:=left(trim(coalesce(p_reason,'')),500);
begin
 if v_uid is null or v_profile_school_id is distinct from p_school_id or v_role not in ('admin','head_teacher') then
  return jsonb_build_object('ok',false,'message','Only school administrators and head teachers can reopen a result batch.');
 end if;
 if length(v_reason)<10 then return jsonb_build_object('ok',false,'message','Enter a reason of at least 10 characters before reopening results.'); end if;
 select * into v_batch from public.class_result_batches b where b.school_id=p_school_id and b.class_id=p_class_id
  and b.academic_year=trim(p_academic_year) and b.term=p_term for update;
 if not found then return jsonb_build_object('ok',false,'message','No generated result batch exists for this class, year and term.'); end if;
 if v_batch.status='reopened' then return jsonb_build_object('ok',true,'message','This result batch is already reopened for correction.','batch_id',v_batch.id,'version',v_batch.version); end if;
 update public.class_result_batches set status='reopened',reopened_by=v_uid,reopened_at=now(),reopen_reason=v_reason,updated_at=now() where id=v_batch.id;
 insert into public.class_result_batch_events(batch_id,school_id,class_id,academic_year,term,version,action,reason,performed_by)
 values(v_batch.id,p_school_id,p_class_id,trim(p_academic_year),p_term,v_batch.version,'reopened',v_reason,v_uid);
 return jsonb_build_object('ok',true,'batch_id',v_batch.id,'version',v_batch.version,
  'message','Result batch reopened. Marks may now be corrected; all class marks must pass validation again before a new version can be generated.');
end; $$;
